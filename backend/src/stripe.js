// =========================================================
//  Pago con tarjeta en la página de Stripe (Checkout).
//  Aquí no pasan ni se guardan tarjetas: se crea la sesión con el total que calculó
//  el servidor, la persona paga en Stripe y el servidor le pregunta a Stripe si pagó.
//  Lo que diga el navegador ("ya pagué") no cuenta.
// =========================================================
const db = require('./db/pool');

const CLAVE = process.env.STRIPE_SECRETA || '', API = process.env.STRIPE_API || 'https://api.stripe.com';
const modo = /^(sk|rk)_live_/.test(CLAVE) ? 'real' : /^(sk|rk)_test_/.test(CLAVE) ? 'prueba' : '';
const MINUTOS = 60; // lo que dura abierto el link de pago (Stripe acepta de 30 min a 24 h)

async function pedir(ruta, datos) {
  const r = await fetch(API + ruta, {
    method: datos ? 'POST' : 'GET', signal: AbortSignal.timeout(12000),
    headers: { Authorization: `Bearer ${CLAVE}`, ...(datos ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
    body: datos && new URLSearchParams(datos).toString(),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`Stripe ${r.status}: ${j.error?.code || j.error?.type || ''} ${j.error?.param || ''}`), { status: 502 });
  return j;
}

const SITIOS = { asst: 'https://asst.palfilo.com/', tienda: 'https://palfilo.com/' };

/** Crea la página de pago del pedido y deja guardado cuál es. Devuelve la dirección. */
async function crear(p, sitio) {
  const base = SITIOS[sitio] || SITIOS.tienda, sep = modo === 'prueba' ? '&prueba=1' : '', lang = p.idioma === 'en' ? '&lang=en' : '';
  const d = {
    mode: 'payment', client_reference_id: p.clave, locale: p.idioma === 'en' ? 'en' : 'es',
    'metadata[pedido]': String(p.numero_pedido), 'payment_intent_data[description]': `Pa'l Filo, pedido #${p.numero_pedido}`,
    success_url: `${base}?pago=${p.clave}${sep}${lang}`, cancel_url: `${base}?pago=${p.clave}&volvio=1${sep}${lang}`,
    expires_at: String(Math.floor(Date.now() / 1000) + MINUTOS * 60),
  };
  p.items.forEach((i, k) => {
    const o = `line_items[${k}]`;
    d[`${o}[quantity]`] = String(i.q); d[`${o}[price_data][currency]`] = 'usd'; d[`${o}[price_data][unit_amount]`] = String(Math.round(i.p * 100));
    d[`${o}[price_data][product_data][name]`] = i.n; if (i.d) d[`${o}[price_data][product_data][description]`] = i.d.slice(0, 480);
  });
  const s = await pedir('/v1/checkout/sessions', d);
  await db.query('UPDATE pedidos SET stripe_sesion = $2, stripe_en = now() WHERE numero_pedido = $1', [p.numero_pedido, s.id]);
  return s.url;
}

/**
 * Le pregunta a Stripe cómo va. { pagado, url } (url: si todavía se puede pagar).
 * alPagar(pedido) se llama una sola vez, cuando pasa a pagado.
 */
async function revisar(p, alPagar) {
  if (!p.espera_pago) return { pagado: p.pago_confirmado };
  if (!p.stripe_sesion) return { pagado: false };
  const s = await pedir(`/v1/checkout/sessions/${encodeURIComponent(p.stripe_sesion)}`);
  const completo = s.payment_status === 'paid' && s.client_reference_id === p.clave && s.amount_total === Math.round(Number(p.monto_total) * 100) && s.currency === 'usd';
  if (!completo) {
    if (s.payment_status === 'paid') console.error('[stripe] Pago que no cuadra con el pedido', p.numero_pedido);
    return { pagado: false, url: s.status === 'open' ? s.url : '' };
  }
  const { rowCount } = await db.query('UPDATE pedidos SET pago_confirmado = true, espera_pago = false WHERE numero_pedido = $1 AND espera_pago', [p.numero_pedido]);
  if (rowCount) alPagar?.(p);
  return { pagado: true };
}

/** Por si la persona paga y cierra sin volver a la página: se revisan solos los pagos abiertos. */
function vigilar(alPagar) {
  if (!modo) return;
  let yendo = false;
  setInterval(async () => {
    if (yendo) return; yendo = true;
    try {
      const { rows } = await db.query(`SELECT * FROM pedidos WHERE espera_pago AND stripe_sesion IS NOT NULL AND stripe_en > now() - interval '${MINUTOS + 15} minutes' ORDER BY stripe_en LIMIT 40`);
      for (const p of rows) await revisar(p, alPagar).catch((e) => console.error('[stripe]', e.message));
    } catch (e) { console.error('[stripe]', e.message); }
    yendo = false;
  }, Number(process.env.STRIPE_CADA_MS) || 20000).unref();
}

module.exports = { modo, crear, revisar, vigilar };
