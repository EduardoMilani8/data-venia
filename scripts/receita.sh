#!/usr/bin/env bash
# Passo 2 dos dados reais: filtra a base aberta de CNPJs da Receita para uma cidade.
# Baixa cada .zip para o disco (retomando se a conexão cair), confere o zip inteiro, lê, guarda só as
# linhas que interessam e apaga o zip. Ler direto da rede perdia linhas em silêncio quando a conexão caía.
#
# Uso: scripts/receita.sh <lançamento> <código do município na Receita | UF:<sigla>> <saída>
#   ex.: scripts/receita.sh 2026-11 8785 dados-reais/receita-passo-fundo
#        scripts/receita.sh 2026-11 UF:RS dados-reais/receita-rs    (estado inteiro numa leitura só;
#        depois scripts/receita-por-cidade.mjs separa por município)
#
# Sai:
#   estabelecimentos.csv  ativos da cidade, sem telefone nem e-mail
#   empresas.csv          razão social, natureza jurídica e porte desses CNPJs
#   simples.csv           se é MEI
# O arquivo de sócios (nomes de pessoas) não é baixado.

set -euo pipefail
LANC="${1:?lançamento, ex. 2026-11}"
MUN="${2:?código do município, ex. 8785}"
OUT="${3:?pasta de saída}"
TOKEN="gn672Ad4CF8N6TK"   # compartilhamento público da Receita (não é segredo)
BASE="https://arquivos.receitafederal.gov.br/public.php/webdav/Dados/Cadastros/CNPJ/$LANC"
mkdir -p "$OUT"

# Até 5 tentativas; cada uma retoma do ponto onde parou (-C -). Só lê depois que "unzip -t" confere o zip
# inteiro. Se não der, sai com erro (e o script inteiro para: nada de resultado incompleto em silêncio).
baixar() {
  local zip="$OUT/.$1"
  for t in 1 2 3 4 5; do
    curl -sS --fail -C - --retry 5 --retry-delay 10 --retry-all-errors -u "$TOKEN:" -o "$zip" "$BASE/$1" \
      && unzip -tqq "$zip" >/dev/null 2>&1 && break
    echo "  [$(date +%T)] $1: download incompleto ou corrompido (tentativa $t de 5)" >&2
    unzip -tqq "$zip" >/dev/null 2>&1 || [ "$t" -lt 3 ] || rm -f "$zip"   # da 3ª em diante, recomeça do zero
    sleep 15
  done
  unzip -tqq "$zip" >/dev/null 2>&1 || { echo "  [$(date +%T)] $1: FALHOU depois de 5 tentativas" >&2; rm -f "$zip"; return 1; }
  unzip -p "$zip" | iconv -f ISO-8859-1 -t UTF-8
  rm -f "$zip"
}
export -f baixar; export BASE TOKEN MUN OUT

# Campos separados por ";" e entre aspas. Estabelecimentos: 6 = situação ("02" ativa), 21 = município.
# Guarda: cnpj básico, ordem, dv, matriz/filial, nome fantasia, situação, início, CNAE,
#         tipo de logradouro, logradouro, número, complemento, bairro, CEP, UF, município.
filtrar_estab() {
  set -o pipefail
  # MUN "UF:RS" filtra pela UF (campo 20); senão, pelo código do município (campo 21).
  baixar "$1" | awk -F'";"' -v m="$MUN" 'BEGIN{OFS=";"; uf = (m ~ /^UF:/) ? substr(m, 4) : ""} { gsub(/^"|"\r?$/, ""); if ((uf != "" ? $20 == uf : $21 == m) && $6 == "02") print $1,$2,$3,$4,$5,$6,$11,$12,$14,$15,$16,$17,$18,$19,$20,$21 }'
}
export -f filtrar_estab

echo "[$(date +%T)] Estabelecimentos (10 arquivos, 3 por vez)…"
seq 0 9 | xargs -P 3 -I{} bash -c 'filtrar_estab Estabelecimentos{}.zip > "'"$OUT"'/estab.{}.part" && echo "  [$(date +%T)] Estabelecimentos{} ok: $(wc -l < "'"$OUT"'/estab.{}.part") linhas"'
cat "$OUT"/estab.*.part > "$OUT/estabelecimentos.csv" && rm "$OUT"/estab.*.part
cut -d';' -f1 "$OUT/estabelecimentos.csv" | sort -u > "$OUT/basicos.txt"
echo "[$(date +%T)] $(wc -l < "$OUT/estabelecimentos.csv") estabelecimentos ativos, $(wc -l < "$OUT/basicos.txt") empresas"

# Empresas: 1 cnpj básico, 2 razão social, 3 natureza jurídica, 6 porte
filtrar_empresas() {
  set -o pipefail
  baixar "$1" | awk -F'";"' -v lista="$2" 'BEGIN{OFS=";"; while ((getline k < lista) > 0) ok[k]=1} { gsub(/^"|"\r?$/, ""); if ($1 in ok) print $1,$2,$3,$6 }'
}
export -f filtrar_empresas
echo "[$(date +%T)] Empresas (10 arquivos)…"
seq 0 9 | xargs -P 3 -I{} bash -c 'filtrar_empresas Empresas{}.zip "'"$OUT"'/basicos.txt" > "'"$OUT"'/emp.{}.part"'
cat "$OUT"/emp.*.part > "$OUT/empresas.csv" && rm "$OUT"/emp.*.part
echo "[$(date +%T)] $(wc -l < "$OUT/empresas.csv") empresas"
# Toda empresa dos estabelecimentos precisa ter razão social; faltar é sinal de download incompleto.
FALTAM=$(( $(wc -l < "$OUT/basicos.txt") - $(cut -d';' -f1 "$OUT/empresas.csv" | sort -u | wc -l) ))
if [ "$FALTAM" -gt 0 ]; then echo "[$(date +%T)] ERRO: $FALTAM empresas sem razão social (download incompleto?)" >&2; exit 1; fi

# Simples: 1 cnpj básico, 5 opção pelo MEI ("S"/"N")
echo "[$(date +%T)] Simples…"
baixar Simples.zip | awk -F'";"' -v lista="$OUT/basicos.txt" 'BEGIN{OFS=";"; while ((getline k < lista) > 0) ok[k]=1} { gsub(/^"|"\r?$/, ""); if ($1 in ok) print $1,$5 }' > "$OUT/simples.csv"
echo "[$(date +%T)] $(grep -c ';S$' "$OUT/simples.csv" || true) MEIs entre $(wc -l < "$OUT/simples.csv") no Simples"
echo "[$(date +%T)] pronto"
