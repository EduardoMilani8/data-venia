// Busca ao vivo: o navegador consulta o DJEN empresa por empresa, sem servidor no meio.
// A API do CNJ aceita chamadas do navegador (CORS liberado), e o limite de 20 pedidos por minuto
// vale para quem está usando, não para o site inteiro.
//
// Dois jeitos de chegar aqui:
//   - a pessoa toca numa loja: busca com prioridade, a gaveta mostra o andamento;
//   - a varredura em segundo plano: vai consultando as lojas mais próximas com as sobras do limite,
//     e cada uma ganha cor no mapa quando a resposta chega.
// Uma empresa pequena custa 3 pedidos (um por tribunal); uma grande, até 15. O resultado já
// convertido fica guardado neste navegador por um dia, para não gastar o limite de novo.

import { API_DJEN, PAGINAS, consultarEmpresa } from "./djen.js";
import { converterProcesso, maisRecentes } from "./converter.js";

const VALIDADE_MS = 24 * 3600 * 1000;
const PAUSA_LIMITE_S = 15;           // espera quando o DJEN responde 429; o cabeçalho de reset não é exposto ao navegador
const TENTATIVAS_LIMITE = 6;        // 429: o limite passa sozinho
const TENTATIVAS_FALHA = 3;         // sem resposta ou erro do servidor: não adianta insistir muito
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
// Um pedido que não responde nunca seguraria a gaveta girando e a varredura parada para sempre.
// A busca fria do DJEN leva ~15 s; passou disso com folga, conta como falha de rede e tenta de novo.
const PRAZO_PEDIDO_MS = 25_000;
function sinalComPrazo(ms) {
  if (typeof AbortSignal.timeout === "function") return AbortSignal.timeout(ms);
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
}

// ---------- Orçamento de pedidos ----------
// Janela deslizante de 60 s. O clique pode usar quase tudo (19 de 20); a varredura só até 10, e
// congela no meio da empresa enquanto houver clique, para o clique não esperar atrás dela.
const JANELA_MS = 60_000;
const TETO = { clique: 19, fundo: 10 };
const momentos = [];
let cliquesEmAndamento = 0;
// O clique nunca espera uma busca da varredura: cada um tem a sua (profundidades diferentes),
// e a da varredura fica congelada enquanto houver clique.
async function aguardarVez(busca, aoAviso) {
  for (;;) {
    const agora = Date.now(), tipo = busca.tipo;
    if (tipo === "fundo" && cliquesEmAndamento > 0) { await espera(500); continue; }
    while (momentos.length && agora - momentos[0] > JANELA_MS) momentos.shift();
    if (momentos.length < TETO[tipo]) { momentos.push(agora); return; }
    const falta = Math.ceil((momentos[momentos.length - TETO[tipo]] + JANELA_MS - agora) / 1000);
    aoAviso?.(`Esperando a vez no limite do DJEN (20 consultas por minuto)… ${falta}s`);
    await espera(1000);
  }
}

// O navegador não deixa ler os cabeçalhos de limite (o CNJ não os expõe), então em 429 a gente
// pausa e tenta de novo, contando a pausa para a gaveta mostrar.
function criarPedir(busca) {
  return async function pedir(params) {
    const url = new URL(API_DJEN);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    for (let tentativa = 1; ; tentativa++) {
      // Consulta já encerrada (um tribunal falhou e o Promise.all desistiu): os outros param aqui.
      if (busca.encerrada) throw new Error("Consulta encerrada.");
      const aoAviso = (t) => busca.aoAviso?.(t);
      await aguardarVez(busca, aoAviso);
      // Sem resposta (rede caiu, prazo estourou, bloqueio sem CORS) ou erro do servidor: poucas tentativas
      // e com contagem na tela. O 429 (limite) tem mais paciência: é passageiro por definição.
      const pausa = async (seg, texto) => { for (let f = seg; f > 0; f--) { aoAviso?.(`${texto} Tentando de novo em ${f}s…`); await espera(1000); } };
      let r;
      try { r = await fetch(url, { headers: { Accept: "application/json" }, signal: sinalComPrazo(PRAZO_PEDIDO_MS) }); }
      catch {
        // Sem resposta nenhuma é problema geral (rede, bloqueio): a varredura de fundo tenta 2 vezes só.
        if (tentativa >= (busca.tipo === "fundo" ? 2 : TENTATIVAS_FALHA)) {
          throw Object.assign(new Error("O Diário de Justiça não respondeu. Pode estar fora do ar ou sem conexão aqui."), { semResposta: true });
        }
        await pausa(3 * tentativa, "O Diário de Justiça não respondeu.");
        continue;
      }
      if (r.status === 429 && tentativa < TENTATIVAS_LIMITE) {
        for (let falta = PAUSA_LIMITE_S; falta > 0; falta--) { aoAviso?.(`O DJEN pediu uma pausa. Continuando em ${falta}s…`); await espera(1000); }
        continue;
      }
      if (r.status >= 500 && tentativa < TENTATIVAS_FALHA) { await pausa(3 * tentativa, "O Diário de Justiça está instável."); continue; }
      if (r.ok) {
        // Página de erro em HTML com status 200 também acontece: conta como instabilidade.
        try { return await r.json(); } catch {
          if (tentativa >= TENTATIVAS_FALHA) throw new Error("O Diário de Justiça respondeu algo inesperado.");
          await pausa(3 * tentativa, "O Diário de Justiça respondeu algo inesperado.");
          continue;
        }
      }
      throw new Error(r.status >= 500 ? `O Diário de Justiça está instável (erro ${r.status}). Tente daqui a pouco.` : `O Diário de Justiça recusou a consulta (erro ${r.status}).`);
    }
  };
}

