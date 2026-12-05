import { TIPOS_PROCESSO } from "./dados/demo.js";
import { EMAIL_CORRECOES, linkCorrecao } from "./contato.js";

const gaveta = document.getElementById("gaveta");
const conteudo = document.getElementById("gaveta-conteudo");
const fechar = document.getElementById("gaveta-fechar");
let aoFechar = null;

fechar.addEventListener("click", () => aoFechar?.());

// Ficha de empresa grande: 50 cartões por vez. Montar centenas de uma vez travava o celular.
const POR_VEZ = 50;
let listaAtual = [];

// Um ouvinte só para todos os cartões, inclusive os que chegam no "Mostrar mais".
conteudo.addEventListener("click", async (ev) => {
  const botao = ev.target.closest(".proc-botao");
  if (botao) {
    const item = botao.closest(".proc");
    const abre = !item.classList.contains("aberto");
    item.classList.toggle("aberto", abre);
    botao.setAttribute("aria-expanded", abre);
    return;
  }
  const copiar = ev.target.closest(".copiar");
  if (copiar) {
    try { await navigator.clipboard.writeText(copiar.dataset.numero); copiar.textContent = "Copiado"; }
    catch {
      // Sem acesso à área de transferência (navegador antigo, permissão negada): seleciona o número,
      // para a pessoa copiar pelo menu do aparelho.
      const numero = copiar.closest(".proc-corpo")?.querySelector(".proc-num");
      if (numero) {
        const faixa = document.createRange();
        faixa.selectNodeContents(numero);
        getSelection().removeAllRanges();
        getSelection().addRange(faixa);
        copiar.textContent = "Número selecionado";
      } else copiar.textContent = "Não deu para copiar";
    }
    setTimeout(() => (copiar.textContent = "Copiar número"), 1800);
    return;
  }
  const mais = ev.target.closest(".mais-processos");
  if (mais) {
    const de = Number(mais.dataset.de);
    mais.closest(".lista-proc-bloco").querySelector(".lista-proc")
      .insertAdjacentHTML("beforeend", listaAtual.slice(de, de + POR_VEZ).map((p, i) => cartao(p, i)).join(""));
    const resto = listaAtual.length - de - POR_VEZ;
    if (resto > 0) { mais.dataset.de = de + POR_VEZ; mais.textContent = botaoMais(resto); } else mais.remove();
  }
});
const botaoMais = (resto) => `Mostrar mais ${Math.min(resto, POR_VEZ)} de ${resto}`;

const data = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
const dinheiro = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const MOVIMENTOS_VISIVEIS = 3;

export const gavetaAberta = () => gaveta.classList.contains("aberta");

// Fechada, a ficha fica inerte: o Tab não passa pelos botões dela (eram 100+ invisíveis). O foco volta
// para onde estava antes de abrir (resultado da busca, botão), ou para a busca se aquilo sumiu.
let voltarFoco = null;
export function fecharGaveta() {
  const focoDentro = gaveta.contains(document.activeElement);
  gaveta.classList.remove("aberta", "cheia");
  gaveta.style.transform = "";
  gaveta.setAttribute("aria-hidden", "true");
  gaveta.inert = true;
  // Volta só para algo ainda visível (o resultado da busca some ao abrir a loja); senão, para a busca.
  const visivel = voltarFoco?.isConnected && voltarFoco.getClientRects().length > 0;
  if (focoDentro) (visivel ? voltarFoco : document.getElementById("busca"))?.focus({ preventScroll: true });
  voltarFoco = null;
}

// ---------- Alça (celular): a ficha abre na metade da tela; arrastar para cima expande, para baixo
// recolhe ou fecha. Tocar na alça alterna entre metade e tela cheia (vale também pelo teclado).
const alca = document.getElementById("gaveta-alca");
const ehFolha = () => matchMedia("(max-width: 900px)").matches;
function cheia(sim) {
  gaveta.classList.toggle("cheia", sim);
  alca.setAttribute("aria-label", sim ? "Recolher a ficha" : "Expandir a ficha");
}
alca.addEventListener("click", () => { if (!arrastou) cheia(!gaveta.classList.contains("cheia")); });
let inicio = null, arrastou = false;
alca.addEventListener("pointerdown", (ev) => {
  if (!ehFolha()) return;
  inicio = ev.clientY; arrastou = false;
  alca.setPointerCapture(ev.pointerId);
  gaveta.classList.add("arrastando");
});
alca.addEventListener("pointermove", (ev) => {
  if (inicio == null) return;
  const dy = ev.clientY - inicio;
  if (Math.abs(dy) > 6) arrastou = true;
  if (dy > 0) gaveta.style.transform = `translateY(${dy}px)`;   // só acompanha o dedo para baixo
});
const soltar = (ev) => {
  if (inicio == null) return;
  const dy = ev.clientY - inicio;
  inicio = null;
  gaveta.classList.remove("arrastando");
  gaveta.style.transform = "";
  if (!arrastou) return;
  if (dy < -40) cheia(true);
  else if (dy > 70) gaveta.classList.contains("cheia") ? cheia(false) : aoFechar?.();
  setTimeout(() => (arrastou = false), 0);
};
alca.addEventListener("pointerup", soltar);
alca.addEventListener("pointercancel", soltar);

