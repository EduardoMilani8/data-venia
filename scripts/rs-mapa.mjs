// Lojas e ruas de todos os municípios do RS a partir de um extrato .osm.pbf (Geofabrik, região Sul),
// sem depender do Overpass público. Grava os mesmos arquivos que osm.mjs e ruas.mjs:
//   dados-reais/osm-<cidade>.json  e  dados-reais/ruas-<cidade>.json
// Uso: node --max-old-space-size=6144 scripts/rs-mapa.mjs dados-reais/sul.osm.pbf
// Precisa de dados-reais/rs-municipios.json (node scripts/rs.mjs municipios). Passo Fundo fica de fora.
//
// Três passadas no arquivo: relações (contornos dos municípios), caminhos (contornos, ruas e lojas em
// polígono) e nós (coordenadas e lojas em ponto). Cada loja e cada rua vão para o município que as contém.

import { readFile, writeFile } from "node:fs/promises";
import { lerPbf } from "./pbf.mjs";

const ARQ = process.argv[2] || "dados-reais/sul.osm.pbf";
const PULAR = new Set(["passo-fundo"]);
const municipios = JSON.parse(await readFile("dados-reais/rs-municipios.json", "utf8"));
const porRel = new Map(municipios.map((m) => [m.rel, m]));
const t0 = Date.now();
const relogio = () => `${((Date.now() - t0) / 1000).toFixed(0)}s`;

// Mesmos tipos de lugar de osm.mjs (lojas, serviços e escritórios que costumam ter CNPJ).
const AMENIDADES = new Set("restaurant cafe fast_food bar pub pharmacy bank ice_cream fuel clinic dentist doctors veterinary car_rental car_wash cinema nightclub driving_school".split(" "));
function tipoDeLugar(t) {
  if (!t.name) return null;
  if (t.shop) return `shop=${t.shop}`;
  if (AMENIDADES.has(t.amenity)) return `amenity=${t.amenity}`;
  if (t.office) return `office=${t.office}`;
  if (t.craft) return `craft=${t.craft}`;
  if (/^(hotel|motel|hostel|guest_house)$/.test(t.tourism || "")) return `tourism=${t.tourism}`;
  if (/^(fitness_centre|sports_centre)$/.test(t.leisure || "")) return `leisure=${t.leisure}`;
  return null;
}
const lugarDe = (osm, t, tipo, lat, lng) => ({
  osm, nome: t.name, tipo, marca: t.brand || null, rua: t["addr:street"] || null, numero: t["addr:housenumber"] || null,
  cnpj: t["ref:vatin"] || t["ref:CNPJ"] || t.cnpj || null, lat: +lat.toFixed(7), lng: +lng.toFixed(7),
});

// ---------- 1. Relações: quais caminhos formam cada município ----------
const caminhosDoMunicipio = new Map();   // rel → [ids de caminho]
const caminhosDeBorda = new Set();
lerPbf(ARQ, { relacoes(id, membros) {
  if (!porRel.has(id)) return;
  const ws = membros.filter((m) => m.tipo === "way").map((m) => m.id);
  caminhosDoMunicipio.set(id, ws);
  for (const w of ws) caminhosDeBorda.add(w);
} });
console.log(`[${relogio()}] contornos: ${caminhosDoMunicipio.size} de ${municipios.length} municípios, ${caminhosDeBorda.size} caminhos`);

// ---------- 2. Caminhos ----------
const refsDeBorda = new Map();
const ruas = [];          // { nome, refs }
const lugaresCaminho = []; // { osm, t, tipo, refs }
lerPbf(ARQ, { caminhos(id, refs, t) {
  if (caminhosDeBorda.has(id)) refsDeBorda.set(id, refs);
  if (!t) return;
  if (t.highway && t.name) ruas.push({ nome: t.name, refs });
  const tipo = tipoDeLugar(t);
  if (tipo) lugaresCaminho.push({ osm: `way/${id}`, t, tipo, refs });
} });
console.log(`[${relogio()}] caminhos: ${refsDeBorda.size} de borda, ${ruas.length} ruas com nome, ${lugaresCaminho.length} lugares em polígono (Sul inteiro)`);

// Nós necessários: ids ordenados num Float64Array (busca binária; um Map com milhões de entradas não cabe bem).
let total = 0;
for (const r of refsDeBorda.values()) total += r.length;
for (const r of ruas) total += r.refs.length;
for (const l of lugaresCaminho) total += l.refs.length;
let ids = new Float64Array(total), k = 0;
for (const r of refsDeBorda.values()) for (const v of r) ids[k++] = v;
for (const r of ruas) for (const v of r.refs) ids[k++] = v;
for (const l of lugaresCaminho) for (const v of l.refs) ids[k++] = v;
ids.sort();
let u = 0;
for (let i = 0; i < ids.length; i++) if (i === 0 || ids[i] !== ids[i - 1]) ids[u++] = ids[i];
ids = ids.slice(0, u);
const indice = (id) => {
  let a = 0, b = ids.length - 1;
  while (a <= b) { const m = (a + b) >> 1; if (ids[m] === id) return m; if (ids[m] < id) a = m + 1; else b = m - 1; }
  return -1;
};
const LAT = new Float64Array(ids.length).fill(NaN), LNG = new Float64Array(ids.length).fill(NaN);
console.log(`[${relogio()}] ${ids.length} nós com coordenada necessária`);

