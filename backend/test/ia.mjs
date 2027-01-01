// Chat con IA, precios del servidor y pago en línea, con Gemini y Stripe de mentira
import assert from 'node:assert/strict';
const U = 'http://127.0.0.1:3999/api', F = 'http://127.0.0.1:3998'; let cookie = '';
const j = async (m, r, b) => { const x = await fetch(U + r, { method: m, headers: { 'Content-Type': 'application/json', cookie }, body: b && JSON.stringify(b) }); return { s: x.status, c: x.headers.get('set-cookie'), b: await x.json() }; };
const duerme = (ms) => new Promise((ok) => setTimeout(ok, ms)), visto = async () => (await fetch(F + '/visto')).json();
assert.deepEqual((await j('GET', '/opciones')).b, { ia: true, pagos: 'prueba' });
const conversacion = crypto.randomUUID(), di = async (texto, carro = [], x = {}) => (await j('POST', '/chat', { conversacion, texto, carro, idioma: 'es', ...x }));
let r = await di('hola'); assert.equal(r.s, 200); assert.equal(r.b.texto, 'Hola, mi llave.');
r = await di('recomienda algo'); assert.deepEqual(r.b.bloques, [{ t: 'platos', ids: ['la-rebosa'] }]); assert.equal(r.b.carro, undefined);
let v = (await visto()).at(-1); assert.deepEqual(v.contents.map((c) => c.role), ['user', 'model', 'user'], 'se acuerda de lo anterior'); assert.match(v.system_instruction.parts[0].text, /Hawaiana 13\/19\/24/);
r = await di('hawaiana sin tamaño'); assert.equal(r.b.texto, '¿De qué tamaño la Pizza Hawaiana?'); assert.equal(r.b.bloques[0].t, 'tamano'); assert.deepEqual(r.b.bloques[0].op[1], { l: 'Medium', name: 'Pizza Hawaiana', lines: ['Medium', 'Hawaiana', 'Sin jamón'], unit: 19, q: 2 }); assert.equal(r.b.carro, undefined);
r = await di('please add a hawaiana sin tamaño for me, what size do you have'); assert.equal(r.b.texto, 'What size for the Pizza Hawaiana?');
r = await di('callada con mensaje'); assert.equal(r.b.texto, 'Esta les rinde a los cuatro.');
r = await di('dos hawaianas', [{ q: 1, n: 'La Rebosá', d: '', p: 1 }]);
assert.deepEqual(r.b.carro, [{ q: 1, o: 0 }, { q: 2, name: 'Pizza Hawaiana', lines: ['Medium', 'Hawaiana', 'Borde de queso', 'Extra: Maíz x2', 'Sin jamón'], unit: 25 }, { q: 1, name: 'Coca-Cola 2 L', lines: ['Bebida'], unit: 5.5 }]);
r = await di('dos hawaianas', [], { idioma: 'en' }); assert.deepEqual(r.b.carro[0].lines, ['Medium', 'Hawaiana', 'Borde de queso', 'Extra: Corn x2', 'Sin jamón']);
r = await di('mitad y mitad'); assert.deepEqual(r.b.carro[0], { q: 1, name: 'Pizza mitad y mitad', lines: ['Familiar', '½ Hawaiana', '½ Tropical'], unit: 26 });
r = await di('quita la primera', [{ q: 1, n: 'La Rebosá', d: '', p: 19 }, { q: 1, n: 'Sprite 2 L', d: '', p: 5.5 }]); assert.deepEqual(r.b.carro, [{ q: 1, o: 1 }]); assert.equal(r.b.texto, 'Listo, cambiado.');
r = await di('quiero pagar'); assert.match(r.b.texto, /^Oye:.*vacío/); assert.equal(r.b.abre, '');
r = await di('quiero pagar', [{ q: 1, n: 'La Rebosá', d: '', p: 19 }]); assert.equal(r.b.abre, 'pagar');
r = await di('tengo alergia'); assert.deepEqual(r.b.bloques, [{ t: 'equipo', pregunta: '¿Tiene maní?' }]);
assert.equal((await di('caete')).s, 503); assert.equal((await di('callado')).s, 503); assert.equal((await di('')).s, 400); assert.equal((await j('POST', '/chat', { conversacion: 'x', texto: 'hola' })).s, 400);

// Notas de voz
const wav = (fin = 1, n = 9000) => { const b = Buffer.alloc(n); b.write('RIFF', 0); b.write('WAVE', 8); b[n - 1] = fin; return b; }, oye = async (b, t = 'audio/wav') => { const x = await fetch(U + '/chat/audio', { method: 'POST', headers: { 'Content-Type': t }, body: b }); return { s: x.status, b: await x.json() }; };
assert.deepEqual((await oye(wav())).b, { texto: 'dos hawaianas' }); assert.deepEqual((await oye(wav(7))).b, { texto: '' }); assert.equal((await oye(wav(1, 2200000))).s, 413); assert.equal((await oye(Buffer.alloc(9000))).s, 400); assert.equal((await oye(wav(), 'audio/mp4')).s, 400); assert.equal((await oye(wav(1, 2000000))).s, 200);