// "COMERCIAL ZAFFARI LTDA" → "Comercial Zaffari Ltda" (siglas curtas como S/A ficam em maiúsculas).
const nomeBonito = (s) => s.toLowerCase().replace(/(^|[\s/.-])(\p{L})/gu, (_, a, l) => a + l.toUpperCase())
  .replace(/\b(S\/?a|Me|Epp|Cia)\b/g, (m) => m.toUpperCase()).replace(/\b(De|Da|Do|Das|Dos|E)\b/g, (m) => m.toLowerCase());

// Quando o letreiro não é o nome da empresa (Stok Center é da Comercial Zaffari), a ficha diz de quem
// a loja é: os processos saem com o nome da empresa e valem para todas as unidades dela.
function avisoMarca(emp) {
  if (!emp.marcaDe && !(emp.unidades > 1)) return "";
  const outras = emp.unidades - 1;
  const quem = emp.marcaDe && emp.razaoPessoal
    ? "Esta loja está registrada no nome de uma empresa que leva o nome de uma pessoa. Por privacidade, esse nome não aparece aqui. Os processos valem para a empresa inteira, não só para esta unidade."
    : emp.marcaDe
    // "registrada no nome de" serve para marca própria (Stok Center) e para franquia (O Boticário de um franqueado).
    ? `Esta loja está registrada no nome de <strong>${esc(nomeBonito(emp.marcaDe))}</strong>. É esse nome que aparece nos processos, e eles valem para a empresa inteira, não só para esta unidade.`
    : "Os processos valem para a empresa inteira, não só para esta unidade.";
  const irmas = outras === 1 ? " Outra loja neste mapa é da mesma empresa." : outras > 1 ? ` Outras ${outras} lojas neste mapa são da mesma empresa.` : "";
  return `<p class="emp-marca">${quem}${irmas}</p>`;
}

// Quando não dá para saber qual unidade da empresa é esta loja, mostrar o CNPJ completo de outra unidade
// seria errado: quem conferisse na Receita veria outro endereço. Mostra o da empresa e diz por quê.
function linhaCnpj(emp) {
  if (emp.filialCerta !== false) return `CNPJ ${esc(emp.cnpj)}`;
  const n = emp.unidadesNaCidade;
  return `CNPJ da empresa ${esc(emp.cnpj.slice(0, 10))}/…${n > 1 ? `<br><small>${n} unidades na cidade</small>` : ""}`;
}

function cabeca(emp, cat) {
  return `
    <header class="emp-cabeca" style="--cor:var(--${cat})">
      <div class="emp-tipo">${esc(emp.tipo)}</div>
      <h2 class="emp-nome" id="gaveta-titulo">${esc(emp.nome)}</h2>
      <div class="emp-cnpj">${linhaCnpj(emp)}</div>
      ${avisoMarca(emp)}
    </header>`;
}

function mostrar() {
  if (!gaveta.classList.contains("aberta") && !gaveta.contains(document.activeElement)) voltarFoco = document.activeElement;
  gaveta.inert = false;
  gaveta.classList.add("aberta");
  gaveta.setAttribute("aria-hidden", "false");
}

// Modo ao vivo: a gaveta abre na hora e vai contando o que está consultando.
// Chamada várias vezes durante a busca; da segunda em diante só troca o texto.
export function gavetaBuscando(emp, texto, fecharCb) {
  aoFechar = fecharCb;
  const atual = conteudo.querySelector(`.buscando[data-emp="${CSS.escape(emp.id)}"] .buscando-texto`);
  if (atual) { atual.textContent = texto; return; }
  conteudo.innerHTML = `${cabeca(emp, "sem")}
    <div class="buscando" data-emp="${esc(emp.id)}" role="status">
      <span class="buscando-roda" aria-hidden="true"></span>
      <p class="buscando-texto">${esc(texto)}</p>
    </div>`;
  mostrar();
  gaveta.scrollTop = 0;
}

