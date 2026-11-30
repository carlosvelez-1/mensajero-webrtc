'use strict';
/**
 * Servidor de señalización del Mensajero WebRTC (primer avance, sin interfaz).
 *
 * Cada nodo (contenedor) ejecuta una copia de este servidor y ofrece:
 *   - GET  /health  -> estado del nodo (JSON)
 *   - WS   /ws      -> clientes (consola con wscat, script de prueba y, más adelante, el navegador)
 *   - WS   /peer    -> enlace entrante desde el OTRO nodo
 *
 * Cada nodo abre además un enlace saliente hacia PEER_URL (por NOMBRE, nunca por IP),
 * por donde reenvía los mensajes dirigidos a usuarios conectados al otro nodo.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer, WebSocket } = require('ws');

const NODE_NAME = process.env.NODE_NAME || 'nodo';
const PORT = parseInt(process.env.PORT || '8080', 10);
const PEER_URL = process.env.PEER_URL || ''; // ej.: ws://nodo2:8080/peer
const MAX_PAYLOAD = 1024 * 1024;             // 1 MiB por mensaje de señalización
const RELAY_TIMEOUT_MS = 5000;
const RECONNECT_MS = 2000;
const USER_RE = /^[A-Za-z0-9_-]{1,32}$/;
const PUBLIC_DIR = path.resolve(process.env.PUBLIC_DIR || path.join(__dirname, 'public')); // interfaz web
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};

const log = (...args) => console.log(`[${new Date().toISOString()}] [${NODE_NAME}]`, ...args);

const clients = new Map();     // usuario -> WebSocket (usuarios conectados a ESTE nodo)
let remoteUsers = new Set();   // usuarios conectados al OTRO nodo (informados por "presence")
const pending = new Map();     // id de mensaje -> { ws, timer } (reenvíos esperando confirmación)
let peerOut = null;            // enlace saliente hacia el otro nodo

const send = (ws, obj) => {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(obj));
    return true;
  }
  return false;
};
const peerReady = () => !!peerOut && peerOut.readyState === WebSocket.OPEN;
const parse = (data) => {
  try { return JSON.parse(data.toString()); } catch { return null; }
};
const announcePresence = () =>
  send(peerOut, { type: 'presence', node: NODE_NAME, users: [...clients.keys()] });

/* ---------- HTTP (interfaz web y /health) + enrutamiento del upgrade a WebSocket ---------- */
function serveStatic(req, res) {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch {
    res.writeHead(400); res.end(); return;
  }
  if (pathname === '/') pathname = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, pathname));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403); res.end('Prohibido'); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('No encontrado'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
}

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      node: NODE_NAME,
      users: [...clients.keys()],
      remoteUsers: [...remoteUsers],
      peerConnected: peerReady(),
    }));
    return;
  }
  if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res);
  res.writeHead(405); res.end();
});

const wssClients = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD });
const wssPeer = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD });

