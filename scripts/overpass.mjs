// Consulta ao Overpass (OpenStreetMap), usada por osm.mjs, ruas.mjs e rs.mjs.
import net from "node:net";

// Nome de arquivo da cidade: sem acento, minúsculas, só letras, números e hífen ("Sant'Ana do Livramento"
// → "santana-do-livramento"; "Xangri-lá" → "xangri-la").
export const slugDe = (cidade) => cidade.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "").replace(/-+/g, "-");

// Argumentos comuns de osm.mjs e ruas.mjs: "<cidade>" [UF] [--rel <id da relação no OSM>].
// Com --rel, a área é o contorno exato do município (sem depender do nome, que pode repetir ou divergir).
export function areaDaCidade(argv) {
  const i = argv.indexOf("--rel");
  const rel = i >= 0 ? Number(argv[i + 1]) : null;
  const [cidade = "Passo Fundo", uf] = argv.filter((a, k) => !a.startsWith("--") && argv[k - 1] !== "--rel");
  const area = rel ? `area(${3600000000 + rel})->.cidade;`
    : uf ? `area["ISO3166-2"="BR-${uf}"]->.uf;\nrel(area.uf)["name"="${cidade}"]["boundary"="administrative"]["admin_level"="8"];\nmap_to_area->.cidade;`
    : `area["name"="${cidade}"]["boundary"="administrative"]["admin_level"="8"]->.cidade;`;
  return { cidade, area, slug: slugDe(cidade) };
}

// O Node dá só 250 ms para cada endereço do servidor responder; em conexões lentas isso não basta.
net.setDefaultAutoSelectFamilyAttemptTimeout(3000);

// O Overpass é público e às vezes lota: tenta de novo com espera crescente, alternando servidores.
const SERVIDORES = [
  "https://overpass-api.de/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];
export async function perguntar(consulta) {
  for (let i = 0, espera = 5000; i < 8; i++, espera = Math.min(espera * 2, 60_000)) {
    const url = SERVIDORES[i % SERVIDORES.length];
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "data-venia/0.1 (projeto pessoal)" },
        body: "data=" + encodeURIComponent(consulta),
      });
      if (r.ok) {
        // Servidor quebrado responde 200 com uma página de erro em HTML; consulta que estourou o tempo vem
        // com "remark" de erro e só parte dos dados. As duas contam como falha: tenta o próximo servidor.
        const texto = await r.text();
        let dados = null;
        try { dados = JSON.parse(texto); } catch { /* HTML de erro */ }
        if (dados && !/error/i.test(dados.remark || "")) return dados;
        console.warn(`  ${new URL(url).host} respondeu com erro (${(dados?.remark || texto).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 90)}); nova tentativa em ${espera / 1000}s`);
      } else console.warn(`  ${new URL(url).host} respondeu ${r.status}; nova tentativa em ${espera / 1000}s`);
    } catch (e) {
      console.warn(`  ${new URL(url).host} falhou (${e.cause?.code || e.message}); nova tentativa em ${espera / 1000}s`);
    }
    await new Promise((ok) => setTimeout(ok, espera));
  }
  throw new Error("Overpass indisponível depois de 8 tentativas");
}