export function gavetaFalhou(emp, motivo, fecharCb, tentarDeNovo) {
  aoFechar = fecharCb;
  conteudo.innerHTML = `${cabeca(emp, "sem")}
    <div class="vazio">
      <p><strong>Não deu para consultar os processos agora.</strong></p>
      <p>${esc(motivo)}</p>
      <button class="tentar">Tentar de novo</button>
    </div>`;
  conteudo.querySelector(".tentar").addEventListener("click", tentarDeNovo);
  mostrar();
}

// cat: categoria dominante ("consumidor", "trabalhista"…) ou "sem"; a cor vem do CSS do tema atual.
export function abrirGaveta(emp, processos, leitura, cat, fecharCb, comoAutora = []) {
  aoFechar = fecharCb;
  const n = processos.length;
  const ativos = processos.filter((p) => p.ativo).length;

  // Lista cortada (empresa com publicações demais no estado): diz até onde deu para ler.
  const desde = emp.cobreDesde ? data.format(new Date(`${emp.cobreDesde}T12:00:00`)) : null;
  const avisoCorte = desde
    ? `<p class="aviso-corte">Lista incompleta: esta empresa tem publicações demais no Diário de Justiça do estado, e só deu para ler as publicadas desde ${esc(desde)}. Processos sem publicação nesse período não aparecem aqui.</p>`
    : "";

  const porTipo = Object.keys(TIPOS_PROCESSO)
    .map((k) => [k, processos.filter((p) => p.categoria === k).length])
    .filter(([, q]) => q);

  conteudo.innerHTML = `${cabeca(emp, cat)}
    ${avisoCorte}
    ${n ? `
    <div class="emp-placar">
      <div class="placar-num" data-alvo="${n}">0</div>
      <div class="placar-texto">
        processo${n > 1 ? "s" : ""} em que a empresa é ré, ${ativos} com publicação nos últimos 18 meses
        <div class="barra-tipos" role="img" aria-label="${porTipo.map(([k, q]) => `${q} ${TIPOS_PROCESSO[k].nome}`).join(", ")}">
          ${porTipo.map(([k, q]) => `<span style="flex:${q};--cor:var(--${k})"></span>`).join("")}
        </div>
      </div>
    </div>
    <p class="nivel">${esc(contexto(processos))}</p>
    <div class="lista-proc-bloco">
      <ul class="lista-proc">
        ${processos.slice(0, POR_VEZ).map((p, i) => cartao(p, i)).join("")}
      </ul>
      ${n > POR_VEZ ? `<button type="button" class="mais-processos" data-de="${POR_VEZ}">${botaoMais(n - POR_VEZ)}</button>` : ""}
    </div>
    ${emp.totalProcessos > emp.processos?.length ? `<p class="aviso-partes">Mostrando os ${emp.processos.length} mais recentes de ${emp.totalProcessos.toLocaleString("pt-BR")} processos encontrados.</p>` : ""}
    ` : `
    <div class="vazio">
      <p><strong>${desde ? `Nenhum processo contra a empresa nas publicações desde ${esc(desde)}.` : "Nenhum processo contra a empresa."}</strong></p>
      <p>No Diário de Justiça desta comarca, a empresa não aparece como ré nos tipos de processo selecionados. Isso não garante que ela não tenha processos.</p>
    </div>`}
    ${secaoAutora(comoAutora)}
    ${n || comoAutora.length ? `<p class="aviso-partes">Nomes de pessoas físicas ficam ocultos. Ter processo não significa culpa: muitos são arquivados ou terminam em acordo.</p>` : ""}
    ${rodape(emp)}
  `;

  listaAtual = processos;

  const num = conteudo.querySelector(".placar-num");
  if (num) contar(num, n);

  mostrar();
  gaveta.scrollTop = 0;
  gaveta.focus({ preventScroll: true });
}

// Fim da ficha: como o site funciona e, quando houver e-mail, o convite para corrigir esta ficha.
function rodape(emp) {
  const link = linkCorrecao(emp);
  const correcao = link
    ? ` Encontrou algo errado nesta ficha? Escreva para <a href="${esc(link)}">${esc(EMAIL_CORRECOES)}</a>.`
    : "";
  return `<p class="ficha-rodape"><a href="sobre.html">Como o Data Venia liga a loja à empresa</a>.${correcao}</p>`;
}

// Linha de contexto sob o placar: o tipo mais comum e a publicação mais recente (o número já está no placar).
function contexto(processos) {
  const conta = {};
  for (const p of processos) conta[p.categoria] = (conta[p.categoria] || 0) + 1;
  const [cat, q] = Object.entries(conta).sort((a, b) => b[1] - a[1])[0] || [];
  const recente = processos.map((p) => p.movimentacoes[0]?.data).filter(Boolean).sort((a, b) => b - a)[0];
  const tipo = cat ? `Mais comum: ${TIPOS_PROCESSO[cat].nome.toLowerCase()} (${q} de ${processos.length}).` : "";
  return `${tipo}${recente ? ` Publicação mais recente em ${data.format(recente)}.` : ""}`.trim();
}

