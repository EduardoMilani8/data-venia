// Leitor mínimo de arquivos .osm.pbf (o formato dos extratos do OpenStreetMap, como os da Geofabrik),
// sem dependências: o projeto não instala nada.
//
// lerPbf(arquivo, { nos, caminhos, relacoes }) percorre o arquivo e chama, para cada elemento:
//   nos(id, lat, lng, tags)          tags é null quando o nó não tem nenhuma (a imensa maioria)
//   caminhos(id, refs, tags)         refs: ids dos nós, em ordem
//   relacoes(id, membros, tags)      membros: [{ tipo: "node"|"way"|"relation", id, papel }]
// Só decodifica o tipo de elemento para o qual há função: ler só relações é bem mais rápido.
//
// Formato (wiki.openstreetmap.org/wiki/PBF_Format): uma sequência de [tamanho de 4 bytes][BlobHeader][Blob];
// o Blob vem comprimido com zlib e contém um PrimitiveBlock em protobuf, com uma tabela de textos e grupos
// de nós (quase sempre "densos"), caminhos ou relações.

import { openSync, readSync, closeSync, fstatSync } from "node:fs";
import { inflateSync } from "node:zlib";

// ---------- protobuf: só o necessário ----------
// Varints de até 64 bits em Number (ids do OSM passam de 2^32, mas ficam bem abaixo de 2^53).
let p = 0;   // posição de leitura atual (global ao módulo: evita criar objetos a cada número lido)
function varint(b) {
  let v = 0, mult = 1, byte;
  do { byte = b[p++]; v += (byte & 0x7f) * mult; mult *= 128; } while (byte & 0x80);
  return v;
}
const zigzag = (v) => (v % 2 ? -(v + 1) / 2 : v / 2);
// Percorre os campos de uma mensagem entre p e fim, chamando campo(numero, tipo) com p no valor.
function campos(b, fim, campo) {
  while (p < fim) {
    const chave = varint(b), num = Math.floor(chave / 8), tipo = chave & 7;
    const antes = p;
    campo(num, tipo);
    if (p === antes) pular(b, tipo);   // o campo não interessou: pula o valor
  }
}
function pular(b, tipo) {
  if (tipo === 0) varint(b);
  else if (tipo === 1) p += 8;
  else if (tipo === 2) { const n = varint(b); p += n; }
  else if (tipo === 5) p += 4;
  else throw new Error(`tipo de campo protobuf desconhecido: ${tipo}`);
}
// Lista "packed" de varints entre p e p+n.
function empacotados(b, transforma = (v) => v) {
  const n = varint(b), fim = p + n, saida = [];
  while (p < fim) saida.push(transforma(varint(b)));
  return saida;
}
function texto(b) { const n = varint(b); const s = b.toString("utf8", p, p + n); p += n; return s; }

// ---------- arquivo ----------
export function lerPbf(arquivo, { nos, caminhos, relacoes } = {}) {
  const fd = openSync(arquivo, "r");
  const total = fstatSync(fd).size;
  let pos = 0;
  const ler = (n) => { const buf = Buffer.allocUnsafe(n); readSync(fd, buf, 0, n, pos); pos += n; return buf; };
  try {
    while (pos < total) {
      const tamCab = ler(4).readUInt32BE(0);
      const cab = ler(tamCab);
      let tipo = "", tamDados = 0;
      p = 0; campos(cab, cab.length, (n, t) => { if (n === 1) tipo = texto(cab); else if (n === 3) tamDados = varint(cab); });
      const blob = ler(tamDados);
      if (tipo !== "OSMData") continue;
      let bruto = null, comprimido = null;
      p = 0; campos(blob, blob.length, (n) => {
        if (n === 1) { const k = varint(blob); bruto = blob.subarray(p, p + k); p += k; }
        else if (n === 3) { const k = varint(blob); comprimido = blob.subarray(p, p + k); p += k; }
      });
      bloco(bruto || inflateSync(comprimido), { nos, caminhos, relacoes });
    }
  } finally { closeSync(fd); }
}

