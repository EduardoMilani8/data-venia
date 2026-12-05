// Onde correm os processos das empresas de um município: comarca do TJRS, Vara do Trabalho e subseção
// federal, pela tabela scripts/jurisdicoes-rs.json (gerada por scripts/jurisdicoes.mjs).
// jurisdicaoDe("Passo Fundo" ou "passo-fundo", "RS") →
//   { comarca: "PASSO FUNDO", orgaos: { TJRS: [...], TRT4: [...], TRF4: [...] } }   ou null (sem tabela).

import { readFile } from "node:fs/promises";

const semAcento = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
const chave = (s) => semAcento(s).toUpperCase().replace(/[^A-Z ]/g, " ").replace(/\s+/g, " ").trim();

export async function jurisdicaoDe(municipio, uf) {
  if (String(uf).toUpperCase() !== "RS") return null;
  const tabela = JSON.parse(await readFile(new URL("./jurisdicoes-rs.json", import.meta.url), "utf8"));
  const k = chave(String(municipio).replace(/-/g, " "));
  const j = tabela.municipios[tabela.apelidos[k] || k];
  if (!j) return null;
  // Comarca em maiúsculas sem acento: é também parte da chave do cache no navegador (empresa + comarca).
  return { comarca: chave(j.TJRS[0]), orgaos: { TJRS: j.TJRS, TRT4: j.TRT4, TRF4: j.TRF4 } };
}
