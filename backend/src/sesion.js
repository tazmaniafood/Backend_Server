// =========================================================
//  Sesión del panel. La cookie lleva un código al azar de 256 bits que la página no
//  puede leer (HttpOnly) y que solo viaja por HTTPS y a este mismo sitio. En la tabla
//  sesiones queda su huella, quién es y hasta cuándo: a las 12 de la noche de San José
//  vencen todas. Salir la borra; cambiar la contraseña cierra las de esa persona.
// =========================================================
const crypto = require('node:crypto');
const db = require('./db/pool');

const NOMBRE = 'pf_sesion';
const huella = (c) => crypto.createHash('sha256').update(c).digest();
const codigo = (req) => { const c = (req.headers.cookie || '').split(/;\s*/).find((x) => x.startsWith(`${NOMBRE}=`))?.slice(NOMBRE.length + 1); return /^[\w-]{43}$/.test(c || '') ? c : null; };
const limpiar = () => db.query('DELETE FROM sesiones WHERE vence_en <= now()');

async function entrar(req, res) {
  const { usuario, clave } = req.body || {};
  if (typeof usuario !== 'string' || typeof clave !== 'string' || !usuario || !clave || clave.length > 200) return res.status(400).json({ error: 'Escribe usuario y contraseña' });
  const { rows } = await db.query(
    "SELECT id_usuario, usuario FROM usuarios WHERE usuario = $1 AND contrasena_hash = crypt($2, contrasena_hash) AND tipo_usuario <> 'cliente'",
    [usuario.trim().toLowerCase(), clave]);
  if (!rows[0]) return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
  const viejo = codigo(req); if (viejo) await db.query('DELETE FROM sesiones WHERE huella = $1', [huella(viejo)]);
  const nuevo = crypto.randomBytes(32).toString('base64url');
  const s = (await db.query('INSERT INTO sesiones (huella, id_usuario, aparato) VALUES ($1, $2, $3) RETURNING vence_en', [huella(nuevo), rows[0].id_usuario, String(req.headers['user-agent'] || '').slice(0, 200)])).rows[0];
  res.cookie(NOMBRE, nuevo, { httpOnly: true, sameSite: 'strict', secure: req.secure, expires: s.vence_en, path: '/api' });
  res.json({ usuario: rows[0].usuario, vence: +s.vence_en });
}

async function salir(req, res) {
  const c = codigo(req); if (c) await db.query('DELETE FROM sesiones WHERE huella = $1', [huella(c)]);
  res.clearCookie(NOMBRE, { path: '/api' }); res.json({ ok: true });
}

async function exigir(req, res, next) {
  const c = codigo(req), h = c && huella(c);
  const s = h && (await db.query(`SELECT u.usuario AS u, u.tipo_usuario AS t, s.usado_en < now() - interval '5 minutes' AS vieja FROM sesiones s JOIN usuarios u USING (id_usuario) WHERE s.huella = $1 AND s.vence_en > now()`, [h])).rows[0];
  if (!s) return res.status(401).json({ error: 'Entra de nuevo' });
  if (s.vieja) await db.query('UPDATE sesiones SET usado_en = now() WHERE huella = $1', [h]);
  req.sesion = s; next();
}

setInterval(() => limpiar().catch((e) => console.error('[sesion]', e.message)), 3600000).unref();

module.exports = { entrar, salir, exigir };
