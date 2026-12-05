// Gera o RS inteiro, em três etapas que podem ser rodadas de novo (cada uma pula o que já está pronto).
// Uso:
//   node scripts/rs.mjs municipios   lista oficial dos municípios no OSM → dados-reais/rs-municipios.json
//   node scripts/rs.mjs osm          lojas e ruas de cada município pelo Overpass (lento: o caminho normal
//                                    é scripts/rs-mapa.mjs com o extrato do Sul da Geofabrik, ~1 minuto)
//   node scripts/rs.mjs gerar        casamento e publicação de cada município (precisa da Receita do RS
//                                    separada por município: scripts/receita.sh … UF:RS + receita-por-cidade.mjs)
//
// Cidades sem revisão publicam só ligações de confiança alta (cidade.mjs decide sozinho). Passo Fundo, que
// tem revisão manual, fica de fora: é gerada pelo caminho de sempre.

import { readFile, writeFile, access } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { perguntar, slugDe } from "./overpass.mjs";

const etapa = process.argv[2];
const ARQ_MUNICIPIOS = "dados-reais/rs-municipios.json";
const PULAR = new Set(["passo-fundo"]);          // revisada à mão
const PAUSA_MS = 2000;                           // entre consultas ao Overpass (uso justo do servidor público)
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
const existe = (f) => access(f).then(() => true, () => false);
const hora = () => new Date().toTimeString().slice(0, 8);

if (etapa === "municipios") {
  const { elements } = await perguntar(`
[out:json][timeout:180];
area["ISO3166-2"="BR-RS"]->.uf;
rel(area.uf)["boundary"="administrative"]["admin_level"="8"];
out tags;`);
  // O IBGE numera os municípios do RS com 43…; relações de outros estados que encostam na divisa ficam fora.
  const lista = elements
    .map((e) => ({ nome: e.tags.name, rel: e.id, ibge: e.tags["IBGE:GEOCODIGO"] || e.tags["ref:ibge"] || null }))
    .filter((m) => m.nome && String(m.ibge || "").startsWith("43"))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))
    .map((m) => ({ ...m, slug: slugDe(m.nome) }));
  await writeFile(ARQ_MUNICIPIOS, JSON.stringify(lista, null, 1));
  const repetidos = lista.length - new Set(lista.map((m) => m.slug)).size;
  console.log(`${lista.length} municípios do RS (o IBGE conta 497)${repetidos ? `; ${repetidos} slugs repetidos!` : ""} → ${ARQ_MUNICIPIOS}`);
  process.exit(0);
}

const municipios = JSON.parse(await readFile(ARQ_MUNICIPIOS, "utf8"));

if (etapa === "osm") {
  // O Overpass público lota em horário de pico. Três falhas seguidas = servidores fora: espera 10 minutos.
  // No fim de cada rodada, o que faltou vai para a próxima (até 6 rodadas); rodar de novo também retoma.
  const tarefas = municipios.filter((m) => !PULAR.has(m.slug))
    .flatMap((m) => [["osm", `dados-reais/osm-${m.slug}.json`, m], ["ruas", `dados-reais/ruas-${m.slug}.json`, m]]);
  for (let rodada = 1; rodada <= 6; rodada++) {
    const pendentes = [];
    for (const t of tarefas) if (!(await existe(t[1]))) pendentes.push(t);
    if (!pendentes.length) break;
    console.log(`[${hora()}] rodada ${rodada}: ${pendentes.length} consultas pendentes`);
    let seguidas = 0, feitas = 0;
    for (const [script, , m] of pendentes) {
      const r = spawnSync("node", [`scripts/${script}.mjs`, m.nome, "RS", "--rel", String(m.rel)], { encoding: "utf8" });
      if (r.status === 0) { seguidas = 0; if (++feitas % 50 === 0) console.log(`[${hora()}]   ${feitas}/${pendentes.length} feitas`); await espera(PAUSA_MS); continue; }
      console.log(`[${hora()}]   falhou ${m.nome} (${script}): ${(r.stderr || "").trim().split("\n").at(-1)}`);
      if (++seguidas >= 3) { console.log(`[${hora()}]   servidores fora; esperando 10 minutos`); await espera(10 * 60_000); seguidas = 0; }
    }
  }
  const faltam = [];
  for (const t of tarefas) if (!(await existe(t[1]))) faltam.push(`${t[2].nome} (${t[0]})`);
  console.log(`[${hora()}] OSM pronto. ${faltam.length ? `Faltam ${faltam.length}: ${faltam.join(", ")}` : "Nenhuma falha."}`);
  process.exit(0);
}

if (etapa === "gerar") {
  // Código do município na Receita, pelo nome (a Receita escreve em maiúsculas sem acento, com grafias próprias).
  const receita = JSON.parse(await readFile("dados-reais/receita-rs/municipios.json", "utf8"));   // { codigo: nome }
  const tabela = JSON.parse(await readFile("scripts/jurisdicoes-rs.json", "utf8"));
  const chave = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z ]/g, " ").replace(/\s+/g, " ").trim();
  const canonica = (s) => tabela.apelidos[chave(s)] || chave(s);
  const codigoDe = new Map(Object.entries(receita).map(([cod, nome]) => [canonica(nome), cod]));
  const resumo = { publicadas: 0, vazias: 0, semReceita: [], semOsm: [], falhas: [] };
  for (const m of municipios) {
    if (PULAR.has(m.slug)) continue;
    const cod = codigoDe.get(canonica(m.nome));
    if (!cod) { resumo.semReceita.push(m.nome); continue; }
    if (!(await existe(`dados-reais/osm-${m.slug}.json`))) { resumo.semOsm.push(m.nome); continue; }
    const casar = spawnSync("node", ["scripts/casar.mjs", `dados-reais/osm-${m.slug}.json`, `dados-reais/receita-rs/mun/${cod}`], { encoding: "utf8" });
    if (casar.status !== 0) { resumo.falhas.push(`${m.nome} (casar)`); continue; }
    const cidade = spawnSync("node", ["scripts/cidade.mjs", `dados-reais/casamento-${m.slug}.json`, "--uf", "RS", "--nome", m.nome], { encoding: "utf8" });
    if (cidade.status !== 0) { resumo.falhas.push(`${m.nome} (cidade)`); continue; }
    if (/nenhum lugar publicável/.test(cidade.stdout)) resumo.vazias++; else resumo.publicadas++;
    const n = resumo.publicadas + resumo.vazias;
    if (n % 25 === 0) console.log(`[${hora()}] ${n} municípios gerados`);
  }
  console.log(`[${hora()}] Pronto: ${resumo.publicadas} cidades publicadas, ${resumo.vazias} sem nenhuma loja de confiança alta.`);
  for (const [k, v] of Object.entries(resumo)) if (Array.isArray(v) && v.length) console.log(`  ${k}: ${v.length} → ${v.join(", ")}`);
  process.exit(0);
}

console.error("Uso: node scripts/rs.mjs municipios | osm | gerar");
process.exit(1);
