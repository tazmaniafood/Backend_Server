// =========================================================
//  Sesión del panel: una cookie firmada que el navegador no puede leer
//  ni cambiar. Dura 12 horas. Si no hay SESION_SECRETO en .env se crea
//  uno al arrancar (y al reiniciar el servidor hay que volver a entrar).
// =========================================================
const crypto = require('node:crypto');
const db = require('./db/pool');

const SECRETO = process.env.SESION_SECRETO || crypto.randomBytes(32).toString('hex');
const HORAS = 12, NOMBRE = 'pf_sesion';
const firmar = (t) => crypto.createHmac('sha256', SECRETO).update(t).digest('base64url');

function leer(req) {
  const c = (req.headers.cookie || '').split(/;\s*/).find((x) => x.startsWith(NOMBRE + '='));
  if (!c) return null;
  const [datos, firma] = c.slice(NOMBRE.length + 1).split('.');
  if (!datos || !firma) return null;
  const bien = Buffer.from(firmar(datos)), llega = Buffer.from(firma);
  if (bien.length !== llega.length || !crypto.timingSafeEqual(bien, llega)) return null;
  try {
    const s = JSON.parse(Buffer.from(datos, 'base64url'));
    return s.hasta > Date.now() ? s : null;
  } catch { return null; }
}

async function entrar(req, res) {
  const { usuario, clave } = req.body || {};
  if (typeof usuario !== 'string' || typeof clave !== 'string' || !usuario || !clave || clave.length > 200) return res.status(400).json({ error: 'Escribe usuario y contraseña' });
  const { rows } = await db.query(
    "SELECT usuario, tipo_usuario FROM usuarios WHERE usuario = $1 AND contrasena_hash = crypt($2, contrasena_hash) AND tipo_usuario <> 'cliente'",
    [usuario.trim().toLowerCase(), clave]);
  if (!rows[0]) return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
  const datos = Buffer.from(JSON.stringify({ u: rows[0].usuario, t: rows[0].tipo_usuario, hasta: Date.now() + HORAS * 3600000 })).toString('base64url');
  res.cookie(NOMBRE, `${datos}.${firmar(datos)}`, { httpOnly: true, sameSite: 'strict', secure: req.secure, maxAge: HORAS * 3600000, path: '/api' });
  res.json({ usuario: rows[0].usuario });
}
const salir = (req, res) => { res.clearCookie(NOMBRE, { path: '/api' }); res.json({ ok: true }); };
const exigir = (req, res, next) => { req.sesion = leer(req); if (!req.sesion) return res.status(401).json({ error: 'Entra de nuevo' }); next(); };

module.exports = { entrar, salir, exigir };