server.on('upgrade', (req, socket, head) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  const wss = pathname === '/ws' ? wssClients : pathname === '/peer' ? wssPeer : null;
  if (!wss) {
    socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

/* ---------- Entrega y enrutamiento de mensajes ---------- */
function deliverLocal(envelope) {
  return send(clients.get(envelope.to), envelope);
}

function route(envelope, senderWs) {
  const label = `${envelope.type} ${envelope.from} -> ${envelope.to}`;
  if (deliverLocal(envelope)) {
    log(`${label} [entrega local]`);
    send(senderWs, { type: 'ack', id: envelope.id, status: 'delivered', route: 'local' });
    return;
  }
  if (!peerReady()) {
    log(`${label} [destino no encontrado y enlace con el otro nodo caído]`);
    send(senderWs, { type: 'error', code: 'USER_NOT_FOUND', id: envelope.id, message: `Usuario "${envelope.to}" no encontrado` });
    return;
  }
  const timer = setTimeout(() => {
    pending.delete(envelope.id);
    send(senderWs, { type: 'error', code: 'TIMEOUT', id: envelope.id, message: 'El otro nodo no respondió a tiempo' });
  }, RELAY_TIMEOUT_MS);
  pending.set(envelope.id, { ws: senderWs, timer });
  send(peerOut, { type: 'relay', origin: NODE_NAME, envelope });
  log(`${label} [reenviado al otro nodo]`);
}

/* ---------- Clientes (/ws) ---------- */
wssClients.on('connection', (ws, req) => {
  ws.user = null;
  log(`cliente conectado desde ${req.socket.remoteAddress}`);

  ws.on('message', (data) => {
    const msg = parse(data);
    if (!msg || typeof msg.type !== 'string') {
      return send(ws, { type: 'error', code: 'BAD_JSON', message: 'Se esperaba un JSON con el campo "type"' });
    }

    switch (msg.type) {
      case 'register': {
        if (ws.user) return send(ws, { type: 'error', code: 'ALREADY_REGISTERED', message: `Ya estás registrado como "${ws.user}"` });
        if (typeof msg.user !== 'string' || !USER_RE.test(msg.user)) {
          return send(ws, { type: 'error', code: 'BAD_USER', message: 'Usuario inválido (1-32 caracteres: letras, números, _ o -)' });
        }
        if (clients.has(msg.user) || remoteUsers.has(msg.user)) {
          return send(ws, { type: 'error', code: 'USER_TAKEN', message: `El usuario "${msg.user}" ya está en uso` });
        }
        ws.user = msg.user;
        clients.set(msg.user, ws);
        log(`usuario registrado: ${msg.user}`);
        send(ws, { type: 'registered', user: msg.user, node: NODE_NAME });
        announcePresence();
        return;
      }

      case 'list':
        return send(ws, { type: 'users', node: NODE_NAME, local: [...clients.keys()], remote: [...remoteUsers] });

      case 'chat':
      case 'signal': {
        if (!ws.user) return send(ws, { type: 'error', code: 'NOT_REGISTERED', message: 'Primero envía {"type":"register","user":"..."}' });
        if (typeof msg.to !== 'string' || !msg.to) return send(ws, { type: 'error', code: 'BAD_MESSAGE', message: 'Falta el campo "to"' });
        if (msg.type === 'chat' && typeof msg.text !== 'string') return send(ws, { type: 'error', code: 'BAD_MESSAGE', message: 'Falta el campo "text"' });
        if (msg.type === 'signal' && (typeof msg.data !== 'object' || msg.data === null)) {
          return send(ws, { type: 'error', code: 'BAD_MESSAGE', message: 'Falta el objeto "data"' });
        }
        const envelope = {
          type: msg.type,
          id: crypto.randomUUID(),
          from: ws.user,
          fromNode: NODE_NAME,
          to: msg.to,
          ...(msg.type === 'chat' ? { text: msg.text } : { data: msg.data }),
        };
        return route(envelope, ws);
      }

      default:
        return send(ws, { type: 'error', code: 'UNKNOWN_TYPE', message: `Tipo desconocido: ${msg.type}` });
    }
  });

  ws.on('close', () => {
    if (ws.user && clients.get(ws.user) === ws) {
      clients.delete(ws.user);
      log(`usuario desconectado: ${ws.user}`);
      announcePresence();
    } else {
      log('cliente sin registrar desconectado');
    }
  });
  ws.on('error', (err) => log('error en cliente:', err.message));
});

/* ---------- Enlace ENTRANTE desde el otro nodo (/peer) ---------- */
wssPeer.on('connection', (ws) => {
  log('enlace entrante desde el otro nodo');
  ws.on('message', (data) => {
    const msg = parse(data);
    if (!msg) return;
    switch (msg.type) {
      case 'hello':
        log(`el otro nodo se identifica como "${msg.node}"`);
        break;
      case 'presence':
        remoteUsers = new Set(Array.isArray(msg.users) ? msg.users : []);
        log(`usuarios en ${msg.node}: [${[...remoteUsers].join(', ')}]`);
        break;
      case 'relay': {
        const env = msg.envelope;
        const delivered = !!env && deliverLocal(env);
        log(`relay recibido de ${msg.origin}: ${env && env.type} ${env && env.from}@${env && env.fromNode} -> ${env && env.to} [${delivered ? 'entregado' : 'destino no encontrado'}]`);
        send(peerOut, { type: 'relay-result', id: env && env.id, delivered });
        break;
      }
      case 'relay-result': {
        const entry = pending.get(msg.id);
        if (!entry) break;
        clearTimeout(entry.timer);
        pending.delete(msg.id);
        send(entry.ws, msg.delivered
          ? { type: 'ack', id: msg.id, status: 'delivered', route: 'peer' }
          : { type: 'error', code: 'USER_NOT_FOUND', id: msg.id, message: 'Usuario no encontrado en ningún nodo' });
        break;
      }
      default:
        break;
    }
  });
  ws.on('close', () => {
    remoteUsers = new Set();
    log('enlace entrante cerrado');
  });
  ws.on('error', (err) => log('error en enlace entrante:', err.message));
});

/* ---------- Enlace SALIENTE hacia el otro nodo (por nombre) ---------- */
function connectPeer() {
  if (!PEER_URL) return;
  const ws = new WebSocket(PEER_URL);
  ws.on('open', () => {
    peerOut = ws;
    log(`enlace saliente abierto hacia ${PEER_URL}`);
    send(ws, { type: 'hello', node: NODE_NAME });
    announcePresence();
  });
  ws.on('error', (err) => log(`enlace saliente: ${err.code || err.message}`));
  ws.on('close', () => {
    if (peerOut === ws) peerOut = null;
    log(`enlace saliente cerrado; reintento en ${RECONNECT_MS / 1000} s`);
    setTimeout(connectPeer, RECONNECT_MS);
  });
}

/* ---------- Arranque y cierre ordenado ---------- */
server.listen(PORT, () => {
  log(`servidor de señalización escuchando en el puerto ${PORT}` + (PEER_URL ? ` (nodo vecino: ${PEER_URL})` : ''));
  connectPeer();
});

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    log(`${sig} recibido, cerrando`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1000).unref();
  });
}
