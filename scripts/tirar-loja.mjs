// Tira uma loja do mapa na hora: por exemplo, quando a empresa avisa que aquela loja não é dela.
// Uso: node scripts/tirar-loja.mjs <cidade> "<nome ou código da loja>" "<motivo>"
//   ex.: node scripts/tirar-loja.mjs passo-fundo "node/11447438569" "empresa avisou que a loja não é dela"
// O código da loja vem no e-mail de correção ("Código da loja: node/…").
//
// Tira de lugares/<cidade>.json (o que o site publica) e anota em dados-reais/fora-do-mapa.json, que o
// cidade.mjs respeita: a loja não volta quando a cidade for gerada de novo. A lista fica fora do git, para
// não publicar quem pediu correção. Depois: commit e push de lugares/.
// Para devolver a loja: apague a linha dela em fora-do-mapa.json e rode o cidade.mjs da cidade.

import { readFile, writeFile } from "node:fs/promises";

const [slug, alvo, motivo] = process.argv.slice(2);
if (!slug || !alvo || !motivo) {
  console.error('Uso: node scripts/tirar-loja.mjs <cidade> "<nome ou código da loja>" "<motivo>"');
  process.exit(1);
}

const arqLugares = `lugares/${slug}.json`;
const lugares = JSON.parse(await readFile(arqLugares, "utf8").catch(() => { throw new Error(`Não existe ${arqLugares}.`); }));
const simples = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const achados = lugares.filter((l) => l.id === alvo || simples(l.nome) === simples(alvo));

if (achados.length !== 1) {
  console.error(achados.length ? `Há ${achados.length} lojas com esse nome. Use o código de uma delas:` : `Nenhuma loja "${alvo}" em ${arqLugares}.`);
  for (const l of achados) console.error(`  ${l.id}  ${l.nome} (${l.tipo}, CNPJ ${l.cnpj})`);
  process.exit(1);
}
const loja = achados[0];

// Primeiro a anotação, depois o arquivo público: se a anotação falhar (pasta dados-reais/ ausente), nada
// muda; na ordem inversa, a loja sumiria do site e voltaria na próxima geração da cidade.
const arqFora = "dados-reais/fora-do-mapa.json";
const fora = await readFile(arqFora, "utf8").then(JSON.parse, () => []);
fora.push({ cidade: slug, id: loja.id, nome: loja.nome, cnpj: loja.cnpj, motivo, quando: new Date().toISOString().slice(0, 10) });
await writeFile(arqFora, JSON.stringify(fora, null, 1));

await writeFile(arqLugares, JSON.stringify(lugares.filter((l) => l !== loja)));

const arqIndice = "lugares/cidades.json";
const indice = JSON.parse(await readFile(arqIndice, "utf8"));
for (const c of indice) if (c.slug === slug) c.lugares = lugares.length - 1;
await writeFile(arqIndice, JSON.stringify(indice, null, 1));

console.log(`Tirei "${loja.nome}" (${loja.id}, CNPJ ${loja.cnpj}) de ${arqLugares}; anotado em ${arqFora}.`);
console.log(`Para valer no site: git add lugares/ && git commit -m "Tira ${loja.nome} do mapa" && git push`);
