// Freno por visitante: máximo `max` intentos cada `minutos`. Vive en memoria.
module.exports = function limite(max, minutos) {
  const vistos = new Map(), ventana = minutos * 60000;
  setInterval(() => { const t = Date.now(); for (const [k, v] of vistos) if (v.hasta < t) vistos.delete(k); }, ventana).unref();
  return (req, res, next) => {
    const t = Date.now(); let v = vistos.get(req.ip);
    if (!v || v.hasta < t) vistos.set(req.ip, v = { n: 0, hasta: t + ventana });
    if (++v.n > max) return res.status(429).json({ error: 'Demasiados intentos. Espera unos minutos.' });
    next();
  };
};
