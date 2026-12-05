// Regras de leitura do DJEN (Diário de Justiça Eletrônico Nacional do CNJ), num lugar só.
// Usado pelo script em lote (scripts/djen.mjs, no Node) e pela busca ao vivo no navegador
// (js/dados/aovivo.js). Por isso não importa nada do Node: a regra de privacidade é a mesma nos dois.
//
// Privacidade: o texto das publicações é lido só para conferir a empresa e nunca sai daqui.
// De cada parte, fica o nome apenas se for claramente empresa ou órgão público; pessoas viram
// "pessoa física", sem nome. Advogados não entram (não são destinatários como parte).

export const API_DJEN = "https://comunicaapi.pje.jus.br/api/v1/comunicacao";
export const PAGINAS = 5;            // até 500 publicações por tribunal
export const RECENTE_MESES = 18;     // publicação mais nova que isso = processo ativo

// Tribunais que cobrem cada estado: Justiça estadual, do Trabalho e Federal.
// SP tem dois TRTs (capital e Campinas); os dois entram.
const TRT = { RJ: [1], SP: [2, 15], MG: [3], RS: [4], BA: [5], PE: [6], CE: [7], PA: [8], AP: [8], PR: [9], DF: [10], TO: [10],
  AM: [11], RR: [11], SC: [12], PB: [13], RO: [14], AC: [14], MA: [16], ES: [17], GO: [18], AL: [19], SE: [20], RN: [21],
  PI: [22], MT: [23], MS: [24] };
const TRF = { RJ: 2, ES: 2, SP: 3, MS: 3, RS: 4, SC: 4, PR: 4, AL: 5, CE: 5, PB: 5, PE: 5, RN: 5, SE: 5, MG: 6 };
export function tribunaisDaUf(uf) {
  if (!TRT[uf]) throw new Error(`UF desconhecida: ${uf}`);
  return [`TJ${uf}`, ...TRT[uf].map((n) => `TRT${n}`), `TRF${TRF[uf] || 1}`];
}

