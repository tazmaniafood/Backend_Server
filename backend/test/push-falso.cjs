// En la prueba los avisos no salen a internet: se encriptan de verdad y se anotan en un archivo.
const real = require('web-push'), fs = require('node:fs'), Module = require('node:module'), cargar = Module._load;
const falso = { ...real, sendNotification: async (s, cuerpo, op) => {
  const d = await real.generateRequestDetails(s, cuerpo, op); // falla si las llaves no sirven
  if (!d.headers.Authorization || !d.body.length) throw new Error('sin encriptar');
  if (s.endpoint.includes('muerto')) throw Object.assign(new Error('ya no existe'), { statusCode: 410 });
  fs.appendFileSync(process.env.PUSH_LOG, `${s.endpoint.split('/').pop()} ${cuerpo}\n`);
} };
Module._load = function (n, ...r) { return n === 'web-push' ? falso : cargar.call(this, n, ...r); };