// ---------- Guardado neste navegador ----------
// v2: os resultados passaram a trazer o link do documento no tribunal.
// "parcial" = veio da varredura rápida (1 página por tribunal) e a empresa tinha mais.
// Uma consulta é de uma empresa NUMA comarca: a mesma rede em duas cidades tem listas diferentes.
// v4: a chave passou a levar a comarca (v3 era só o CNPJ básico; v2, listas cortadas sem aviso).
export const idBusca = (b) => `${b.basico}:${b.comarca || "todas"}`;
const chave = (id) => `data-venia:djen:v4:${id}`;
// Registros de versões antigas do cache nunca mais seriam lidos: apaga uma vez, ao abrir.
try {
  for (const k of Object.keys(localStorage)) if (/^data-venia:djen:v[123]:/.test(k)) localStorage.removeItem(k);
} catch { /* localStorage bloqueado */ }

// Só vale o que tem o formato certo e está no prazo. Vencido ou estragado é apagado (senão o
// localStorage só cresce e um registro torto quebraria a ficha ou a varredura por um dia inteiro).
function lerGuardado(id) {
  try {
    const g = JSON.parse(localStorage.getItem(chave(id)));
    const idade = Date.now() - g?.quando;
    const ok = g && Array.isArray(g.processos) && idade >= 0 && idade < VALIDADE_MS;
    if (!ok && g !== null) localStorage.removeItem(chave(id));
    return ok ? g : null;
  } catch {
    try { localStorage.removeItem(chave(id)); } catch { /* bloqueado */ }
    return null;
  }
}
function guardar(id, dados) {
  if (dados.parcial && lerGuardado(id)?.parcial === false) return;   // não troca completo por parcial
  try { localStorage.setItem(chave(id), JSON.stringify({ quando: Date.now(), ...dados })); } catch { /* sem espaço ou bloqueado: só não guarda */ }
}

// Ao abrir o mapa: o que já foi consultado aqui nas últimas 24 h volta na hora, sem pedido nenhum.
// Devolve [empresa, dados] para quem chama aplicar.
export const jaGuardadas = (empresas) =>
  empresas.filter((e) => e.consultado === false && e.busca).map((e) => [e, lerGuardado(idBusca(e.busca))]).filter(([, g]) => g);

// ---------- Busca de uma empresa ----------
// Duas profundidades: a varredura faz 1 pedido só, de todos os tribunais juntos (completo para a
// maioria das lojas; parcial nas grandes, mas basta para a cor no mapa); o clique lê cada tribunal
// até 5 páginas (a lista completa na gaveta). Cada uma tem sua busca em andamento; tocar de novo
// na mesma loja reaproveita a busca completa que já está correndo.
const emAndamento = new Map();
const PAGINAS_VARREDURA = 1;