// ---------- 3. Nós ----------
const lugaresNo = [];
lerPbf(ARQ, { nos(id, lat, lng, t) {
  const i = indice(id);
  if (i >= 0) { LAT[i] = lat; LNG[i] = lng; }
  if (t) { const tipo = tipoDeLugar(t); if (tipo) lugaresNo.push(lugarDe(`node/${id}`, t, tipo, lat, lng)); }
} });
console.log(`[${relogio()}] nós: ${lugaresNo.length} lugares em ponto (Sul inteiro)`);
const ponto = (id) => { const i = indice(id); return i >= 0 && !isNaN(LAT[i]) ? [LAT[i], LNG[i]] : null; };

// ---------- Contornos: junta os caminhos em anéis fechados ----------
function aneis(listas) {
  const resto = listas.filter((l) => l && l.length > 1).map((l) => [...l]);
  const saida = [];
  while (resto.length) {
    let anel = resto.pop();
    for (let mudou = true; mudou && anel[0] !== anel.at(-1);) {
      mudou = false;
      for (let i = 0; i < resto.length; i++) {
        const w = resto[i], fim = anel.at(-1);
        if (w[0] === fim) anel = anel.concat(w.slice(1));
        else if (w.at(-1) === fim) anel = anel.concat(w.slice(0, -1).reverse());
        else continue;
        resto.splice(i, 1); mudou = true; break;
      }
    }
    saida.push(anel.map(ponto).filter(Boolean));
  }
  return saida.filter((a) => a.length > 2);
}
const areas = [];
for (const m of municipios) {
  const ws = caminhosDoMunicipio.get(m.rel);
  if (!ws) { console.warn(`  sem contorno no arquivo: ${m.nome}`); continue; }
  const an = aneis(ws.map((w) => refsDeBorda.get(w)));
  const todos = an.flat();
  if (!todos.length) { console.warn(`  contorno vazio: ${m.nome}`); continue; }
  const lats = todos.map((p) => p[0]), lngs = todos.map((p) => p[1]);
  areas.push({ m, aneis: an, caixa: [Math.min(...lats), Math.min(...lngs), Math.max(...lats), Math.max(...lngs)], lugares: [], ruas: [] });
}
// Ponto no polígono (par-ímpar sobre todos os anéis: buracos funcionam sozinhos).
function dentro(lat, lng, a) {
  const [s, w, n, e] = a.caixa;
  if (lat < s || lat > n || lng < w || lng > e) return false;
  let par = false;
  for (const anel of a.aneis) {
    for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
      const [yi, xi] = anel[i], [yj, xj] = anel[j];
      if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) par = !par;
    }
  }
  return par;
}
// Grade de 0,1°: cada célula lista os municípios cuja caixa a toca (evita testar os 497 a cada ponto).
const CEL = 0.1, grade = new Map();
const celula = (lat, lng) => `${Math.floor(lat / CEL)}:${Math.floor(lng / CEL)}`;
for (const a of areas) {
  const [s, w, n, e] = a.caixa;
  for (let y = Math.floor(s / CEL); y <= Math.floor(n / CEL); y++)
    for (let x = Math.floor(w / CEL); x <= Math.floor(e / CEL); x++)
      (grade.get(`${y}:${x}`) || grade.set(`${y}:${x}`, []).get(`${y}:${x}`)).push(a);
}
const municipioDe = (lat, lng) => (grade.get(celula(lat, lng)) || []).find((a) => dentro(lat, lng, a)) || null;

// ---------- Distribui lugares e ruas ----------
for (const l of lugaresNo) municipioDe(l.lat, l.lng)?.lugares.push(l);
for (const l of lugaresCaminho) {
  const pts = l.refs.map(ponto).filter(Boolean);
  if (!pts.length) continue;
  // Como o "out center" do Overpass: o centro da caixa do polígono.
  const lats = pts.map((p) => p[0]), lngs = pts.map((p) => p[1]);
  const lat = (Math.min(...lats) + Math.max(...lats)) / 2, lng = (Math.min(...lngs) + Math.max(...lngs)) / 2;
  municipioDe(lat, lng)?.lugares.push(lugarDe(l.osm, l.t, l.tipo, lat, lng));
}
for (const r of ruas) {
  const pts = r.refs.map(ponto).filter(Boolean);
  if (pts.length < 2) continue;
  // A rua entra em cada município onde cai o começo, o meio ou o fim dela.
  const onde = new Set([pts[0], pts[pts.length >> 1], pts.at(-1)].map(([la, lo]) => municipioDe(la, lo)).filter(Boolean));
  const pontos = pts.map(([la, lo]) => [+la.toFixed(6), +lo.toFixed(6)]);
  for (const a of onde) a.ruas.push({ nome: r.nome, pontos });
}

// ---------- Grava ----------
let gravados = 0;
for (const a of areas) {
  if (PULAR.has(a.m.slug)) continue;
  await writeFile(`dados-reais/osm-${a.m.slug}.json`, JSON.stringify(a.lugares, null, 1));
  await writeFile(`dados-reais/ruas-${a.m.slug}.json`, JSON.stringify(a.ruas));
  gravados++;
}
const totLug = areas.reduce((s, a) => s + a.lugares.length, 0), totRuas = areas.reduce((s, a) => s + a.ruas.length, 0);
console.log(`[${relogio()}] ${gravados} municípios gravados; ${totLug} lugares e ${totRuas} trechos de rua no RS.`);
const vazios = areas.filter((a) => !a.lugares.length).map((a) => a.m.nome);
if (vazios.length) console.log(`  ${vazios.length} municípios sem nenhum lugar com nome no mapa: ${vazios.slice(0, 30).join(", ")}${vazios.length > 30 ? "…" : ""}`);
