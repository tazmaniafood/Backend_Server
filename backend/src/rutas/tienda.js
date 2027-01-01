// =========================================================
//  Lo que manda la tienda (público): pedidos, cotizaciones y preguntas.
//  El precio lo pone el servidor, con el menú publicado (src/menu.js), y a la cocina
//  le llega en español aunque hayan pedido en inglés. Lo que no se reconozca no se
//  puede pagar con tarjeta; en efectivo entra con el precio que mandó la página.
// =========================================================
const { Router } = require('express');
const db = require('../db/pool');
const limite = require('../limite');
const { avisar } = require('../avisos');

const { UUID, txt } = require('../textos');
const { menu, precio } = require('../menu');
const stripe = require('../stripe');

const celular = (v) => { const s = txt(v, 20), n = s.replace(/\D/g, '').length; return n >= 8 && n <= 15 ? s : ''; };
const correo = (v) => { const s = txt(v, 120).toLowerCase(); return /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/.test(s) ? s : ''; };
const mal = (res, error) => res.status(400).json({ error });
const r = Router();

r.post('/pedidos', limite(12, 10), async (req, res) => {
  const b = req.body || {};
  const nombre = txt(b.nombre, 100), cel = celular(b.celular), direccion = txt(b.direccion, 300);
  if (!UUID.test(b.clave)) return mal(res, 'Falta la clave del pedido');
  if (!nombre) return mal(res, 'Falta el nombre');
  if (!cel) return mal(res, 'Falta el celular');
  if (!direccion) return mal(res, 'Falta la dirección');
  if (!['efectivo', 'stripe'].includes(b.pago)) return mal(res, 'Falta cómo se paga');
  if (!Array.isArray(b.items) || !b.items.length || b.items.length > 40) return mal(res, 'El pedido está vacío');
  // Con la clave de prueba de Stripe solo se paga en línea desde la página de prueba (?prueba=1)
  const enLinea = b.pago === 'stripe' && (stripe.modo === 'real' || (stripe.modo === 'prueba' && b.prueba === true));
  const M = await menu().catch((e) => { console.error('[menu]', e.message); return null; });
  const items = [];
  for (const i of b.items) {
    const q = Number(i?.q), p = Number(i?.p), n = txt(i?.n, 120), d = txt(i?.d, 600);
    if (!n || !Number.isInteger(q) || q < 1 || q > 50 || !(p >= 0.5 && p <= 300)) return mal(res, 'Hay un producto que no se entiende');
    const v = M && precio(M, { n, d });
    if (!v && enLinea) { console.error('[precio] No se reconoce:', n, '|', d); return res.status(409).json({ error: 'No se pudo confirmar el precio' }); }
    items.push({ q, ...(v || { n, d, p: Math.round(p * 100) / 100 }) });
  }
  const total = items.reduce((t, i) => t + Math.round(i.p * 100) * i.q, 0) / 100;
  const orden = items.map((i) => `${i.q}x ${i.n}${i.d ? ` (${i.d})` : ''}`).join('\n');
  const nota = [enLinea && stripe.modo === 'prueba' && 'PRUEBA, no preparar', txt(b.nota, 400)].filter(Boolean).join(' · ');
  const { rows } = await db.query(
    `INSERT INTO pedidos (clave, orden, items, nombre, celular, monto_total, medio_pago, direccion, nota, idioma, conversacion, espera_pago)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) ON CONFLICT (clave) DO NOTHING RETURNING *`,
    [b.clave, orden, JSON.stringify(items), nombre, cel, total, b.pago, direccion, nota, b.idioma === 'en' ? 'en' : 'es', UUID.test(b.conversacion) ? b.conversacion : null, enLinea]);
  // Si la clave ya existía es un reintento del mismo pedido: se responde con el mismo número
  const p = rows[0] || (await db.query('SELECT * FROM pedidos WHERE clave = $1', [b.clave])).rows[0];
  const sale = { numero: Number(p.numero_pedido), total: Number(p.monto_total) };
  if (p.espera_pago && stripe.modo) {
    try {
      const v = rows[0] ? { pagado: false } : await stripe.revisar(p, avisarPedido);
      if (v.pagado) sale.pagado = true; else sale.pagar = v.url || await stripe.crear(p, b.sitio);
    } catch (e) { console.error('[stripe]', e.message); return res.status(502).json({ error: 'No se pudo abrir el pago' }); }
  }
  res.status(rows[0] ? 201 : 200).json(sale);
  if (rows[0] && !p.espera_pago) avisarPedido(p); // el que se paga en línea avisa cuando ya está pagado
});

