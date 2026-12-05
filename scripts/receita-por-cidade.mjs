// Separa a Receita de um estado inteiro (scripts/receita.sh <lanç> UF:RS <pasta>) em uma pasta por município,
// no formato que o casar.mjs lê: <pasta>/mun/<código>/{estabelecimentos,empresas,simples}.csv.
// Grava também <pasta>/municipios.json ({ código: nome na Receita }), para achar o código pelo nome.
// Uso: node scripts/receita-por-cidade.mjs dados-reais/receita-rs

import { createReadStream } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { execFileSync } from "node:child_process";

const pasta = process.argv[2];
if (!pasta) throw new Error("Uso: node scripts/receita-por-cidade.mjs <pasta da receita do estado>");
const linhas = (arq) => createInterface({ input: createReadStream(`${pasta}/${arq}`, "utf8"), crlfDelay: Infinity });

// Estabelecimentos: o código do município é o último campo (o complemento do endereço pode ter ";").
const porMunicipio = new Map();   // código → linhas
for await (const l of linhas("estabelecimentos.csv")) {
  if (!l) continue;
  const cod = l.slice(l.lastIndexOf(";") + 1);
  (porMunicipio.get(cod) || porMunicipio.set(cod, []).get(cod)).push(l);
}
console.log(`${[...porMunicipio.values()].reduce((s, v) => s + v.length, 0)} estabelecimentos em ${porMunicipio.size} municípios`);

// Empresas e Simples por CNPJ básico (primeiro campo).
const indexar = async (arq) => {
  const m = new Map();
  for await (const l of linhas(arq)) if (l) m.set(l.slice(0, l.indexOf(";")), l);
  return m;
};
const empresas = await indexar("empresas.csv");
const simples = await indexar("simples.csv");
console.log(`${empresas.size} empresas, ${simples.size} no Simples`);

for (const [cod, estabs] of porMunicipio) {
  const basicos = new Set(estabs.map((l) => l.slice(0, l.indexOf(";"))));
  const de = (m) => [...basicos].map((b) => m.get(b)).filter(Boolean).join("\n");
  await mkdir(`${pasta}/mun/${cod}`, { recursive: true });
  await writeFile(`${pasta}/mun/${cod}/estabelecimentos.csv`, estabs.join("\n") + "\n");
  await writeFile(`${pasta}/mun/${cod}/empresas.csv`, de(empresas) + "\n");
  await writeFile(`${pasta}/mun/${cod}/simples.csv`, de(simples) + "\n");
}

// Nomes dos municípios: a tabela da Receita (código → nome, sem UF) só para os códigos deste estado.
const tabela = execFileSync("unzip", ["-p", "dados-reais/Municipios.zip"]).toString("latin1");
const nomes = Object.fromEntries(tabela.split("\n").map((l) => l.replace(/\r$/, "").split('";"').map((c) => c.replace(/^"|"$/g, "")))
  .filter(([cod]) => porMunicipio.has(cod)));
await writeFile(`${pasta}/municipios.json`, JSON.stringify(nomes, null, 1));
console.log(`${Object.keys(nomes).length} municípios com nome → ${pasta}/municipios.json`);
