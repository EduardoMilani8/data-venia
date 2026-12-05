// Ponto único de entrada dos dados. O resto do app só conversa com este arquivo.
//   (padrão) ao vivo → os lugares vêm de lugares/<cidade>.json, arquivos estáticos publicados com o site;
//                      os processos de cada loja são buscados no DJEN pelo navegador (js/dados/aovivo.js).
//                      Funciona sem servidor nenhum (GitHub Pages).
//   ?modo=demo       → empresas fictícias geradas no navegador;
//   ?modo=api        → lugares e processos já baixados (server.js lê dados-reais/cidade-*.json; só local).

import { gerarEmpresas } from "./demo.js";
export { buscarAoVivo, jaGuardadas, iniciarVarredura, idBusca } from "./aovivo.js";

const pedido = new URLSearchParams(location.search).get("modo");
export const MODO = ["api", "demo"].includes(pedido) ? pedido : "vivo";

// Posição fora de todas as cidades publicadas. Leva a lista, para o app oferecer as que existem.
export class ForaDaCobertura extends Error {
  constructor(cidades) { super("Ainda não há lojas desta cidade."); this.cidades = cidades; }
}

const RAIO_LOJAS = 2000; // metros em volta da pessoa (o mesmo do server.js)
const distancia = (a, b) => Math.hypot((a.lng - b.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180), (a.lat - b.lat) * 110540);
let indice = null;
const arquivos = new Map(); // slug → promessa dos lugares (cada cidade é baixada uma vez)

async function json(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Não deu para baixar ${url} (${r.status}).`);
  return r.json();
}

export async function cidadesCobertas() {
  indice ??= json("lugares/cidades.json").catch((e) => { indice = null; throw e; });
  return indice;
}

// Lojas a até 2 km da pessoa. Perto da divisa (Porto Alegre e Canoas, por exemplo) os 2 km caem em mais de
// uma cidade: vale toda cidade cujo alcance chega até lá (no máximo as 3 mais perto), e as lojas se juntam.
// Caminho relativo: funciona em localhost e em eduardomilani8.github.io/data-venia/.
const CIDADES_POR_VEZ = 3;
const arquivoDe = (slug) => {
  if (!arquivos.has(slug)) arquivos.set(slug, json(`lugares/${slug}.json`).catch((e) => { arquivos.delete(slug); throw e; }));
  return arquivos.get(slug);
};
async function lugaresPerto(centro) {
  const cidades = await cidadesCobertas();
  const perto = cidades.map((c) => [distancia(centro, c), c]).filter(([d, c]) => d <= c.raio + RAIO_LOJAS)
    .sort((a, b) => a[0] - b[0]).slice(0, CIDADES_POR_VEZ).map(([, c]) => c);
  if (!perto.length) throw new ForaDaCobertura(cidades);
  const lugares = (await Promise.all(perto.map((c) => arquivoDe(c.slug)))).flat();
  const achados = lugares.filter((e) => distancia(centro, e) <= RAIO_LOJAS);
  // Dentro do alcance de uma cidade, mas sem nenhuma loja a 2 km (zona rural, cidade com poucas lojas no mapa).
  if (!achados.length && !perto.some((c) => distancia(centro, c) <= c.raio)) throw new ForaDaCobertura(cidades);
  return achados.map((e) => ({ ...e, consultado: false, processos: [] }));
}

// "2023-03-11" sozinho vira meia-noite em UTC, que no Brasil ainda é dia 10. Lê como data local.
const dataLocal = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T12:00:00`) : new Date(s));
// Data que não dá para ler (vinda torta da API ou de um cache antigo) some, em vez de quebrar a ficha.
const valida = (d) => d instanceof Date && !isNaN(d);
export function prepararDatas(processos) {
  for (const p of processos) {
    const d = p.distribuicao ? (p.distribuicao instanceof Date ? p.distribuicao : dataLocal(p.distribuicao)) : null;
    p.distribuicao = valida(d) ? d : null;
    p.movimentacoes = (p.movimentacoes || [])
      .map((m) => ({ ...m, data: m.data instanceof Date ? m.data : dataLocal(m.data) }))
      .filter((m) => valida(m.data));
  }
  return processos;
}

export async function carregarEmpresas(centro) {
  if (MODO === "demo") return gerarEmpresas(centro);
  if (MODO === "vivo") return lugaresPerto(centro);

  const r = await fetch(`/api/empresas?lat=${centro.lat}&lng=${centro.lng}`);
  if (!r.ok) throw new Error(`O servidor respondeu ${r.status}. Confira o server.js e a chave da API.`);
  const empresas = await r.json();
  for (const e of empresas) prepararDatas(e.processos);
  return empresas;
}