// Processos em que a empresa é quem processa: cobranças, execuções, ações contra fornecedores.
// Ficam recolhidos e numa cor neutra, porque não pesam contra ela. Lista longa é cortada.
const AUTORA_VISIVEIS = 30;
function secaoAutora(lista) {
  if (!lista.length) return "";
  const cobrancas = lista.filter((p) => /execu|cumprimento|cobran|monit/i.test(`${p.classe} ${p.assunto}`)).length;
  const resumo = cobrancas >= lista.length / 2 ? ", a maioria cobranças" : "";
  return `
    <details class="como-autora">
      <summary><strong>${lista.length}</strong> processo${lista.length > 1 ? "s" : ""} movido${lista.length > 1 ? "s" : ""} pela empresa${resumo}</summary>
      <ul class="lista-proc">${lista.slice(0, AUTORA_VISIVEIS).map((p, i) => cartao(p, i)).join("")}</ul>
      ${lista.length > AUTORA_VISIVEIS ? `<p class="aviso-partes">E mais ${lista.length - AUTORA_VISIVEIS}.</p>` : ""}
    </details>`;
}

function cartao(p, i) {
  const t = TIPOS_PROCESSO[p.categoria];
  const movs = p.movimentacoes.slice(0, MOVIMENTOS_VISIVEIS);
  return `
  <li class="proc" style="--cor:var(--${p.categoria});--i:${i}">
    <button class="proc-botao" aria-expanded="false">
      <div class="proc-topo">
        <span class="proc-tipo">${t.nome}</span>
        <span class="status ${p.ativo ? "andamento" : "encerrado"}">${esc(p.status)}</span>
      </div>
      <div class="proc-assunto">${esc(p.assunto)}</div>
      ${movs[0] ? `<div class="proc-meta">Última publicação em ${data.format(movs[0].data)}, ${esc(p.tribunal)}</div>` : ""}
    </button>
    <div class="proc-detalhe"><div><div class="proc-corpo">
      ${p.resumo ? `<p class="proc-resumo">${esc(p.resumo)}</p>` : ""}
      <dl class="proc-fatos">
        ${p.distribuicao && !isNaN(p.distribuicao) ? `<div><dt>Início</dt><dd>${data.format(p.distribuicao)}</dd></div>` : ""}
        ${p.valor != null ? `<div><dt>Valor da causa</dt><dd>${dinheiro.format(p.valor)}</dd></div>` : ""}
        ${p.outraParte ? `<div><dt>${p.polo === "autora" ? "Contra" : p.polo === "ré" ? "Movido por" : "Outra parte"}</dt><dd>${esc(p.outraParte)}</dd></div>` : ""}
      </dl>
      <ol class="linha-tempo" aria-label="Últimas movimentações">
        ${movs.map((m) => `<li><time>${data.format(m.data)}</time>${esc(m.texto)}</li>`).join("")}
      </ol>
      <div class="proc-num">${esc(p.numero)}, ${esc(p.tribunal)}</div>
      ${conferir(p)}
    </div></div></div>
  </li>`;
}

// Para quem quiser conferir que o processo existe: fontes oficiais primeiro, Google por último.
// Google recebe o número entre aspas, para achar exatamente aquele processo.
function conferir(p) {
  const num = encodeURIComponent(p.numero);
  const links = [
    p.link && [p.link, "Documento no tribunal"],
    [`https://comunica.pje.jus.br/consulta?numeroProcesso=${num}`, "Diário de Justiça"],
    [`https://www.google.com/search?q=${encodeURIComponent(`"${p.numero}"`)}`, "Google"],
  ].filter(Boolean);
  return `
      <div class="proc-conferir" aria-label="Conferir o processo">
        <button class="copiar" data-numero="${esc(p.numero)}">Copiar número</button>
        ${links.map(([href, rotulo]) => `<a href="${esc(href)}" target="_blank" rel="noopener">${rotulo}</a>`).join("")}
      </div>`;
}

function contar(el, alvo) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { el.textContent = alvo; return; }
  const t0 = performance.now();
  const passo = (t) => {
    const k = Math.min(1, (t - t0) / 700);
    el.textContent = Math.round(alvo * (1 - Math.pow(1 - k, 3)));
    if (k < 1) requestAnimationFrame(passo);
  };
  requestAnimationFrame(passo);
}
