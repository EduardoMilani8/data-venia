// Passo 1b dos dados reais: as ruas com nome de uma cidade, com o traçado, direto do OpenStreetMap.
// Serve para descobrir em que rua fica uma loja que não tem endereço no mapa.
// Uso: node scripts/ruas.mjs "Passo Fundo" [RS] [--rel <id da relação do município no OSM>]
// Saída: dados-reais/ruas-<cidade>.json  →  [{ nome, pontos: [[lat, lng], ...] }]

import { writeFile, mkdir } from "node:fs/promises";
import { perguntar, areaDaCidade } from "./overpass.mjs";

// UF opcional: há nomes de cidade repetidos entre estados (ex.: "Bom Jesus"). Com ela, só vale a do estado.
// --rel <id>: o contorno do município no OSM (o lote do RS usa isso, sem depender do nome).
const { cidade, area: AREA, slug } = areaDaCidade(process.argv.slice(2));

const consulta = `
[out:json][timeout:180];
${AREA}
way(area.cidade)["highway"]["name"];
out geom tags;`;

const { elements } = await perguntar(consulta);

const ruas = elements.filter((e) => e.geometry?.length > 1).map((e) => ({
  nome: e.tags.name,
  pontos: e.geometry.map((p) => [+p.lat.toFixed(6), +p.lon.toFixed(6)]),
}));

await mkdir("dados-reais", { recursive: true });
await writeFile(`dados-reais/ruas-${slug}.json`, JSON.stringify(ruas));
console.log(`${cidade}: ${ruas.length} trechos de rua, ${new Set(ruas.map((r) => r.nome)).size} nomes diferentes`);
