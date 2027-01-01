// =========================================================
//  Servidor Tazmania (Express)
// =========================================================
const express = require('express');
const db = require('./db/pool');
const limite = require('./limite');
const sesion = require('./sesion');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.disable('x-powered-by');
app.set('trust proxy', 'loopback'); // Nginx está delante
app.use(express.json({ limit: '100kb' }));

// Estado del servidor y de la base de datos
app.get('/api/salud', async (req, res) => {
  try {
    await db.comprobarConexion();
    res.json({ ok: true, db: 'conectada' });
  } catch (err) {
    res.status(503).json({ ok: false, db: 'sin conexión' });
  }
});

// Inicio de sesión del panel
app.post('/api/entrar', limite(10, 15), sesion.entrar);
app.post('/api/salir', sesion.salir);
app.get('/api/sesion', sesion.exigir, (req, res) => res.json({ usuario: req.sesion.u }));

app.use('/api', require('./rutas/tienda')); // público: pedir, cotizar, preguntar
app.use('/api', require('./rutas/chat'));   // público: Mi Llave con IA
app.use('/api', require('./rutas/panel'));  // solo con sesión

app.use((req, res) => res.status(404).json({ error: 'No encontrado' }));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const codigo = err.status || err.statusCode || 500;
  if (codigo >= 500) console.error('[api]', req.method, req.path, err.message);
  res.status(codigo).json({ error: codigo >= 500 ? 'Algo falló en el servidor' : 'No se entiende lo que llegó' });
});

async function iniciar() {
  await db.comprobarConexion();
  console.log('[db] Conectado a PostgreSQL');

  const servidor = app.listen(PORT, '127.0.0.1', () => {
    console.log(`[api] Escuchando en http://127.0.0.1:${PORT}`);
  });

  // Apagado limpio (pm2 restart / reboot)
  const apagar = async (senal) => {
    console.log(`[api] ${senal} recibido, cerrando...`);
    servidor.close(async () => {
      await db.cerrar();
      process.exit(0);
    });
  };
  process.on('SIGINT', apagar);
  process.on('SIGTERM', apagar);
}

iniciar().catch((err) => {
  console.error('[api] No se pudo iniciar:', err.message);
  process.exit(1);
});
