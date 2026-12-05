// Tabela município → onde correm os processos dele, para o RS: comarca do TJRS, Vara/Foro do Trabalho
// (TRT4) e subseção da Justiça Federal (TRF4).
// Uso: node scripts/jurisdicoes.mjs            → grava scripts/jurisdicoes-rs.json
//
// Por que: a maioria dos municípios não é sede. Os processos de uma empresa de Coxilha correm na
// Comarca de Passo Fundo; filtrar as publicações pelo nome "Coxilha" jogaria todas fora e a loja
// apareceria sem processos. Cada tribunal tem o próprio mapa (Coxilha: comarca e vara do trabalho de
// Passo Fundo, subseção federal de Passo Fundo; outros municípios divergem entre os três).
//
// Fontes oficiais, lidas devagar (1 pedido a cada 1,5 s):
//   TJRS  www.tjrs.jus.br/institu/comarcas/            (cada comarca: "Municípios jurisdicionados")
//   TRT4  www.trt4.jus.br/portais/trt4/jurisdicoes     (município → Vara/Foro, às vezes com Posto)
//   TRF4  www.trf4.jus.br … acao=guia_varas_sede        (cada subseção do RS: "Municípios")

import { writeFile } from "node:fs/promises";

const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
const PAUSA_MS = 1500;
async function pagina(url, codificacao = "utf-8") {
  const r = await fetch(url, { headers: { "user-agent": "data-venia/0.1 (projeto pessoal; tabela de jurisdições)" } });
  if (!r.ok) throw new Error(`${url} respondeu ${r.status}`);
  return new TextDecoder(codificacao).decode(await r.arrayBuffer());
}
// Entidades HTML: as básicas e as de letra acentuada (&iacute; &atilde; &ccedil;…), montadas a partir do
// nome: letra + acento combinante, normalizado. Os sites dos tribunais usam muito isso.
const entidades = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ordf: "ª", ordm: "º" };
const ACENTO = { acute: "\u0301", grave: "\u0300", circ: "\u0302", tilde: "\u0303", uml: "\u0308", cedil: "\u0327" };
function entidade(m, e) {
  if (e[0] === "#") return String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : +e.slice(1));
  if (entidades[e]) return entidades[e];
  const a = e.match(/^([a-zA-Z])(acute|grave|circ|tilde|uml|cedil)$/);
  return a ? (a[1] + ACENTO[a[2]]).normalize("NFC") : m;
}
const textoDe = (html) => html
  .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, "")
  .replace(/<[^>]+>/g, "\n")
  .replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, entidade)
  .split("\n").map((l) => l.trim()).filter(Boolean);
// Linhas depois de um rótulo ("Municípios:") até o próximo rótulo terminado em ":".
function listaApos(linhas, rotulo) {
  const a = linhas.indexOf(rotulo);
  if (a < 0) return [];
  const b = linhas.findIndex((l, i) => i > a && l.endsWith(":"));
  return linhas.slice(a + 1, b < 0 ? undefined : b);
}
// Chave de município: sem acento, maiúsculas, só letras ("Sant'Ana do Livramento" → "SANT ANA DO LIVRAMENTO").
export const chaveMunicipio = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z ]/g, " ").replace(/\s+/g, " ").trim();
// Grafias que divergem entre as fontes (e entre elas e o uso comum): todas apontam para a mesma entrada.
const APELIDOS = { "CHIAPETTA": "CHIAPETA", "SANT ANA DO LIVRAMENTO": "SANTANA DO LIVRAMENTO", "SANTA TERESA": "SANTA TEREZA", "VICTOR GRAEF": "VICTOR GRAEFF" };
const canonica = (nome) => { const k = chaveMunicipio(nome); return APELIDOS[k] || k; };