// ---------- Nomes ----------
export const semAcento = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
// "S A" (de S/A, S.A.) sai em par; um "A" sozinho é inicial de nome ("R. A. ZANATTA") e fica.
// Tirar o "A" solto fazia a busca virar "R ZANATTA", que o DJEN não acha.
const SUFIXOS = new Set("LTDA ME EPP EIRELI SA SS LIMITADA CIA".split(" "));
export function normalNome(s) {
  const t = semAcento(s || "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  const fica = [];
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "S" && t[i + 1] === "A") { i++; continue; }
    if (!SUFIXOS.has(t[i])) fica.push(t[i]);
  }
  return fica.join(" ");
}
// Palavras inteiras do nome, sem acento, em maiúsculas.
const fichasNome = (s) => semAcento(s || "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
const temCia = (s) => /(^|[^A-Z])(CIA|COMPANHIA)([^A-Z]|$)/.test(semAcento(s || "").toUpperCase());
// Forma de empresa escrita no nome (para não confundir "FULANO LTDA" com a pessoa FULANO).
const FORMA_PJ = /(^|[^A-Z])(LTDA|LIMITADA|EIRELI|EPP|ME|CIA|COMPANHIA|SOCIEDADE|S\s*[./]\s*A)([^A-Z.]|\.|$)/;

// O destinatário da publicação é a empresa procurada? Mesmo nome sem os sufixos e, além disso:
//  - "& CIA" faz parte da identidade ("BORDIGNON & CIA LTDA" não é "BORDIGNON LTDA");
//  - se o nome da empresa pode ser o de uma pessoa, o destinatário precisa vir escrito como empresa,
//    senão os processos da pessoa física de mesmo nome entram na ficha da empresa.
function criarEhAlvo(razao, alvo, natureza) {
  const cia = temCia(razao);
  const exigirForma = !nomeDeEmpresaSeguro(razao, natureza);
  return (nome) => normalNome(nome) === alvo && temCia(nome) === cia &&
    (!exigirForma || FORMA_PJ.test(semAcento(nome || "").toUpperCase()));
}

// Parece empresa ou órgão público? Só então o nome pode aparecer no app (e ainda passa por
// nomeDeEmpresaSeguro). Palavras inteiras; S.A. só com pontuação ("DE SA" é o sobrenome Sá).
const PALAVRAS_PJ = new Set(`LTDA LIMITADA EIRELI EPP ME BANCO CAIXA COMPANHIA CIA COOPERATIVA ASSOCIACAO SINDICATO
  CONDOMINIO INSTITUTO FUNDACAO FUNDO MUNICIPIO ESTADO UNIAO FAZENDA INSS MINISTERIO PREFEITURA EMPRESA COMERCIO
  INDUSTRIA SERVICOS CONSTRUTORA INCORPORADORA SHOPPING SUPERMERCADO FARMACIA SEGURADORA SEGUROS TELECOM ENERGIA
  HOSPITAL UNIVERSIDADE ESCOLA IGREJA PARTICIPACOES ADMINISTRADORA HOLDING`.split(/\s+/));
export const pareceEmpresa = (nome) =>
  fichasNome(nome).some((t) => PALAVRAS_PJ.has(t)) || /(^|[^A-Z])S\s*[./]\s*A([^A-Z]|$)/.test(semAcento(nome || "").toUpperCase());

// Órgãos e empresas públicas: o nome sempre pode aparecer.
const PUBLICO = /(^|[^A-Z])(UNIAO|FAZENDA (NACIONAL|PUBLICA|ESTADUAL|MUNICIPAL|DO ESTADO)|ESTADO D[OE] |MUNICIPIO D|PREFEITURA|INSS|INSTITUTO NACIONAL DO SEGURO|MINISTERIO PUBLICO|DEFENSORIA|PROCURADORIA|CAIXA ECONOMICA FEDERAL|BANCO DO BRASIL|CONSELHO (REGIONAL|FEDERAL)|ORDEM DOS ADVOGADOS|AGENCIA NACIONAL|UNIVERSIDADE FEDERAL|INSTITUTO FEDERAL|DETRAN|CORSAN|AUTARQUIA|SECRETARIA D)/;

// Natureza jurídica da Receita (quando se sabe): decide antes de qualquer palpite pelo nome.
//   1xxx administração pública; 2011 empresa pública; 2038 economia mista; 2046/2054 S.A.; 2143 cooperativa;
//   3xxx associações, fundações, condomínios, igrejas, sindicatos → nome pode aparecer.
//   2135 empresário individual; 2321 sociedade unipessoal de advocacia; 4xxx pessoa física → nunca.
const NATUREZA_SEGURA = new Set(["2011", "2038", "2046", "2054", "2143"]);
const NATUREZA_PESSOA = new Set(["2135", "2321"]);

// Palavras de ramo de negócio (início da palavra): "COMERCIAL", "DISTRIBUIDORA", "FARMACIA"…
// Comparadas palavra por palavra, para "VARGAS" não virar "GAS" nem "FREDERICO" virar "REDE".
const NEGOCIO = /^(COMERCI|INDUSTRI|SERVIC|DISTRIBUI|ALIMENT|MOVEIS|CONFEC|FARMA|DROGA|HOTE|RESTAURA|AUTO|TRANSPORT|CONSTRU|EDUCA|SAUDE|ODONTO|MEDIC|LOJA|MERCADO|COMBUSTI|POSTO|BANCO|COOPERATIV|PARTICIPA|EMPREEND|ADMINISTRA|TECNOLOG|SOLUC|VAREJ|ATACAD|CALCADO|ESPORT|PRODUTO|ARTIGO|PRESENTE|IMPORT|EXPORT|AGRO|PANIFIC|PADARIA|SORVET|CAFE|BAR$|LANCHE|PIZZ|BURGER|SUSHI|TEMAKI|GRILL$|CHURRASC|ACADEMIA|CLINICA|LABORAT|OTICA|OPTICA|JOIA|PET$|VETERIN|CABELE|ESTETICA|BELEZA|COSMETIC|ELETRO|INFORMATICA|TELECOM|CELULAR|VEICULO|PECAS|MATERIA|FERRAGE|TINTAS|MADEIREIRA|HOTEIS|TURISMO|VIAGE|EVENTO|LOTERI|ESCOLA|CURSO|IDIOMA|IMOVE|IMOBILI|SEGURO|CORRETORA|MODA|ROUPA|VESTUARIO|CLOTHING|PAPELARIA|LIVRARIA|GAMES|BRINQUED|PISCINA|CONCRETO|MAQUINA|CLUBE|ASSOCIA|FUNDACAO|INSTITUTO|SINDICATO|IGREJA|MITRA|PAROQUIA|HOSPITAL|DELIVERY|SABORES|COZINHA|DOCES|BEBIDA|SUPER|SHOP|STORE|CENTER|CENTRO|GRUPO|REDE$|EMPRESA|NEGOCIO|GESTAO|CONSULTORIA|ENGENHARIA|ARQUITET|CONTABIL|LOGISTIC|EXPRESS|FRANQUIA|FRANCHISING|ACESSORIO|PERFUM|ESTOFAD|DECORA|ILUMINA|VIDRA|MARMOR|METALURG|PLASTIC|EMBALAG|GRAFICA|EDITORA|MIDIA|COMUNICA|PUBLICIDAD|MARKETING|ENERGIA|SOLAR|AGUA$|GAS$|PNEU|MECANICA|FUNILARIA|LAVAGEM|ESTACIONAMENTO|LOCADORA|LOCACAO|ALUGUEL|SANDALIA|UTILIDADE|DOMESTIC|ARQUIDIOCES|DIOCES|ASSISTENCIA|CAIXA|FEDERAL|ESTADUAL|MUNICIP|CONGREGAC|CRISTA|EVANGELIC|FRUTEIRA|FRUTA|HORTI|STORAGE|ARMAZEM|DEPOSITO|CONFEITARIA|PAES|CARNES|ACOUGUE|EMPORIO|BOUTIQUE|ATELIE|STUDIO|ESTUDIO|DESIGN|SISTEMA|DIGITAL|NET$|WEB$|ONLINE)/;
// "SA" solto não sai: sem pontuação pode ser o sobrenome Sá. IRMAOS/FILHOS só dizem que é negócio de família.
const VAZIAS = new Set(`DE DA DO DAS DOS E EM LTDA LIMITADA ME EPP EIRELI CIA COMPANHIA SOCIEDADE SS IRMAOS IRMAO FILHOS`.split(/\s+/));

// O nome desta empresa pode aparecer na tela sem expor uma pessoa? Só quando claramente não é nome de
// gente. Na dúvida, não: o app mostra a loja e os processos sem o nome.
export function nomeDeEmpresaSeguro(razao, natureza) {
  const nat = String(natureza || "");
  if (NATUREZA_PESSOA.has(nat) || nat.startsWith("4")) return false;
  if (NATUREZA_SEGURA.has(nat) || nat.startsWith("1") || nat.startsWith("3")) return true;
  const r = semAcento(razao || "").toUpperCase();
  if (!r.trim()) return false;
  if (/ADVOGAD|ADVOCACIA/.test(r)) return false;               // escritório de advocacia leva o nome do advogado
  if (/(^|[^A-Z])S\s*[./]\s*A([^A-Z]|$)/.test(r)) return true; // S.A.
  if (PUBLICO.test(r)) return true;
  // Tirando palavras de ramo, conectivos e sufixos, o que sobra é o "nome próprio" da empresa.
  // Inicial solta ("R A ZANATTA") ou dois nomes ou mais ("JOLVANI GAUER") → pode ser gente.
  const resto = fichasNome(r).filter((t) => !VAZIAS.has(t) && !NEGOCIO.test(t) && !/^\d+$/.test(t));
  return resto.length <= 1 && !resto.some((t) => t.length === 1);
}
export const razaoComNomeDePessoa = (razao, natureza) => !nomeDeEmpresaSeguro(razao, natureza);

// A comarca (ou a sede da vara) como nome inteiro no órgão julgador: "SANTANA" não casa com "SANTANA DO
// LIVRAMENTO", nem "SANTA MARIA" com "SANTA MARIA DO HERVAL". Vale "COMARCA DE PASSO FUNDO", "VARA DO
// TRABALHO DE PASSO FUNDO", "CEJUSC JT PASSO FUNDO". Pontuação não importa ("SANT'ANA" = "SANT ANA").
const escaparRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const paraComparar = (t) => semAcento(t || "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
export function criarNaComarca(nomes) {
  const lista = [].concat(nomes || []).filter(Boolean);
  if (!lista.length) return () => true;
  const res = lista.map((n) => new RegExp(` ${escaparRe(paraComparar(n))}(?= )(?! (DO|DA|DE|DOS|DAS) [A-Z])`));
  return (orgao) => { const o = ` ${paraComparar(orgao)} `; return res.some((re) => re.test(o)); };
}
// Cada tribunal tem a própria sede para o município (scripts/jurisdicoes-rs.json): Camargo é da Comarca de
// Marau, da Vara do Trabalho de Passo Fundo (ou do Posto de Marau) e da subseção federal de Passo Fundo.
// Sem a tabela, vale a comarca para todos.
const sigla = (t) => String(t || "").toUpperCase().replace(/[^A-Z0-9]/g, "");   // "TRT-4" → "TRT4"
function criarNaJurisdicao(orgaos, comarca) {
  const geral = criarNaComarca(comarca);
  const porTribunal = new Map(Object.entries(orgaos || {}).map(([t, nomes]) => [sigla(t), criarNaComarca(nomes)]));
  return (tribunal, orgao) => (porTribunal.get(sigla(tribunal)) || geral)(orgao);
}

const CLASSE_FISCAL = /EXECU[CÇ][AÃ]O FISCAL/i, JUIZADO = /JUIZADO ESPECIAL/i;
const POLO = { P: "PASSIVO", A: "ATIVO" };
const mesesAtras = (data) => (Date.now() - new Date(data)) / (30.44 * 864e5);
// Link oficial do documento publicado, só se for HTTPS num site da Justiça (*.jus.br).
function linkOficial(u) {
  try { const url = new URL(u); return url.protocol === "https:" && /(^|\.)jus\.br$/.test(url.hostname) ? url.href : null; } catch { return null; }
}

// Busca uma empresa em todos os tribunais e devolve os processos no formato comum
// ({numero_cnj, fontes:[{sigla, capa, envolvidos…}]}), o mesmo dos fornecedores pagos.
// pedir(params) → resposta JSON da API; quem chama decide como esperar, repetir e identificar-se.
// emParalelo: consultar os tribunais ao mesmo tempo. O navegador usa (uma empresa grande cai de ~40 s
// para ~15 s); o lote não, porque várias empresas seguidas em paralelo estouram os 20 pedidos/min.
// paginas: até quantas páginas ler por tribunal. "cortado" avisa que havia mais e o resultado está incompleto.
// rapida: um pedido só, sem escolher tribunal (o DJEN devolve de todos), filtrado aqui pelos tribunais
// da cidade. Para a maioria das lojas (menos de 100 publicações) já é o resultado completo, com 1 pedido
// em vez de 3. É o que a varredura do navegador usa para colorir o mapa.
export async function consultarEmpresa({ razao, cnpj, comarca, orgaos, tribunais, natureza }, pedir, aoProgresso, { emParalelo = false, paginas = PAGINAS, rapida = false } = {}) {
  let cortado = false;
  // Quando um tribunal tem mais publicações do que dá para ler, guarda a data da mais antiga lida:
  // a lista só está completa daí em diante. Empresa grande (banco, rede) esgota 500 publicações do
  // estado em poucos dias, e sem esse aviso pareceria ter quase nenhum processo.
  const cortes = [];
  const alvo = normalNome(razao);
  const ehAlvo = criarEhAlvo(razao, alvo, natureza);
  const ehParte = (it) => (it.destinatarios || []).some((d) => ehAlvo(d.nome));
  const naJurisdicao = criarNaJurisdicao(orgaos, comarca);
  const porProcesso = new Map();
  let publicacoes = 0, descartadas = 0, foraDaComarca = 0, feitos = 0;
  async function lerTribunal(tribunal) {   // tribunal null = todos de uma vez (modo rápido)
    let maisAntiga = null;
    for (let pagina = 1; pagina <= paginas; pagina++) {
      const r = await pedir({ nomeParte: alvo, ...(tribunal && { siglaTribunal: tribunal }), itensPorPagina: 100, pagina });
      aoProgresso?.({ tribunal, pagina, pedidos: ++feitos });
      const itens = r.items || [];
      for (const it of itens) {
        publicacoes++;
        const dia = String(it.data_disponibilizacao || "").slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(dia) && (!maisAntiga || dia < maisAntiga)) maisAntiga = dia;
        // Só conta quando a empresa é PARTE (destinatária). Mencionada só no texto, ela costuma ser
        // terceira (ex.: empregadora mandada descontar pensão de alguém) ou é um sobrenome comum.
        if (!tribunais.includes(it.siglaTribunal)) continue;   // modo rápido: tribunal de outro estado
        if (!ehParte(it)) { descartadas++; continue; }
        if (!naJurisdicao(it.siglaTribunal, it.nomeOrgao)) { foraDaComarca++; continue; }
        const numero = it.numeroprocessocommascara || it.numero_processo;
        const p = porProcesso.get(numero) || { numero, tribunal: it.siglaTribunal, classe: it.nomeClasse, orgao: it.nomeOrgao, datas: [], partes: new Map() };
        p.datas.push(it.data_disponibilizacao);
        // Guarda o link da publicação mais recente: é o documento que prova o processo.
        if (!p.ultima || it.data_disponibilizacao >= p.ultima) { p.ultima = it.data_disponibilizacao; p.link = linkOficial(it.link) || p.link; }
        for (const d of it.destinatarios || []) {
          const daEmpresa = ehAlvo(d.nome);
          const chave = daEmpresa ? "__empresa" : normalNome(d.nome);
          if (!p.partes.has(chave)) p.partes.set(chave, daEmpresa
            ? { nome: razao, tipo_pessoa: "JURIDICA", cnpj, polo: POLO[d.polo] || null }
            : pareceEmpresa(d.nome) ? { nome: d.nome, tipo_pessoa: "JURIDICA", polo: POLO[d.polo] || null }
            : { tipo_pessoa: "FISICA", polo: POLO[d.polo] || null });
        }
        porProcesso.set(numero, p);
      }
      if (itens.length < 100) break;
      if (pagina === paginas) { cortado = true; if (maisAntiga) cortes.push(maisAntiga); }
    }
  }
  if (rapida) await lerTribunal(null);
  else if (emParalelo) await Promise.all(tribunais.map(lerTribunal));
  else for (const t of tribunais) await lerTribunal(t);
  const processos = [...porProcesso.values()].map((p) => {
    const datas = p.datas.sort();
    const recente = mesesAtras(datas.at(-1)) <= RECENTE_MESES;
    const trabalhista = /^TRT/.test(p.tribunal);
    return {
      numero_cnj: p.numero, data_inicio: null,
      data_ultima_movimentacao: datas.at(-1), quantidade_movimentacoes: datas.length,
      fontes: [{
        sigla: p.tribunal.replace(/^(TRT|TRF)(\d)/, "$1-$2"), grau: /TURMA|C[AÂ]MARA|GABINETE/i.test(p.orgao || "") ? 2 : 1,
        segredo_justica: false, arquivado: null, status_predito: recente ? "ATIVO" : "INATIVO", url: p.link || null,
        capa: {
          classe: p.classe, assunto: null, assuntos: [], materias: [],
          area: trabalhista ? "TRABALHISTA" : CLASSE_FISCAL.test(p.classe) ? "TRIBUTARIO" : JUIZADO.test(p.classe) ? "CONSUMIDOR" : null,
          situacao: recente ? "Com publicação recente" : "Sem publicação recente",
          orgao_julgador: p.orgao, valor_causa: null, data_distribuicao: null, data_arquivamento: null,
        },
        envolvidos: [...p.partes.values()],
      }],
    };
  });
  // Vários tribunais cortados: vale a data mais recente entre eles (antes dela, algum ficou de fora).
  const cobreDesde = cortes.sort().at(-1) || null;
  return { processos, publicacoes, descartadas, foraDaComarca, pedidos: feitos, cortado, cobreDesde };
}
