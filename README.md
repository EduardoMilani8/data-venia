# Data Venia

Um mapa 3D das lojas perto de você e dos processos judiciais em que a empresa por trás de cada uma aparece.
Abra o site na rua, toque na loja à sua frente e veja os processos da empresa: tipo, situação, última publicação e links para conferir no tribunal.

**Abrir:** https://eduardomilani8.github.io/data-venia/ (dados reais nas cidades cobertas) · [demonstração com dados fictícios](https://eduardomilani8.github.io/data-venia/?modo=demo) · [Sobre](https://eduardomilani8.github.io/data-venia/sobre.html)

> *Data venia* é a expressão que advogados usam para discordar "com a devida licença". Aqui, também é um trocadilho com dados.

**Estado atual (dezembro de 2026):** em teste, com dados reais de **332 cidades do Rio Grande do Sul** (8.827 lojas). Passo Fundo foi revisada à mão; nas outras entram só as ligações loja ↔ empresa de confiança alta. Fora delas o site avisa que ainda não chegou lá, lista as cidades cobertas e oferece a demonstração, em que empresas, CNPJs e processos são fictícios.

**Como funciona:** as lojas de cada cidade e a empresa por trás de cada uma (loja ↔ CNPJ) ficam em `lugares/<cidade>.json`, publicados com o site. Os processos são buscados na hora, pelo navegador de quem usa, no Diário de Justiça Eletrônico Nacional (DJEN) do CNJ, filtrados pelas varas que atendem a cidade. Não há servidor: o site é estático (GitHub Pages).

## Recursos

- Mapa 3D com prédios; pinos coloridos pelo tipo de processo mais comum (consumidor, trabalhista, tributário, cível), tamanho pela quantidade, anel para loja ainda não consultada
- Abertura que espera as 10 lojas mais perto; depois, consulta as outras em segundo plano, primeiro onde a pessoa está olhando
- Ficha da empresa: processos em que ela é ré (50 por vez), os que ela mesma moveu à parte, aviso de lista incompleta para empresas muito grandes, aviso quando a loja está registrada em outro nome
- Busca por nome ou CNPJ, filtros por tipo, mapa de calor, tema claro/escuro pelo sol do lugar
- Celular: ficha como folha de baixo (metade da tela, arrastável), toque com folga nos pinos, lista quando há várias lojas no mesmo ponto
- No computador, endereço digitado quando a localização é imprecisa; no celular, o GPS
- Falhas tratadas: DJEN fora do ar, pedido travado, mapa de fundo fora, cache estragado, localização negada ou sem resposta

## Rodar

Precisa de Node 18 ou mais novo. Não há dependências para instalar.

```bash
node server.js
```

Abra http://localhost:5173. O navegador pede a sua localização; negada ou fora das cidades cobertas, a abertura lista as cidades que existem.
Para ver um lugar específico: `http://localhost:5173/?lat=-28.2606&lng=-52.4000&nome=Centro`. O mapa precisa de WebGL.

Modos: (padrão) ao vivo, com `lugares/*.json` e o DJEN · `?modo=demo` fictício · `?modo=api` processos já baixados em `dados-reais/` (só local).
O `server.js` local atende só este computador (`HOST=0.0.0.0` para abrir no celular pela rede de casa).

## Estrutura

| Arquivo | O que faz |
|---|---|
| `index.html`, `css/style.css` | A página do mapa |
| `sobre.html`, `css/sobre.css` | Página "Sobre": fontes dos dados, como a loja é ligada à empresa, legenda, privacidade |
| `js/main.js` | Mapa, camadas, abertura, localização, varredura ao vivo, filtros, busca, endereço digitado |
| `js/gaveta.js` | Ficha da empresa e lista de processos |
| `js/classificacao.js` | Regra **provisória** do "nível" de cada empresa (brilho do pino) — a definir |
| `js/contato.js` | E-mail de correção (vazio por enquanto; vazio = nenhum convite aparece) |
| `js/tema.js` | Tema claro/escuro pelo horário do sol |
| `js/dados/provedor.js` | Escolhe o modo; no ao vivo, acha a cidade pela posição e junta até 3 cidades perto da divisa |
| `js/dados/aovivo.js` | Consulta ao DJEN pelo navegador: limite de 20/min, prazo, tentativas, cache de 1 dia por empresa + comarca |
| `js/dados/djen.js` | Regras da consulta: confirmar a empresa, filtrar por jurisdição, esconder pessoas, lista cortada |
| `js/dados/converter.js` | Publicações → formato do app (tipo, polo, outra parte) |
| `js/dados/demo.js` | Empresas e processos fictícios para a demonstração |
| `lugares/` | Arquivos públicos: uma cidade por arquivo e o índice `cidades.json` |
| `server.js` | Servidor local (e `/api/empresas` do `?modo=api`) |

