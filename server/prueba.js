'use strict';
/**
 * Prueba automática del avance: ana (nodo1) le escribe a bob (nodo2) y viceversa.
 * Dentro de la red de Docker:   docker compose exec nodo1 node prueba.js
 * Desde el anfitrión (con "npm install" en server/):
 *   URL_A=ws://localhost:3001/ws URL_B=ws://localhost:3002/ws node prueba.js
 */
const WebSocket = require('ws');

const URL_A = process.env.URL_A || 'ws://nodo1:8080/ws';
const URL_B = process.env.URL_B || 'ws://nodo2:8080/ws';

function conectar(url, user) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const cola = [];
    const esperando = [];
    ws.on('message', (d) => {
      const m = JSON.parse(d.toString());
      const w = esperando.shift();
      if (w) w(m); else cola.push(m);
    });
    ws.siguiente = () => new Promise((res, rej) => {
      if (cola.length) return res(cola.shift());
      const t = setTimeout(() => rej(new Error(`Tiempo agotado esperando mensaje de ${user}`)), 5000);
      esperando.push((m) => { clearTimeout(t); res(m); });
    });
    ws.on('error', reject);
    ws.on('open', async () => {
      ws.send(JSON.stringify({ type: 'register', user }));
      const r = await ws.siguiente();
      if (r.type !== 'registered') return reject(new Error(`Registro fallido: ${JSON.stringify(r)}`));
      console.log(`  ${user} registrado en ${r.node}`);
      resolve(ws);
    });
  });
}

const comprobar = (cond, texto) => {
  if (!cond) throw new Error(`FALLO: ${texto}`);
  console.log(`  OK: ${texto}`);
};

(async () => {
  const sufijo = Math.random().toString(36).slice(2, 6);
  const ana = await conectar(URL_A, `ana_${sufijo}`);
  const bob = await conectar(URL_B, `bob_${sufijo}`);
  await new Promise((r) => setTimeout(r, 300)); // deja propagar la presencia entre nodos

  console.log('1) ana (nodo1) -> bob (nodo2)');
  ana.send(JSON.stringify({ type: 'chat', to: `bob_${sufijo}`, text: 'Hola Bob, te escribo desde el nodo1' }));
  const recibidoBob = await bob.siguiente();
  comprobar(recibidoBob.type === 'chat' && recibidoBob.text.includes('nodo1'), 'bob recibió el mensaje de ana');
  comprobar(recibidoBob.fromNode !== undefined, `el mensaje indica el nodo de origen (${recibidoBob.fromNode})`);
  const ackAna = await ana.siguiente();
  comprobar(ackAna.type === 'ack' && ackAna.route === 'peer', 'ana recibió la confirmación (ruta: peer)');

  console.log('2) bob (nodo2) -> ana (nodo1)');
  bob.send(JSON.stringify({ type: 'chat', to: `ana_${sufijo}`, text: 'Hola Ana, respondo desde el nodo2' }));
  const recibidoAna = await ana.siguiente();
  comprobar(recibidoAna.type === 'chat' && recibidoAna.text.includes('nodo2'), 'ana recibió la respuesta de bob');
  const ackBob = await bob.siguiente();
  comprobar(ackBob.type === 'ack' && ackBob.route === 'peer', 'bob recibió la confirmación (ruta: peer)');

  console.log('3) mensaje a un usuario inexistente');
  ana.send(JSON.stringify({ type: 'chat', to: 'nadie', text: 'hola' }));
  const err = await ana.siguiente();
  comprobar(err.type === 'error' && err.code === 'USER_NOT_FOUND', 'se informa USER_NOT_FOUND');

  console.log('4) mensaje de señalización (signal) entre nodos');
  ana.send(JSON.stringify({ type: 'signal', to: `bob_${sufijo}`, data: { kind: 'offer', sdp: 'v=0 (de ejemplo)' } }));
  const sig = await bob.siguiente();
  comprobar(sig.type === 'signal' && sig.data.kind === 'offer', 'bob recibió la oferta de señalización');
  await ana.siguiente(); // ack

  console.log('\nTODO CORRECTO: los dos nodos intercambian mensajes.');
  ana.close(); bob.close();
  setTimeout(() => process.exit(0), 200);
})().catch((e) => { console.error(e.message); process.exit(1); });
