// Gemini y Stripe de mentira para las pruebas: no sale nada a internet.
import { createServer } from 'node:http';
const S = new Map(); let n = 0; const visto = [];
createServer(async (q, r) => {
  let t = ''; for await (const c of q) t += c; const di = (o, s = 200) => { r.writeHead(s, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)); };
  if (q.url === '/visto') return di(visto);
  if (q.url.startsWith('/pagar/')) { const s = S.get(q.url.split('/')[2]); Object.assign(s, { status: 'complete', payment_status: 'paid' }); if (q.url.endsWith('/menos')) s.amount_total = 100; return di(s); }
  if (q.url.includes(':generateContent')) {
    const b = JSON.parse(t); visto.push(b); if (q.headers['x-goog-api-key'] !== 'AIza-falsa-para-pruebas') return di({ error: {} }, 401);
    if (b.generationConfig.thinkingConfig && visto.length === 1) return di({ error: { message: 'thinking level not supported' } }, 400);
    const voz = b.contents[0].parts[1]?.inline_data; if (voz) return di({ candidates: [{ content: { role: 'model', parts: [{ text: 'pienso', thought: true }, { text: Buffer.from(voz.data, 'base64').at(-1) === 7 ? 'VACIO' : ' dos hawaianas\n' }] } }] });
    const u = b.contents.at(-1), m = u.parts.at(-1).text || '', f = (...L) => L.map(([name, args], i) => ({ functionCall: { id: 'c' + i, name, args }, thoughtSignature: 'firma' + i })), fin = (parts) => di({ candidates: [{ content: { role: 'model', parts } }], usageMetadata: { totalTokenCount: 100 } });
    if (u.parts[0].functionResponse) {
      if (b.contents.at(-2).parts.find((p) => p.functionCall).thoughtSignature !== 'firma0') return di({ error: { message: 'falta la firma' } }, 400);
      return fin([{ text: 'pensando', thought: true }, { text: '**Oye:** ' + JSON.stringify(u.parts.map((p) => p.functionResponse.response)) }]);
    }
    if (/recomienda/.test(m)) return fin([{ text: 'Esta llena bastante.' }, ...f(['mostrar_platos', { nombres: ['La Rebosá', 'no existe'] }])]);
    if (/hawaiana sin tamaño/.test(m)) return fin(f(['agregar', { nombre: 'Hawaiana', cantidad: 2, sin: ['jamón'] }]));
    if (/con mensaje/.test(m)) return fin(f(['mostrar_platos', { nombres: ['La Rebosá'], mensaje: 'Esta les rinde a los cuatro.' }]));
    if (/dos hawaianas/.test(m)) return fin([{ text: 'Listo, van.' }, ...f(['agregar', { nombre: 'Pizza Hawaiana', cantidad: 2, tamano: 'Medium', extras: ['Maíz', 'Maíz'], sin: ['jamón'], borde: 'Queso' }], ['agregar', { nombre: 'Coca Cola', cantidad: 1, tamano: '2 litros' }])]);
    if (/mitad/.test(m)) return fin([{ text: 'Va.' }, ...f(['agregar', { nombre: 'hawaiana', otra_mitad: 'tropical', cantidad: 1, tamano: 'Familiar' }])]);
    if (/quita/.test(m)) return fin(f(['cambiar', { linea: 1, cantidad: 0 }]));
    if (/pagar/.test(m)) return fin([{ text: 'Dale.' }, ...f(['terminar', {}])]);
    if (/alergia/.test(m)) return fin([{ text: 'Eso te lo confirma la cocina.' }, ...f(['equipo', { pregunta: '¿Tiene maní?' }])]);
    const e = m.match(/pedido (\d+) (\d+)/); if (e) return fin(f(['estado_pedido', { numero: +e[1], celular: e[2] }]));
    if (/caete/.test(m)) return di({ error: {} }, 403); if (/callado/.test(m)) return fin([]);
    return fin([{ text: 'Hola, mi llave.' }]);
  }
  if (q.headers.authorization !== 'Bearer sk_test_falsa') return di({ error: { type: 'auth' } }, 401);
  if (q.method === 'POST' && q.url === '/v1/checkout/sessions') {
    const d = new URLSearchParams(t), id = 'cs_test_' + ++n; let a = 0; for (let i = 0; d.has(`line_items[${i}][quantity]`); i++) a += d.get(`line_items[${i}][quantity]`) * d.get(`line_items[${i}][price_data][unit_amount]`);
    const s = { id, url: 'https://checkout.stripe.com/' + id, status: 'open', payment_status: 'unpaid', currency: 'usd', amount_total: a, client_reference_id: d.get('client_reference_id'), _: Object.fromEntries(d) }; S.set(id, s); return di(s);
  }
  const s = S.get(q.url.split('/').pop()); return s ? di(s) : di({ error: { code: 'resource_missing' } }, 404);
}).listen(3998, '127.0.0.1');