## Gerar os dados

Os scripts em `scripts/` montam os dados. O que é bruto fica em `dados-reais/`, que não vai para o git; o que o site usa vai para `lugares/`.

**O RS inteiro de uma vez** (como foi feito em dezembro de 2026):

```bash
node scripts/rs.mjs municipios                               # lista oficial dos 497 municípios (OSM, código IBGE)
curl -LO https://download.geofabrik.de/south-america/brazil/sul-latest.osm.pbf   # extrato do Sul (~430 MB)
node scripts/rs-mapa.mjs sul-latest.osm.pbf                  # lojas e ruas de cada município (~1 min)
scripts/receita.sh 2026-11 UF:RS dados-reais/receita-rs      # Receita do estado numa leitura só (1–2 h)
node --max-old-space-size=6144 scripts/receita-por-cidade.mjs dados-reais/receita-rs   # separa por município
node scripts/rs.mjs gerar                                    # casamento e publicação de cada cidade (~3 min)
```

Passo Fundo, revisada à mão, fica de fora do lote. Cidade sem nenhuma ligação de confiança alta não é publicada (165 municípios).

**Uma cidade só:** `scripts/nova-cidade.sh "Carazinho" RS` roda os passos abaixo em sequência e pula o que já existe.

| Passo | Comando | O que faz |
|---|---|---|
| 1 | `node scripts/osm.mjs "Passo Fundo" RS` | Lojas e serviços com nome, pelo Overpass (`--rel <id>` usa o contorno do município) |
| 2 | `node scripts/ruas.mjs "Passo Fundo" RS` | Traçado das ruas, para saber em que rua fica cada loja |
| 3 | `scripts/receita.sh 2026-11 8785 dados-reais/receita-passo-fundo` | Base aberta de CNPJs da Receita filtrada para a cidade (baixa, retoma e confere cada zip) |
| 4 | `node scripts/casar.mjs dados-reais/osm-passo-fundo.json dados-reais/receita-passo-fundo` | Liga cada loja ao CNPJ (nome, endereço, shopping, atividade) e gera a planilha de revisão |
| 5 | `node scripts/djen.mjs dados-reais/casamento-passo-fundo.json --max 1000` | Opcional, só para `?modo=api`: baixa os processos do DJEN, com cache por empresa |
| 6 | `node scripts/cidade.mjs dados-reais/casamento-passo-fundo.json --nome "Passo Fundo"` | Gera `lugares/<cidade>.json` e atualiza o índice |

**Revisão manual:** `dados-reais/revisao-<cidade>.csv` lista os casos duvidosos; marque `x` na opção certa (ou em "nenhuma destas") e rode o passo 4 de novo. A marca vale nas próximas execuções, mesmo se a empresa sair da Receita. `casar.mjs --sem-revisao` mede o automático usando a revisão como gabarito (em Passo Fundo, as 198 ligações de confiança alta bateram 100%).

**Onde correm os processos:** a maioria dos municípios não é sede (no RS, 164 de 497 são sede de comarca, 64 têm Vara do Trabalho, 25 são sede de subseção federal). `scripts/jurisdicoes-rs.json` diz, para cada município, a comarca do TJRS, a Vara do Trabalho (TRT4) e as subseções federais (TRF4, incluindo as varas com competência regionalizada, como a execução fiscal de Carazinho em Passo Fundo). `node scripts/jurisdicoes.mjs` refaz a tabela a partir das páginas oficiais dos três tribunais.

