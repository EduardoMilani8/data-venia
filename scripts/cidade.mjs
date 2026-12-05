// Passo 5 dos dados reais: junta lugares do mapa + processos baixados no formato que o app lê.
// Uso: node scripts/cidade.mjs dados-reais/casamento-passo-fundo.json [--uf RS] [--nome "Passo Fundo"]
// Cada lugar leva também "busca" (razão social, comarca, tribunais): é o que a busca ao vivo
// no navegador usa para consultar o DJEN quando alguém toca na loja.
// Saídas:
//   dados-reais/cidade-<cidade>.json  lugares + processos baixados (fica só na sua máquina; ?modo=api)
//   lugares/<cidade>.json             só os lugares, sem processos: é o que o site público usa (modo ao vivo)
//   lugares/cidades.json              índice das cidades cobertas, para o app achar a cidade pela posição

import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { converterProcesso, maisRecentes } from "../js/dados/converter.js";
import { tribunaisDaUf, nomeDeEmpresaSeguro } from "../js/dados/djen.js";
import { jurisdicaoDe } from "./jurisdicao-de.mjs";

const arqCasamento = process.argv[2];
if (!arqCasamento) throw new Error("Uso: node scripts/cidade.mjs <casamento.json>");
const slug = (arqCasamento.match(/casamento-(.+)\.json$/)?.[1] || "cidade").replace(/-auto$/, "");
const iUf = process.argv.indexOf("--uf");
const UF = iUf > 0 ? process.argv[iUf + 1] : "RS";
const iNome = process.argv.indexOf("--nome");
const NOME = iNome > 0 ? process.argv[iNome + 1] : slug.split("-").map((p) => p[0].toUpperCase() + p.slice(1)).join(" ");
// Onde correm os processos das empresas daqui: pela tabela de jurisdições (a maioria dos municípios não é
// sede de comarca). Sem tabela para a UF, vale o nome da cidade como comarca, como antes.
const JURISDICAO = await jurisdicaoDe(slug, UF);
const COMARCA = JURISDICAO?.comarca || slug.replace(/-/g, " ").toUpperCase();
if (!JURISDICAO) console.warn(`(sem tabela de jurisdições para ${slug}/${UF}: usando "${COMARCA}" como comarca em todos os tribunais)`);
const TRIBUNAIS = tribunaisDaUf(UF);

const TIPOS = {
  "amenity=restaurant": "Restaurante", "amenity=fast_food": "Lanchonete", "amenity=cafe": "Café", "amenity=bar": "Bar",
  "amenity=pub": "Bar", "amenity=ice_cream": "Sorveteria", "amenity=pharmacy": "Farmácia", "amenity=bank": "Banco",
  "amenity=fuel": "Posto de combustível", "amenity=dentist": "Dentista", "amenity=clinic": "Clínica",
  "amenity=doctors": "Consultório", "amenity=veterinary": "Veterinária", "amenity=cinema": "Cinema",
  "shop=supermarket": "Supermercado", "shop=convenience": "Mercado", "shop=clothes": "Loja de roupas",
  "shop=shoes": "Calçados", "shop=bakery": "Padaria", "shop=optician": "Ótica", "shop=hardware": "Ferragem",
  "shop=furniture": "Móveis", "shop=electronics": "Eletrônicos", "shop=mobile_phone": "Celulares",
  "shop=car": "Concessionária", "shop=car_repair": "Oficina", "shop=butcher": "Açougue", "shop=hairdresser": "Cabeleireiro",
  "shop=beauty": "Estética", "shop=pet": "Pet shop", "shop=books": "Livraria", "shop=jewelry": "Joalheria",
  "shop=sports": "Esportes", "shop=cosmetics": "Cosméticos", "shop=mall": "Shopping", "tourism=hotel": "Hotel",
  "tourism=motel": "Motel", "leisure=fitness_centre": "Academia", "leisure=sports_centre": "Centro esportivo",
};
const tipoDe = (t) => TIPOS[t] || (t.startsWith("shop=") ? "Loja" : t.startsWith("office=") ? "Escritório" : "Serviço");

const formatarCnpj = (c) => c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");

const casamento = JSON.parse(await readFile(arqCasamento, "utf8"));
const cache = new Map();
async function processosDe(basico) {
  if (!cache.has(basico)) cache.set(basico, await readFile(`dados-reais/processos/${basico}.json`, "utf8").then(JSON.parse, () => null));
  return cache.get(basico);
}

// Cidade revisada à mão: valem as ligações altas, médias e revisadas. Cidade sem revisão: só as altas,
// porque as médias são onde o casamento erra (em Passo Fundo, todas as ligações erradas eram médias).
const revisada = casamento.some((l) => l.confianca === "revisada");
const VALEM = revisada ? ["alta", "média", "revisada"] : ["alta"];

// Lojas tiradas do mapa à mão (scripts/tirar-loja.mjs) não voltam ao gerar a cidade de novo.
const fora = new Set((await readFile("dados-reais/fora-do-mapa.json", "utf8").then(JSON.parse, () => []))
  .filter((f) => f.cidade === slug).map((f) => f.id));