// ---------- TJRS ----------
const BASE_TJ = "https://www.tjrs.jus.br/institu/comarcas/";
const indiceTj = await pagina(BASE_TJ, "latin1");
const blocoComarcas = indiceTj.split(/function\s+PreencheComarcas/)[1] || "";
const comarcas = [...blocoComarcas.matchAll(/new Option\("([^"]+)","(\d+)"/g)].map(([, nome, cod]) => ({ nome: nome.replace(/^\s*Comarca de\s+/, "").trim(), cod }));
const tj = new Map();
for (const { nome, cod } of comarcas) {
  await espera(PAUSA_MS);
  const linhas = textoDe(await pagina(`${BASE_TJ}dados_comarca.php?codigo=${cod}`, "latin1"));
  for (const m of listaApos(linhas, "Municípios jurisdicionados:")) tj.set(canonica(m.replace(/\s*-\s*Sede da comarca$/, "")), nome);
}
console.log(`TJRS: ${comarcas.length} comarcas, ${tj.size} municípios`);

// ---------- TRT4 ----------
const linhasTrt = textoDe(await pagina("https://www.trt4.jus.br/portais/trt4/jurisdicoes"));
const ehUnidade = (l) => /^(Vara|Foro|Posto)\b/.test(l);
const trt = new Map();
for (let i = 0; i < linhasTrt.length - 1; i++) {
  if (ehUnidade(linhasTrt[i]) || !ehUnidade(linhasTrt[i + 1])) continue;
  // "Foro de São Leopoldo - Posto de São Sebastião do Caí" → valem as duas cidades.
  const cidades = linhasTrt[i + 1].split(/\s+-\s+/).map((p) => p.replace(/^(Vara|Foro|Posto)\s+de\s+/, "").trim());
  trt.set(canonica(linhasTrt[i]), cidades);
}
console.log(`TRT4: ${trt.size} municípios`);

// ---------- TRF4 (Justiça Federal no RS) ----------
const URL_GUIA = "https://www.trf4.jus.br/trf4/controlador.php?acao=guia_varas";
const guia = await pagina(`${URL_GUIA}&seq=120|868`, "latin1");
const sedes = [...guia.matchAll(/selCodUF=RS&selCidadeSede=(\d+)"\s+alt="([^"]+)"/g)].map(([, cod, nome]) => ({ cod, nome }));
const trf = new Map();
// Competências regionalizadas: uma vara de uma sede atende certas matérias de outras subseções ("execuções
// fiscais … no âmbito das subseções de Passo Fundo, Carazinho, Erechim e Lajeado"; criminal; saúde). Em cada
// frase com "regionalizada" na página da sede S, as outras subseções citadas passam a aceitar também S.
const atendidaPor = new Map();   // subseção → outras sedes que atendem parte dos processos dela
const frasesDe = (linhas) => linhas.join(" ").split(/(?<=[.;\]])\s+/);
const textosPaginas = new Map();
for (const { cod, nome } of sedes) {
  await espera(PAUSA_MS);
  const linhas = textoDe(await pagina(`${URL_GUIA}_sede&selCodUF=RS&selCidadeSede=${cod}`, "latin1"));
  for (const m of listaApos(linhas, "Municípios:")) trf.set(canonica(m), nome);
  textosPaginas.set(nome, linhas);
}
const chaveSede = new Map(sedes.map(({ nome }) => [chaveMunicipio(nome), nome]));
for (const [sede, linhas] of textosPaginas) {
  for (const frase of frasesDe(linhas)) {
    if (!/regionalizad/i.test(frase)) continue;
    const f = ` ${chaveMunicipio(frase)} `;
    for (const [k, outra] of chaveSede) {
      if (outra === sede || !f.includes(` ${k} `)) continue;
      (atendidaPor.get(outra) || atendidaPor.set(outra, new Set()).get(outra)).add(sede);
    }
  }
}
console.log(`TRF4: ${sedes.length} subseções, ${trf.size} municípios; regionalizadas: ${[...atendidaPor].map(([s, v]) => `${s} ← ${[...v].join("/")}`).join("; ")}`);

// ---------- Junta ----------
// Cada sede vai também na grafia alternativa ("Sant'Ana do Livramento" e "Santana do Livramento"), porque
// o órgão na publicação pode vir escrito de um jeito ou de outro.
const REVERSO = Object.fromEntries(Object.entries(APELIDOS).map(([a, b]) => [b, a]));
const comGrafias = (sedes) => [...new Set(sedes.flatMap((s) => {
  const k = chaveMunicipio(s);
  return [s, APELIDOS[k], REVERSO[k]].filter(Boolean);
}))];
const municipios = {};
const faltam = [];
for (const [chave, comarca] of tj) {
  if (!trt.has(chave) || !trf.has(chave)) { faltam.push(chave); continue; }
  const subsecao = trf.get(chave);
  municipios[chave] = { TJRS: comGrafias([comarca]), TRT4: comGrafias(trt.get(chave)), TRF4: comGrafias([subsecao, ...(atendidaPor.get(subsecao) || [])]) };
}
for (const k of [...trt.keys(), ...trf.keys()]) if (!tj.has(k) && !faltam.includes(k)) faltam.push(k);
if (faltam.length) console.warn(`Atenção: ${faltam.length} município(s) não aparecem nas três fontes: ${faltam.join(", ")}`);

await writeFile("scripts/jurisdicoes-rs.json", JSON.stringify({
  geradoEm: new Date().toISOString().slice(0, 10),
  fontes: [BASE_TJ, "https://www.trt4.jus.br/portais/trt4/jurisdicoes", `${URL_GUIA}&seq=120|868`],
  apelidos: APELIDOS,
  municipios,
}, null, 1));
console.log(`scripts/jurisdicoes-rs.json: ${Object.keys(municipios).length} municípios.`);