**Outros scripts:** `scripts/pbf.mjs` (leitor de `.osm.pbf` sem dependências), `scripts/jurisdicao-de.mjs` (consulta à tabela), `scripts/overpass.mjs` (cliente do Overpass com troca de servidor), `scripts/tirar-loja.mjs` (tira uma loja do mapa, ver abaixo), `scripts/processos.mjs` (alternativa paga ao DJEN, [BuscaProcessos](https://buscaprocessos.app.br), com chave só em `.env`).

## Regras de privacidade

- Só pessoa jurídica. Ficam fora do mapa: MEI, empresário individual, escritório de advocacia de um advogado só e consultórios/escritórios que levam o nome de quem atende.
- Empresa cujo nome registrado pode ser o de uma pessoa aparece sem esse nome (decide pela natureza jurídica da Receita e, sem ela, pelo nome; na dúvida, esconde). O nome vai no arquivo público só porque a busca no DJEN é pelo nome.
- Partes que são pessoas aparecem como "Pessoa física (nome omitido)"; empresa com nome de gente, como "Empresa (nome omitido)"; órgãos públicos pelo nome.
- Processos da pessoa física de mesmo nome não entram na ficha de "Fulano Ltda": quando o nome da empresa pode ser de gente, a parte precisa vir escrita como empresa.
- Sem quadro societário, sem CPFs, sem contador de visitas. A posição escolhida fica no `sessionStorage` da aba, não na URL.

## Uso responsável

A página [Sobre](sobre.html) explica ao público de onde vêm os dados, como a loja é ligada à empresa, o que um processo quer dizer e o que fica guardado.

**Correções:** o e-mail fica só em `js/contato.js` (`EMAIL_CORRECOES`); enquanto estiver vazio, o site não mostra convite para escrever. Quando chegar um pedido, `node scripts/tirar-loja.mjs <cidade> "<código da loja>" "<motivo>"` tira a loja de `lugares/<cidade>.json` na hora e anota em `dados-reais/fora-do-mapa.json` (fora do git), para ela não voltar ao gerar a cidade de novo. Depois, commit e push de `lugares/`. O arquivo antigo continua no histórico do git.

Processo público não é sentença. Ter processos é comum, principalmente para empresas grandes, e muitos terminam arquivados ou em acordo.

## Limites conhecidos

- **Empresas muito grandes:** o DJEN devolve no máximo 500 publicações por tribunal por consulta; para bancos e redes isso cobre poucos dias do estado. A ficha avisa "só deu para ler as publicadas desde…".
- **Segunda instância:** recursos nas Câmaras e Turmas Recursais ficam de fora (a publicação não diz a comarca de origem).
- **Ligação loja ↔ empresa:** pode errar. Sem revisão, só entra a confiança alta; ficam de fora algumas lojas.
- **Mapa:** 64 municípios do RS não têm nenhuma loja com nome no OpenStreetMap.
- **DJEN:** só processos com publicação no diário (histórico recente), sem valor da causa nem assunto detalhado. Nomes muito genéricos (ex.: "A W") fazem o DJEN responder 500.
- **Teste real:** o DJEN bloqueia navegadores automáticos (headless); o fluxo ao vivo de ponta a ponta precisa ser conferido num celular de verdade.

## Próximos passos

1. Classificação dos processos: polo (embargos e falências em que a empresa é credora hoje contam como "contra"), "Consumidor" que hoje é qualquer juizado especial, criminal aparecendo como cível, variações de nome do DJEN ("… - CEF", "… - BANRISUL") descartadas como homônimos.
2. Textos e visual: busca ainda diz "processos contra"; "Mapa de calor" e halo pulsante soam como alerta; regra de `js/classificacao.js` a definir.
3. Busca por período para mostrar todos os processos das empresas grandes; navegação da busca pelo teclado; agrupar listas longas por tipo.
4. Antes de divulgar: e-mail de correção, teste com pessoas na rua, leitura jurídica do Sobre.
5. Depois: outros estados, resumo dos processos por IA, cache compartilhado entre visitantes.

## Créditos

Mapa base © [OpenStreetMap](https://www.openstreetmap.org/copyright) e [CARTO](https://carto.com/attributions); extrato da [Geofabrik](https://download.geofabrik.de/). Renderização com [MapLibre GL JS](https://maplibre.org/). Dados de empresas: [dados abertos do CNPJ](https://dados.gov.br/) da Receita Federal. Processos: [DJEN](https://comunica.pje.jus.br) do CNJ. Jurisdições: páginas oficiais do TJRS, TRT4 e TRF4.

## Licença

[MIT](LICENSE)