// En la pantalla bloqueada va qué pidieron, no quién ni a dónde
function avisarPedido(p) {
  const pr = p.nota.startsWith('PRUEBA') ? 'PRUEBA: ' : '';
  avisar({ titulo: `${pr}Pedido nuevo #${p.numero_pedido}`, texto: `${p.items.map((i) => `${i.q}x ${i.n}`).join(', ').slice(0, 140)}\n$${Number(p.monto_total).toFixed(2)}`, clave: `pedido-${p.numero_pedido}`, ir: 'cocina.html' });
}
stripe.vigilar(avisarPedido);

// Al volver de Stripe: ¿quedó pago? La clave es al azar y solo la tiene quien hizo el pedido
r.get('/pagos/:clave', limite(60, 10), async (req, res) => {
  const p = UUID.test(req.params.clave) && (await db.query(`SELECT * FROM pedidos WHERE clave = $1 AND medio_pago = 'stripe'`, [req.params.clave])).rows[0];
  if (!p) return res.status(404).json({ error: 'No existe' });
  const v = await stripe.revisar(p, avisarPedido).catch((e) => { console.error('[stripe]', e.message); return { pagado: false, duda: true }; });
  res.set('Cache-Control', 'no-store').json({ numero: Number(p.numero_pedido), total: Number(p.monto_total), ...v });
});

r.post('/mensajes', limite(8, 10), async (req, res) => {
  const b = req.body || {}, d = b.datos || {}, cel = celular(b.celular), mail = correo(b.correo), nombre = txt(b.nombre, 100);
  if (!UUID.test(b.clave)) return mal(res, 'Falta la clave del mensaje');
  if (!cel && !mail) return mal(res, 'Falta el celular o el correo');
  let datos;
  if (b.tipo === 'catering') {
    datos = { evento: txt(d.evento, 60), personas: Math.min(90, Math.max(1, Number.parseInt(d.personas, 10) || 0)), fecha: txt(d.fecha, 10), ciudad: txt(d.ciudad, 80), nota: txt(d.nota, 600) };
    if (!nombre || !datos.evento || !datos.fecha || !datos.ciudad) return mal(res, 'Faltan datos del evento');
  } else if (b.tipo === 'pregunta') {
    datos = { pregunta: txt(d.pregunta, 500), resumen: txt(d.resumen, 1500) }; // resumen: lo que se habló con el chat antes de preguntar
    if (!datos.pregunta) return mal(res, 'Falta la pregunta');
  } else return mal(res, 'No se entiende el mensaje');
  datos.idioma = b.idioma === 'en' ? 'en' : 'es';
  if (mail) datos.correo = mail;
  const { rowCount } = await db.query('INSERT INTO mensajes (clave, tipo, nombre, celular, datos) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (clave) DO NOTHING', [b.clave, b.tipo, nombre, cel, JSON.stringify(datos)]);
  res.status(201).json({ ok: true });
  if (rowCount) avisar({ titulo: b.tipo === 'catering' ? 'Piden una cotización' : 'El chat te pasó una pregunta', texto: b.tipo === 'catering' ? `${datos.evento}, ${datos.personas} personas` : datos.pregunta.slice(0, 140), clave: `mensaje-${b.clave}`, ir: 'respuestas.html' });
});

module.exports = r;
