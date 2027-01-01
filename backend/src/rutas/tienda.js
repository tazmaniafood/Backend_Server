// =========================================================
//  Lo que manda la tienda (público): pedidos, cotizaciones y preguntas.
//  El total se calcula aquí, con lo que trae cada línea. Los precios llegan
//  de la página: en el panel se ve el valor de cada línea para poder revisarlo.
// =========================================================
const { Router } = require('express');
const db = require('../db/pool');
const limite = require('../limite');
const { avisar } = require('../avisos');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const txt = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max) : '');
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
  const items = [];
  for (const i of b.items) {
    const q = Number(i?.q), p = Number(i?.p), n = txt(i?.n, 120);
    if (!n || !Number.isInteger(q) || q < 1 || q > 50 || !(p >= 0.5 && p <= 300)) return mal(res, 'Hay un producto que no se entiende');
    items.push({ q, n, d: txt(i.d, 600), p: Math.round(p * 100) / 100 });
  }
  const total = items.reduce((t, i) => t + Math.round(i.p * 100) * i.q, 0) / 100;
  const orden = items.map((i) => `${i.q}x ${i.n}${i.d ? ` (${i.d})` : ''}`).join('\n');
  const { rows } = await db.query(
    `INSERT INTO pedidos (clave, orden, items, nombre, celular, monto_total, medio_pago, direccion, nota, idioma)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT (clave) DO NOTHING RETURNING numero_pedido`,
    [b.clave, orden, JSON.stringify(items), nombre, cel, total, b.pago, direccion, txt(b.nota, 400), b.idioma === 'en' ? 'en' : 'es']);
  // Si la clave ya existía es un reintento del mismo pedido: se responde con el mismo número
  const n = rows[0] || (await db.query('SELECT numero_pedido FROM pedidos WHERE clave = $1', [b.clave])).rows[0];
  res.status(rows[0] ? 201 : 200).json({ numero: Number(n.numero_pedido), total });
  // En la pantalla bloqueada va qué pidieron, no quién ni a dónde
  if (rows[0]) avisar({ titulo: `Pedido nuevo #${n.numero_pedido}`, texto: `${items.map((i) => `${i.q}x ${i.n}`).join(', ').slice(0, 140)}\n$${total.toFixed(2)}`, clave: `pedido-${n.numero_pedido}`, ir: 'cocina.html' });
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
