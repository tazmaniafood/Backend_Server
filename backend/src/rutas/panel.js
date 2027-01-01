// =========================================================
//  Lo que usa el panel (solo con sesión iniciada)
// =========================================================
const express = require('express');
const db = require('../db/pool');
const { exigir } = require('../sesion');
const avisos = require('../avisos');

const r = express.Router();
const NUM = /^\d{1,15}$/;
const ESTADOS = ['nuevo', 'cocina1', 'cocina2', 'listo', 'entregado', 'cancelado'];
const CAMPOS = `p.numero_pedido, p.items, p.orden, p.nombre, p.celular, p.monto_total, p.medio_pago, p.pago_confirmado,
  p.tipo, p.direccion, p.nota, p.idioma, p.estado, p.cocinero, p.creado_en, p.entregado_en, (e.numero_pedido IS NOT NULL) AS con_foto`;
const ver = (p) => ({
  id: Number(p.numero_pedido), creado: +p.creado_en, estado: p.estado, tipo: p.tipo, medio: p.medio_pago, pagado: p.pago_confirmado,
  cliente: p.nombre, tel: p.celular, dir: p.direccion, nota: p.nota, idioma: p.idioma, total: Number(p.monto_total), repartidor: '',
  items: p.items.length ? p.items : [{ q: 1, n: p.orden }],
  ...(p.cocinero ? { cocinero: p.cocinero } : {}), ...(p.entregado_en ? { entregado: +p.entregado_en } : {}), ...(p.con_foto ? { fotoEnviada: true } : {}),
});
const uno = async (n) => (await db.query(`SELECT ${CAMPOS} FROM pedidos p LEFT JOIN entregas e USING (numero_pedido) WHERE p.numero_pedido = $1`, [n])).rows[0];

// Lo que espera pago en línea no sale hasta que esté pago. Lo que está vivo, sin importar de cuándo es, y lo cerrado de los últimos 7 días
r.get('/pedidos', exigir, async (req, res) => {
  const { rows } = await db.query(`SELECT ${CAMPOS} FROM pedidos p LEFT JOIN entregas e USING (numero_pedido)
    WHERE NOT p.espera_pago AND (p.estado NOT IN ('entregado', 'cancelado') OR p.creado_en > now() - interval '7 days') ORDER BY p.numero_pedido DESC LIMIT 1000`);
  res.set('Cache-Control', 'no-store').json(rows.map(ver));
});

r.patch('/pedidos/:n', exigir, async (req, res) => {
  const { estado, pagado } = req.body || {}, n = req.params.n;
  if (!NUM.test(n)) return res.status(404).json({ error: 'No existe' });
  if (estado !== undefined && !ESTADOS.includes(estado)) return res.status(400).json({ error: 'Estado desconocido' });
  if (pagado !== undefined && typeof pagado !== 'boolean') return res.status(400).json({ error: 'Pago desconocido' });
  await db.query(`UPDATE pedidos SET
      estado = COALESCE($2, estado), pago_confirmado = COALESCE($3, pago_confirmado),
      cocinero = CASE $2 WHEN 'cocina1' THEN 1 WHEN 'cocina2' THEN 2 WHEN 'nuevo' THEN NULL ELSE cocinero END,
      entregado_en = CASE WHEN $2 = 'entregado' THEN COALESCE(entregado_en, now()) WHEN $2 IS NULL THEN entregado_en ELSE NULL END
    WHERE numero_pedido = $1`, [n, estado ?? null, pagado ?? null]);
  const p = await uno(n);
  if (!p) return res.status(404).json({ error: 'No existe' });
  res.json(ver(p));
});

// La foto de la entrega: guardarla marca el pedido como entregado y pagado
r.post('/pedidos/:n/entrega', exigir, express.raw({ type: 'image/jpeg', limit: '3mb' }), async (req, res) => {
  const n = req.params.n, f = req.body;
  if (!Buffer.isBuffer(f) || f[0] !== 0xff || f[1] !== 0xd8) return res.status(400).json({ error: 'La foto debe ser JPEG' });
  if (!NUM.test(n) || !(await uno(n))) return res.status(404).json({ error: 'No existe' });
  await db.transaccion(async (c) => {
    await c.query('INSERT INTO entregas (numero_pedido, foto) VALUES ($1, $2) ON CONFLICT (numero_pedido) DO UPDATE SET foto = EXCLUDED.foto, creado_en = now()', [n, f]);
    await c.query("UPDATE pedidos SET estado = 'entregado', pago_confirmado = true, entregado_en = COALESCE(entregado_en, now()) WHERE numero_pedido = $1", [n]);
  });
  res.json({ ok: true });
});
r.get('/pedidos/:n/entrega', exigir, async (req, res) => {
  const f = NUM.test(req.params.n) && (await db.query('SELECT foto FROM entregas WHERE numero_pedido = $1', [req.params.n])).rows[0];
  if (!f) return res.status(404).json({ error: 'Sin foto' });
  res.set('Cache-Control', 'private, max-age=86400').type('jpeg').send(f.foto);
});

r.get('/mensajes', exigir, async (req, res) => {
  const { rows } = await db.query('SELECT * FROM mensajes ORDER BY atendido, creado_en DESC LIMIT 300');
  res.set('Cache-Control', 'no-store').json(rows.map((m) => ({ id: Number(m.id_mensaje), tipo: m.tipo, nombre: m.nombre, tel: m.celular, datos: m.datos, atendido: m.atendido, creado: +m.creado_en })));
});
r.patch('/mensajes/:n', exigir, async (req, res) => {
  if (!NUM.test(req.params.n) || typeof req.body?.atendido !== 'boolean') return res.status(400).json({ error: 'No se entiende' });
  await db.query('UPDATE mensajes SET atendido = $2 WHERE id_mensaje = $1', [req.params.n, req.body.atendido]);
  res.json({ ok: true });
});

// Avisos en el celular: el panel pide la llave, anota este aparato y puede probarlo
r.get('/avisos', exigir, (req, res) => res.set('Cache-Control', 'no-store').json({ llave: avisos.activo ? avisos.PUBLICA : '' }));
r.post('/avisos', exigir, async (req, res) => {
  const s = req.body?.aparato;
  if (!avisos.activo) return res.status(503).json({ error: 'Los avisos no están activados en el servidor' });
  if (!avisos.valido(s)) return res.status(400).json({ error: 'No se entiende el aparato' });
  await db.query(`INSERT INTO avisos (destino, p256dh, auth, usuario) VALUES ($1, $2, $3, $4)
    ON CONFLICT (destino) DO UPDATE SET p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, usuario = EXCLUDED.usuario`, [s.endpoint, s.keys.p256dh, s.keys.auth, req.sesion.u]);
  if (req.body.probar !== true) return res.json({ ok: true });
  const n = await avisos.mandar([{ destino: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth }], { titulo: 'Avisos activados', texto: 'Así te llega un pedido nuevo, aunque la app esté cerrada.', clave: 'prueba', ir: 'cocina.html' });
  res.status(n ? 200 : 502).json(n ? { ok: true } : { error: 'No salió el aviso de prueba' });
});
r.post('/avisos/quitar', exigir, async (req, res) => {
  if (typeof req.body?.destino === 'string') await avisos.quitar(req.body.destino);
  res.json({ ok: true });
});

module.exports = r;