// Consultório ou escritório que leva o nome de quem atende ("Dra. Fulana de Tal", "Fulano de Tal Seguros"),
// de empresa cujo nome pode ser de gente: o nome da loja já é o da pessoa, então ela fica fora do mapa,
// como o MEI. Lojas com nome de marca (bar, hotel, restaurante) ficam.
const semAcento = (t) => (t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
const palavras = (t) => semAcento(t).replace(/[^A-Z ]/g, " ").split(/\s+/).filter((w) => w.length >= 3);
const PROFISSIONAL = /^(amenity=(doctors|dentist|clinic|veterinary)|office=|healthcare=)/;
function lojaComNomeDePessoa(l) {
  if (nomeDeEmpresaSeguro(l.razao, l.natureza)) return false;
  const daRazao = new Set(palavras(l.razao));
  const comuns = palavras(l.nome).filter((w) => daRazao.has(w)).length;
  const titulo = /^(DR|DRA|DOUTOR|DOUTORA)\b/.test(semAcento(l.nome).replace(/\./g, ""));
  return (titulo && comuns >= 1) || (comuns >= 2 && PROFISSIONAL.test(l.tipo));
}

const empresas = [];
let semConsulta = 0;
let comNomeDePessoa = 0;
for (const l of casamento) {
  if (!VALEM.includes(l.confianca) || l.pessoa || l.duplicadoDe || fora.has(l.osm)) continue;
  if (lojaComNomeDePessoa(l)) { comNomeDePessoa++; continue; }
  const dados = await processosDe(l.basico);
  if (!dados) semConsulta++;
  const processos = (dados?.processos || []).map((p, i) => converterProcesso(p, l.basico, i)).sort(maisRecentes);
  empresas.push({
    id: l.osm, nome: l.nome, tipo: tipoDe(l.tipo), cnpj: formatarCnpj(l.cnpj), lat: l.lat, lng: l.lng,
    // Filial incerta: o app mostra só o CNPJ da empresa (8 primeiros dígitos), não o de outra unidade.
    filialCerta: l.filialCerta !== false, unidadesNaCidade: l.unidadesNaCidade || 1,
    confianca: l.confianca, totalProcessos: dados?.envolvido.quantidade_processos ?? processos.length,
    consultado: Boolean(dados), processos,
    busca: { basico: l.basico, razao: l.razao, natureza: l.natureza || null, comarca: COMARCA, ...(JURISDICAO && { orgaos: JURISDICAO.orgaos }), tribunais: TRIBUNAIS },
  });
}

await writeFile(`dados-reais/cidade-${slug}.json`, JSON.stringify(empresas));

// Arquivo público: sem processos (o navegador busca no DJEN na hora). A razão social vai junto porque a
// busca no DJEN é pelo nome; a ficha não a mostra quando é nome de pessoa (decisão de privacidade "A").
const lugares = empresas.map(({ processos, totalProcessos, consultado, ...e }) => e);
await mkdir("lugares", { recursive: true });
const arqIndice = "lugares/cidades.json";
const indice = (await readFile(arqIndice, "utf8").then(JSON.parse, () => [])).filter((c) => c.slug !== slug);
// Cidade sem nenhum lugar (comum no RS inteiro: cidade pequena sem ligação de confiança alta) não entra
// no índice: centro e raio sairiam NaN, e o app mostraria um mapa vazio em vez da tela de cobertura.
if (!lugares.length) {
  await rm(`lugares/${slug}.json`, { force: true });
  console.log(`${NOME}: nenhum lugar publicável; fica fora do índice.`);
} else {
  await writeFile(`lugares/${slug}.json`, JSON.stringify(lugares));
  // Índice: centro e raio de cada cidade (até o lugar mais longe do centro, com folga de 1 km).
  const centro = { lat: lugares.reduce((s, e) => s + e.lat, 0) / lugares.length, lng: lugares.reduce((s, e) => s + e.lng, 0) / lugares.length };
  const kx = 111320 * Math.cos((centro.lat * Math.PI) / 180);
  const raio = Math.round(Math.max(...lugares.map((e) => Math.hypot((e.lng - centro.lng) * kx, (e.lat - centro.lat) * 110540))) + 1000);
  indice.push({ slug, nome: NOME, uf: UF, lat: +centro.lat.toFixed(5), lng: +centro.lng.toFixed(5), raio, lugares: lugares.length, revisada });
  console.log(`${NOME}: ${revisada ? "revisada" : "sem revisão, só ligações de confiança alta"}; lugares/${slug}.json com ${lugares.length} lugares (raio ${(raio / 1000).toFixed(1)} km).`);
}
indice.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
// Só fica no índice quem tem arquivo (uma cidade apagada à mão some daqui também).
const existem = new Set((await readdir("lugares")).filter((f) => f !== "cidades.json").map((f) => f.replace(/\.json$/, "")));
await writeFile(arqIndice, JSON.stringify(indice.filter((c) => existem.has(c.slug)), null, 1));
const total = empresas.reduce((s, e) => s + e.processos.length, 0);
const porCat = empresas.flatMap((e) => e.processos).reduce((a, p) => ((a[p.categoria] = (a[p.categoria] || 0) + 1), a), {});
if (comNomeDePessoa) console.log(`${comNomeDePessoa} consultório(s)/escritório(s) com nome de pessoa ficaram fora do mapa.`);
console.log(`${empresas.length} lugares no mapa, ${total} processos (${JSON.stringify(porCat)}); ${semConsulta} lugares ainda sem consulta (vão para o mapa e podem ser buscados ao vivo).`);
