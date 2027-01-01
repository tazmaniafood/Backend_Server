// =========================================================
//  Mi Llave con IA. Si algo falla se responde 503 y la página contesta con sus
//  respuestas fijas: nadie se queda sin atención.
//  La charla queda guardada para que se acuerde; se borra a los 90 días sin uso.
// =========================================================
const express = require('express');
const db = require('../db/pool');
const limite = require('../limite');
const ia = require('../ia');
const { UUID, txt } = require('../textos');
const stripe = require('../stripe');

const r = express.Router();

r.get('/opciones', (req, res) => res.set('Cache-Control', 'no-store').json({ ia: ia.activa, pagos: stripe.modo }));

r.post('/chat', limite(40, 10), async (req, res) => {
  const b = req.body || {}, texto = txt(b.texto, 600), idioma = b.idioma === 'en' ? 'en' : 'es';
  if (!UUID.test(b.conversacion) || !texto) return res.status(400).json({ error: 'No se entiende el mensaje' });
  const carro = (Array.isArray(b.carro) ? b.carro : []).slice(0, 40).map((i) => ({ q: Math.min(50, Math.max(1, Math.trunc(Number(i?.q)) || 1)), n: txt(i?.n, 120), d: txt(i?.d, 600), p: Math.min(300, Math.max(0, Number(i?.p) || 0)) }));
  if (!ia.activa) return res.status(503).json({ error: 'La IA no está activada' });
  try {
    if (!(await ia.hayCupo())) { console.error('[ia] Se llegó al tope del día'); return res.status(503).json({ error: 'Sin cupo por hoy' }); }
    const { notas, tokens, ...sale } = await ia.responder({ conversacion: b.conversacion, texto, idioma, carro, previo: txt(b.previo, 260) });
    await db.transaccion(async (c) => {
      await c.query('INSERT INTO conversaciones (id, idioma) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET usado_en = now(), idioma = EXCLUDED.idioma', [b.conversacion, idioma]);
      await c.query(`INSERT INTO chat_mensajes (conversacion, quien, texto) VALUES ($1, 'cliente', $2)`, [b.conversacion, texto]);
      await c.query(`INSERT INTO chat_mensajes (conversacion, quien, texto, notas, tokens) VALUES ($1, 'ia', $2, $3, $4)`, [b.conversacion, sale.texto || '(mostró tarjetas)', notas, tokens]);
    });
    res.json(sale);
  } catch (e) { console.error('[ia]', e.message); res.status(503).json({ error: 'La IA no contestó' }); }
});

// Nota de voz: devuelve lo que dijo y la página sigue como si lo hubiera escrito. El audio no se guarda en
// ninguna parte; en la memoria del chat queda el texto. WAV mono de 16 kHz, hasta un minuto (1,9 MB)
r.post('/chat/audio', limite(20, 10), express.raw({ type: 'audio/wav', limit: '2100kb' }), async (req, res) => {
  const w = req.body;
  if (!Buffer.isBuffer(w) || w.length < 8000 || w.toString('latin1', 0, 4) !== 'RIFF' || w.toString('latin1', 8, 12) !== 'WAVE') return res.status(400).json({ error: 'No se entiende el audio' });
  if (!ia.activa) return res.status(503).json({ error: 'La IA no está activada' });
  try {
    if (!(await ia.hayCupo())) return res.status(503).json({ error: 'Sin cupo por hoy' });
    res.json({ texto: await ia.oir(w) });
  } catch (e) { console.error('[ia] audio:', e.message); res.status(503).json({ error: 'No se pudo oír' }); }
});

// "Nueva conversación": se borra lo hablado
r.post('/chat/borrar', limite(20, 10), async (req, res) => {
  if (UUID.test(req.body?.conversacion)) await db.query('DELETE FROM conversaciones WHERE id = $1', [req.body.conversacion]);
  res.json({ ok: true });
});

setInterval(() => db.query(`DELETE FROM conversaciones WHERE usado_en < now() - interval '90 days'`).catch((e) => console.error('[chat]', e.message)), 6 * 3600000).unref();

module.exports = r;
