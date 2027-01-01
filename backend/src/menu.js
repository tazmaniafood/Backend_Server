// =========================================================
//  El menú y los precios, leídos de las páginas publicadas de la tienda.
//  Así hay un solo sitio donde se cambian (el HTML): la tienda, el chat y lo que
//  se cobra dicen siempre lo mismo. Se vuelve a leer solo cuando un archivo cambia.
//  TIENDA_DIR: carpeta de la tienda en este servidor.
// =========================================================
const fs = require('node:fs/promises');
const path = require('node:path');

const DIR = process.env.TIENDA_DIR || '/var/www/consumidor';
const ARCHIVOS = ['Pages/pizza.html', 'Pages/salchipapas.html', 'Pages/mazorcada.html', 'Pages/bebidas.html', 'index.html', 'JS/idioma.js'];

const limpio = (s) => s.replace(/&#x27;|&#39;|’|´/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const norm = (s) => limpio(String(s)).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); // la tienda usa la misma cuenta (JS/asistente.js)
const at = (tag) => Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], limpio(m[2])]));
const centavos = (n) => Math.round(n * 100) / 100;

/** Etiquetas de apertura que tienen ese atributo, con lo que sigue hasta la próxima igual. */
function trozos(html, patron) {
  const M = [...html.matchAll(patron)];
  return M.map((m, i) => ({ a: at(m[0]), dentro: html.slice(m.index + m[0].length, M[i + 1]?.index ?? html.length) }));
}
const opciones = (html, g) => trozos(html, /<button class="op[ "][^>]*>/g).filter((t) => t.a['data-g'] === g).map(({ a, dentro }) => {
  const cuerpo = dentro.split('</button>')[0];
  return { n: limpio((cuerpo.match(/<b[^>]*>(.*?)<\/b>/) || [])[1] || ''), i: Number(a['data-i']), p: Number(a['data-p']) || 0, a, ing: [...cuerpo.matchAll(/<i data-e="[^"]*">(.*?)<\/i>/g)].map((m) => limpio(m[1])) };
});

function leer([pz, sa, mz, be, ini, idi]) {
  // Español → inglés, para entender lo que pide quien ve la página en inglés
  const en = new Map([...idi.matchAll(/'((?:[^'\\\n]|\\.)+)': '((?:[^'\\\n]|\\.)+)'/g)].map((m) => [norm(m[1].replace(/\\'/g, "'")), m[2].replace(/\\'/g, "'")]));
  const con = (o) => { const e = en.get(norm(o.n)); return { ...o, en: e || o.n, alias: new Set([norm(o.n), ...(e ? [norm(e)] : [])]) }; };

  const tams = opciones(pz, 'size').sort((x, y) => x.i - y.i).map(con);
  const pizzas = opciones(pz, 'base').map((o) => con({ tipo: 'pizza', libre: o.a['data-custom'] === '1', n: o.n, ing: o.ing, precios: o.a['data-pz'].split(',').map(Number) }))
    .map((o) => ({ ...o, nombre: o.libre ? o.n : `Pizza ${o.n}` }));
  const platos = [...opciones(sa, 'base').map((o) => ({ ...o, grupo: 'salchicosteña' })), ...opciones(mz, 'base').map((o) => ({ ...o, grupo: 'mazorcada' }))].map((o) => con({ tipo: 'plato', grupo: o.grupo, n: o.a['data-name'], ing: o.ing, precios: [o.p] })).map((o) => ({ ...o, nombre: o.n }));
  const bebidas = trozos(be, /<[a-z]+ class="bb\b[^>]*>/g).map(({ a, dentro }) => {
    const T = trozos(dentro, /<button[^>]*class="tam"[^>]*>/g).map((t) => t.a);
    return { tipo: 'bebida', n: a['data-n'], nombre: a['data-n'], ing: [], tams: T.map((t) => t['data-l']), precios: T.map((t) => Number(t['data-p'])) };
  });
  const combos = trozos(ini, /<button[^>]*data-combo="[^>]*>/g).map(({ a }) => ({ tipo: 'combo', n: a['data-combo'], nombre: a['data-combo'], ing: a['data-lineas'].split('|'), precios: [Number(a['data-precio'])] }));
  const extras = opciones(pz, 'ex').map(con), bordes = opciones(pz, 'edge').map(con);
  const salsas = [...new Map([...opciones(pz, 'sa'), ...opciones(sa, 'sa')].map((o) => [norm(o.n), con(o)])).values()];
  const todo = [...combos, ...platos, ...pizzas, ...bebidas].map((d) => ({ ...d, id: slug(d.nombre) }));
  if (!tams.length || !pizzas.length || !platos.length || !bebidas.length || !extras.length || todo.some((d) => !d.nombre || d.precios.some((p) => !(p > 0)))) throw new Error('El menú no se pudo leer completo');
  return { todo, tams, extras, salsas, bordes, porId: new Map(todo.map((d) => [d.id, d])) };
}

let guardado = null, firma = '', visto = 0;
async function menu() {
  if (guardado && Date.now() - visto < 5000) return guardado;
  const F = ARCHIVOS.map((f) => path.join(DIR, f));
  try {
    const s = (await Promise.all(F.map((f) => fs.stat(f)))).map((x) => `${x.mtimeMs}-${x.size}`).join();
    if (s !== firma) { guardado = leer(await Promise.all(F.map((f) => fs.readFile(f, 'utf8')))); firma = s; }
  } catch (e) { if (!guardado) throw e; console.error('[menu]', e.message); } // a mitad de una publicación se usa el anterior
  visto = Date.now();
  return guardado;
}

// ---------- Cuánto vale una línea del carrito ----------
const busca = (L, s) => L.find((o) => o.alias.has(norm(s)));

/** 'Jamón, Maíz x2' → precio y nombres en español. null si algo no está en el menú. */
function suma(L, texto) {
  let p = 0; const n = [];
  for (const z of texto.split(/,\s*/)) {
    const [, nombre, v] = z.trim().match(/^(.*?)(?: x(\d{1,2}))?$/), o = busca(L, nombre), c = Number(v) || 1;
    if (!o) return null;
    p += o.p * c; n.push(o.n + (c > 1 ? ` x${c}` : ''));
  }
  return { p, n: n.join(', ') };
}
const bordeDe = (M, s) => { const m = String(s).match(/^(?:borde de (.+)|(.+) crust)$/i); return m && busca(M.bordes, m[1] || m[2]); };

/**
 * { n: nombre, d: 'línea · línea' } como los arma la tienda → { n, d, p } con el precio del menú
 * y todo en español para la cocina. null si no se reconoce.
 */
function precio(M, { n, d }) {
  const L = String(d || '').split(' · ').filter(Boolean), nom = norm(n), sal = [];
  let p = 0;
  const comunes = (l) => { // extras, salsas y "Sin …"
    let m;
    if ((m = l.match(/^(?:Extra|Ingredientes|Toppings|Con|With): (.+)$/))) { const s = suma(M.extras, m[1]); if (!s) return false; p += s.p; sal.push(`${/^Ingr|^Topp/.test(l) ? 'Ingredientes' : 'Extra'}: ${s.n}`); return true; }
    if ((m = l.match(/^(?:Salsas|Sauces): (.+)$/))) { const s = suma(M.salsas, m[1]); if (!s) return false; p += s.p; sal.push(`Salsas: ${s.n}`); return true; }
    if (/^Sin (?!extras)/.test(l)) { sal.push(l); return true; }
    return /^(Sin extras|No extras|Bebida|Solo masa y queso|Just dough and cheese)$/.test(l);
  };
  const fin = (nombre) => ({ n: nombre, d: sal.join(' · '), p: centavos(p) });

  const fijo = M.todo.find((x) => (x.tipo === 'plato' || x.tipo === 'combo') && (norm(x.nombre) === nom));
  if (fijo) {
    p = fijo.precios[0];
    if (fijo.tipo === 'combo') { sal.push(...fijo.ing); return fin(fijo.nombre); }
    return L.every(comunes) ? fin(fijo.nombre) : null;
  }
  for (const b of M.todo) if (b.tipo === 'bebida') { const i = b.tams.findIndex((t) => norm(`${b.nombre} ${t}`) === nom); if (i >= 0) { p = b.precios[i]; return fin(`${b.nombre} ${b.tams[i]}`); } }

  // Pizzas: la primera línea es el tamaño
  const t = M.tams.findIndex((x) => L[0] && x.alias.has(norm(L[0]))); if (t < 0) return null;
  sal.push(M.tams[t].n);
  const P = M.todo.filter((x) => x.tipo === 'pizza');
  const una = P.find((x) => norm(x.nombre) === nom || (x.libre && x.alias.has(nom)));
  if (una) {
    p = una.precios[t];
    for (const l of L.slice(1)) {
      const b = bordeDe(M, l);
      if (b) { p += b.p; sal.push(`Borde de ${b.n.toLowerCase()}`); } else if (una.alias.has(norm(l))) { /* repite el sabor */ } else if (!comunes(l)) return null;
    }
    return fin(una.nombre);
  }
  const partes = { 'pizza mitad y mitad': 2, 'pizza en cuartos': 4 }[nom]; if (!partes) return null;
  const CUANTO = { '¼': 1, '½': partes / 2, '¾': 3, Toda: partes }; let hay = 0, base = 0;
  for (const l of L.slice(1)) {
    const m = l.match(/^(¼|½|¾|Toda) (.+)$/); if (!m) { if (comunes(l)) continue; return null; }
    const c = CUANTO[m[1]], resto = m[2].replace(/^A tu gusto: /, 'A tu gusto + ').split(/ \+ |, /), pz = P.find((x) => (resto[0] === 'A tu gusto' ? x.libre : x.alias.has(norm(resto[0])))); if (!pz) return null;
    hay += c; base = Math.max(base, pz.precios[t]); const con = [];
    for (const z of resto.slice(1)) {
      if (z === 'solo masa y queso') { con.push(z); continue; }
      const b = bordeDe(M, z), e = b ? null : suma(M.extras, z); if (!b && !e) return null;
      p += b ? (b.p / partes) * c : e.p * c; con.push(b ? `borde de ${b.n.toLowerCase()}` : e.n);
    }
    sal.push(`${m[1]} ${pz.libre ? 'A tu gusto' : pz.n}${con.length ? ` + ${con.join(', ')}` : ''}`);
  }
  if (hay !== partes) return null;
  p += base;
  return fin(partes === 2 ? 'Pizza mitad y mitad' : 'Pizza en cuartos');
}

module.exports = { menu, precio, leer, norm, slug };