// emp.busca = { basico, razao, comarca, tribunais } (gerado por scripts/cidade.mjs).
// Devolve { processos, totalProcessos, parcial } no formato do app, com datas ainda como texto.
export function buscarAoVivo(emp, { aoProgresso, aoAviso, tipo = "clique" } = {}) {
  const id = idBusca(emp.busca);
  const guardado = lerGuardado(id);
  if (guardado && (tipo === "fundo" || !guardado.parcial)) return Promise.resolve(guardado);
  const paginas = tipo === "fundo" ? PAGINAS_VARREDURA : PAGINAS;
  const busca = emAndamento.get(`${id}:${paginas}`) || iniciar(emp, tipo, paginas);
  if (tipo === "clique") {
    Object.assign(busca, { aoProgresso, aoAviso });
    cliquesEmAndamento++;
    const fim = () => cliquesEmAndamento--;
    busca.promessa.then(fim, fim);
  }
  return busca.promessa;
}

function iniciar(emp, tipo, paginas) {
  const { basico } = emp.busca;
  const cnpj = emp.cnpj.replace(/\D/g, "");
  const busca = { tipo, aoProgresso: null, aoAviso: null };
  const idCache = idBusca(emp.busca);
  const id = `${idCache}:${paginas}`;
  // Os tribunais correm juntos; o texto conta quantas páginas já chegaram. Empresa grande tem várias.
  busca.promessa = consultarEmpresa({ ...emp.busca, cnpj }, criarPedir(busca), ({ pedidos }) =>
    busca.aoProgresso?.(`Lendo o Diário de Justiça… ${pedidos} ${pedidos > 1 ? "páginas lidas" : "página lida"}`),
    { emParalelo: true, paginas, rapida: tipo === "fundo" })
    .then((r) => {
      const processos = r.processos.map((p, i) => converterProcesso(p, basico, i)).sort(maisRecentes);
      // parcial: da varredura rápida, o clique lê de novo. cobreDesde: lido no máximo e ainda cortado.
      const dados = { processos, totalProcessos: processos.length, parcial: r.cortado && paginas < PAGINAS,
        cobreDesde: r.cortado && paginas >= PAGINAS ? r.cobreDesde : null };
      guardar(idCache, dados);
      return dados;
    })
    .finally(() => {
      emAndamento.delete(id);
      // Depois do fim, nenhum aviso de andamento chega mais à tela (senão ele apagaria a mensagem de erro).
      Object.assign(busca, { encerrada: true, aoProgresso: null, aoAviso: null });
    });
  emAndamento.set(id, busca);
  return busca;
}

// ---------- Varredura em segundo plano ----------
// Consulta as lojas ainda cinzas, uma de cada vez, sempre a mais perto do ponto que a pessoa está
// olhando agora (pontoDe é chamado a cada loja: se ela arrasta o mapa, a varredura vai junto).
// Cede a vez enquanto houver um clique em andamento. Devolve uma função que para a varredura
// (usada quando o mapa muda de lugar).
export function iniciarVarredura(empresas, pontoDe, aoResultado, aoTerminar) {
  let parada = false;
  const ponto = typeof pontoDe === "function" ? pontoDe : () => pontoDe;
  const pendentes = new Set(empresas.filter((e) => e.consultado === false && e.busca));
  const proxima = () => {
    const c = ponto(), kx = Math.cos((c.lat * Math.PI) / 180);
    let melhor = null, menor = Infinity;
    for (const e of pendentes) {
      const d = Math.hypot((e.lng - c.lng) * kx, e.lat - c.lat);
      if (d < menor) { menor = d; melhor = e; }
    }
    pendentes.delete(melhor);
    return melhor;
  };
  let falhou = false;
  (async () => {
    let falhasSeguidas = 0;
    try {
      while (pendentes.size) {
        const e = proxima();
        while (cliquesEmAndamento > 0 && !parada) await espera(500);
        if (parada) return;
        if (e.consultado !== false) continue;   // um clique já resolveu esta
        try {
          aoResultado(e, await buscarAoVivo(e, { tipo: "fundo" }));
          falhasSeguidas = 0;
        } catch (err) {
          // Erro do servidor pode ser só daquela empresa (nome genérico demais dá 500): desiste com duas
          // seguidas. Sem resposta nenhuma é geral: desiste já. A abertura é liberada e o resumo avisa
          // (main.js tenta de novo depois).
          if (err?.semResposta || ++falhasSeguidas >= 2) { falhou = true; return; }
          await espera(5_000);
        }
      }
    } finally {
      if (!parada) aoTerminar?.({ falhou });
    }
  })();
  return () => { parada = true; };
}