// Precio del servidor: aunque la página mande otro. En inglés, a la cocina le llega en español
const base = () => ({ clave: crypto.randomUUID(), conversacion, nombre: 'Ana', celular: '(408) 555-0199', direccion: '1 Main St, San José', pago: 'stripe', prueba: true, sitio: 'asst', items: [{ q: 2, n: 'Pizza Hawaiana', d: 'Family · Hawaiana · Borde de cheese · Extra: Ham x2', p: 1 }] });
const a = base(); r = await j('POST', '/pedidos', a); assert.equal(r.s, 201); assert.equal(r.b.total, 62); assert.match(r.b.pagar, /^https:\/\/checkout\.stripe\.com\/cs_test_/); const n = r.b.numero, url = r.b.pagar, ses = url.split('/').pop();
r = await j('POST', '/pedidos', a); assert.equal(r.b.pagar, url, 'reintentar abre el mismo pago'); assert.equal(r.b.numero, n);
assert.equal((await j('POST', '/pedidos', { ...base(), items: [{ q: 1, n: 'Pizza de oro', d: '', p: 5 }] })).s, 409);
r = await j('POST', '/pedidos', { ...base(), prueba: undefined }); assert.equal(r.b.pagar, undefined, 'con clave de prueba, los clientes de verdad no ven el pago');
r = await j('POST', '/entrar', { usuario: 'admin', clave: 'clave de prueba' }); cookie = r.c.split(';')[0]; const panel = async (k) => (await j('GET', '/pedidos')).b.find((p) => p.id === k);
assert.equal(await panel(n), undefined, 'sin pagar no sale en cocina');
r = await j('GET', '/pagos/' + a.clave); assert.equal(r.b.pagado, false); assert.equal(r.b.url, url); assert.equal((await j('GET', '/pagos/' + crypto.randomUUID())).s, 404);
await fetch(`${F}/pagar/${ses}`); r = await j('GET', '/pagos/' + a.clave); assert.equal(r.b.pagado, true);
let p = await panel(n); assert.equal(p.pagado, true); assert.equal(p.items[0].d, 'Familiar · Borde de queso · Extra: Jamón x2'); assert.equal(p.items[0].p, 31); assert.match(p.nota, /^PRUEBA/);
// Paga y cierra la página: se entera solo. Y un pago por menos no vale
const b = base(), c = base(); const rb = await j('POST', '/pedidos', b), rc = await j('POST', '/pedidos', c); await fetch(`${F}/pagar/${rb.b.pagar.split('/').pop()}`); await fetch(`${F}/pagar/${rc.b.pagar.split('/').pop()}/menos`); await duerme(900);
assert.equal((await panel(rb.b.numero)).pagado, true); assert.equal(await panel(rc.b.numero), undefined);
// El chat sabe de los pedidos de esta conversación; de otros, solo con número y celular
await di('hola'); assert.match((await visto()).at(-1).contents.at(-1).parts[0].text, new RegExp(`#${rb.b.numero}, recibido[^\n]*pagado, \\$62`));
assert.match((await di(`pedido ${n} 4085550199`)).b.texto, /recibido/); assert.match((await di(`pedido ${n} 4085550000`)).b.texto, /No hay un pedido/);
await j('POST', '/chat/borrar', { conversacion }); await di('hola'); assert.equal((await visto()).at(-1).contents.length, 1);
// Sesiones: en la base solo está la huella, vencen a medianoche de San José y cambiar la contraseña las cierra
const { default: pg } = await import('pg'), db = new pg.Pool({ connectionString: process.env.PRUEBA_DB }), token = cookie.split('=')[1];
let s = (await db.query(`SELECT encode(huella, 'hex') h, to_char(vence_en AT TIME ZONE 'America/Los_Angeles', 'HH24:MI:SS') hora, vence_en - now() <= interval '25 hours' AS cerca FROM sesiones ORDER BY creado_en DESC`)).rows[0];
assert.notEqual(s.h, token); assert.equal(s.hora, '00:00:00'); assert.equal(s.cerca, true); r = await j('POST', '/entrar', { usuario: 'admin', clave: 'clave de prueba' }); cookie = r.c.split(';')[0]; assert.match(r.c, /Expires=.*HttpOnly.*SameSite=Strict/);
assert.equal((await j('GET', '/sesion')).s, 200); assert.equal((await db.query('SELECT count(*)::int n FROM sesiones WHERE huella = $1', [Buffer.from(token, 'base64url')])).rows[0].n, 0);
const otra = async () => { cookie = ''; cookie = (await j('POST', '/entrar', { usuario: 'admin', clave: 'clave de prueba' })).c.split(';')[0]; assert.equal((await j('GET', '/sesion')).s, 200); };
await otra(); await db.query(`UPDATE sesiones SET vence_en = now() - interval '1 second'`); assert.equal((await j('GET', '/sesion')).s, 401, 'vencida');
await otra(); const c2 = cookie; await j('POST', '/salir'); cookie = c2; assert.equal((await j('GET', '/sesion')).s, 401, 'salir la borra de verdad');
await otra(); await db.query(`UPDATE usuarios SET contrasena_hash = contrasena_hash WHERE usuario = 'admin'`); assert.equal((await j('GET', '/sesion')).s, 401, 'cambiar la contraseña cierra todo'); await db.end();
console.log('IA, pagos y sesiones: todo bien');
