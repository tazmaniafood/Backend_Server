// =========================================================
//  Notificaciones al celular (Web Push), aunque el panel esté cerrado.
//  Necesita VAPID_PUBLICA y VAPID_PRIVADA en .env (las crea scripts/activar_avisos.sh);
//  sin ellas todo lo demás sigue igual y simplemente no se avisa.
//  Un aviso que falla nunca daña un pedido: se manda después de responderle al cliente.
// =========================================================
let webpush = null; try { webpush = require('web-push'); } catch { console.error('[avisos] Falta npm install: sin notificaciones'); }
const db = require('./db/pool');

const { VAPID_PUBLICA: PUBLICA, VAPID_PRIVADA: PRIVADA } = process.env;
const activo = Boolean(webpush && PUBLICA && PRIVADA);
if (activo) webpush.setVapidDetails(process.env.AVISOS_CONTACTO || 'https://palfilo.com', PUBLICA, PRIVADA);

// Solo servicios de notificaciones de verdad: el servidor no le escribe a cualquier dirección
const SERVICIOS = /^(fcm\.googleapis\.com|android\.googleapis\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;
function valido(s) {
  if (typeof s?.endpoint !== 'string' || s.endpoint.length > 1000 || !/^[\w-]{40,200}=*$/.test(s?.keys?.p256dh) || !/^[\w-]{10,100}=*$/.test(s?.keys?.auth)) return false;
  try { const u = new URL(s.endpoint); return u.protocol === 'https:' && !u.port && SERVICIOS.test(u.hostname); } catch { return false; }
}

const quitar = (destino) => db.query('DELETE FROM avisos WHERE destino = $1', [destino]);
async function mandar(filas, aviso) {
  const cuerpo = JSON.stringify(aviso);
  const r = await Promise.all(filas.map((f) => webpush.sendNotification({ endpoint: f.destino, keys: { p256dh: f.p256dh, auth: f.auth } }, cuerpo, { TTL: 1800, urgency: 'high', timeout: 10000 })
    .then(() => true)
    .catch(async (e) => {
      if (e.statusCode === 404 || e.statusCode === 410) await quitar(f.destino); // el aparato ya no está
      else console.error('[avisos]', e.statusCode || '', e.message);
      return false;
    })));
  return r.filter(Boolean).length;
}
/** A todos los aparatos. No se espera ni lanza errores. */
function avisar(aviso) {
  if (!activo) return;
  db.query('SELECT destino, p256dh, auth FROM avisos').then(({ rows }) => mandar(rows, aviso)).catch((e) => console.error('[avisos]', e.message));
}

module.exports = { activo, PUBLICA, valido, quitar, mandar, avisar };