// ---------- PrimitiveBlock ----------
function bloco(b, quer) {
  // Primeiro a tabela de textos e as escalas de coordenada; os grupos ficam para depois.
  const textos = [], grupos = [];
  let granularidade = 100, latOff = 0, lngOff = 0;
  p = 0; campos(b, b.length, (n) => {
    if (n === 1) { const k = varint(b), fim = p + k; campos(b, fim, (m) => { if (m === 1) textos.push(texto(b)); }); }
    else if (n === 2) { const k = varint(b); grupos.push([p, p + k]); p += k; }
    else if (n === 17) granularidade = varint(b);
    else if (n === 19) latOff = varint(b);
    else if (n === 20) lngOff = varint(b);
  });
  const coord = (v, off) => 1e-9 * (off + granularidade * v);
  const tagsDe = (chaves, valores) => {
    if (!chaves.length) return null;
    const t = {};
    for (let i = 0; i < chaves.length; i++) t[textos[chaves[i]]] = textos[valores[i]];
    return t;
  };
  for (const [ini, fim] of grupos) {
    p = ini;
    campos(b, fim, (n) => {
      if (n === 2 && quer.nos) densos(b, quer.nos, coord, latOff, lngOff, textos);
      else if (n === 1 && quer.nos) {
        const k = varint(b), f = p + k; let id = 0, lat = 0, lng = 0, ch = [], va = [];
        campos(b, f, (m) => {
          if (m === 1) id = zigzag(varint(b)); else if (m === 2) ch = empacotados(b); else if (m === 3) va = empacotados(b);
          else if (m === 8) lat = zigzag(varint(b)); else if (m === 9) lng = zigzag(varint(b));
        });
        quer.nos(id, coord(lat, latOff), coord(lng, lngOff), tagsDe(ch, va));
      } else if (n === 3 && quer.caminhos) {
        const k = varint(b), f = p + k; let id = 0, ch = [], va = [], refs = [];
        campos(b, f, (m) => {
          if (m === 1) id = varint(b); else if (m === 2) ch = empacotados(b); else if (m === 3) va = empacotados(b);
          else if (m === 8) { let acc = 0; refs = empacotados(b, (v) => (acc += zigzag(v))); }
        });
        quer.caminhos(id, refs, tagsDe(ch, va));
      } else if (n === 4 && quer.relacoes) {
        const k = varint(b), f = p + k; let id = 0, ch = [], va = [], papeis = [], ids = [], tipos = [];
        campos(b, f, (m) => {
          if (m === 1) id = varint(b); else if (m === 2) ch = empacotados(b); else if (m === 3) va = empacotados(b);
          else if (m === 8) papeis = empacotados(b);
          else if (m === 9) { let acc = 0; ids = empacotados(b, (v) => (acc += zigzag(v))); }
          else if (m === 10) tipos = empacotados(b);
        });
        const TIPO = ["node", "way", "relation"];
        quer.relacoes(id, ids.map((mid, i) => ({ tipo: TIPO[tipos[i]], id: mid, papel: textos[papeis[i]] })), tagsDe(ch, va));
      }
    });
  }
}

// Nós densos: ids, latitudes e longitudes em delta; tags numa lista única [chave, valor, ..., 0] por nó.
function densos(b, aoNo, coord, latOff, lngOff, textos) {
  const k = varint(b), fim = p + k;
  let ids = [], lats = [], lngs = [], kv = [];
  campos(b, fim, (m) => {
    if (m === 1) { let acc = 0; ids = empacotados(b, (v) => (acc += zigzag(v))); }
    else if (m === 8) { let acc = 0; lats = empacotados(b, (v) => (acc += zigzag(v))); }
    else if (m === 9) { let acc = 0; lngs = empacotados(b, (v) => (acc += zigzag(v))); }
    else if (m === 10) kv = empacotados(b);
  });
  let j = 0;
  for (let i = 0; i < ids.length; i++) {
    let tags = null;
    if (kv.length) {
      while (kv[j] !== 0) { (tags ||= {})[textos[kv[j]]] = textos[kv[j + 1]]; j += 2; }
      j++;
    }
    aoNo(ids[i], coord(lats[i], latOff), coord(lngs[i], lngOff), tags);
  }
}
