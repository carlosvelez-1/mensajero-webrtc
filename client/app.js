'use strict';
/**
 * Cliente del Mensajero WebRTC (HTML + JavaScript puro).
 *  - Señalización: WebSocket hacia el nodo que sirve esta página (/ws).
 *  - Medios: getUserMedia + RTCPeerConnection.
 *  - Chat y archivos: RTCDataChannel (canales «chat» y «archivos»).
 */

/* ---------------- Configuración ---------------- */
const CHUNK = 16 * 1024;              // tamaño de cada fragmento de archivo (16 KiB)
const HIGH_WATER = 1024 * 1024;       // si bufferedAmount supera 1 MiB, se pausa el envío
const LOW_WATER = 64 * 1024;          // se reanuda cuando baja de 64 KiB (bufferedamountlow)
const MAX_FILE = 200 * 1024 * 1024;   // límite razonable: el archivo se carga entero en memoria
const params = new URLSearchParams(location.search);
// Opcional: ?stun=stun:stun.l.google.com:19302 para equipos en redes distintas
const ICE_SERVERS = params.get('stun') ? [{ urls: params.get('stun') }] : [];

/* ---------------- Estado ---------------- */
let ws = null;
let me = null;
let listTimer = null;
let pc = null;                 // RTCPeerConnection de la llamada activa
let peer = null;               // usuario con quien hablamos
let localStream = null;
let chatDC = null;
let fileDC = null;
let pendingOffer = null;       // oferta recibida, esperando que el usuario acepte
let pendingCandidates = [];    // candidatos ICE recibidos antes de tener la descripción remota
let remoteDescSet = false;
let incoming = null;           // archivo que se está recibiendo
let enLinea = new Set();       // usuarios conectados a algún nodo (según el último «list»)
let alertaTimer = null;
const sending = new Map();     // id -> fila de interfaz del archivo enviado

const $ = (id) => document.getElementById(id);

/* ---------------- Utilidades de interfaz ---------------- */
function log(texto, tipo = '') {
  const li = document.createElement('li');
  li.textContent = `${new Date().toLocaleTimeString()}  ${texto}`;
  if (tipo) li.className = tipo;
  const ul = $('log');
  ul.appendChild(li);
  ul.scrollTop = ul.scrollHeight;
  console.log(texto);
}
function alerta(texto) {                    // error visible para el usuario (además del registro)
  const a = $('alerta');
  a.textContent = texto;
  a.hidden = false;
  clearTimeout(alertaTimer);
  alertaTimer = setTimeout(() => { a.hidden = true; }, 9000);
  log(texto, 'error');
}
function actualizarPresencia() {            // indicador de si el otro extremo está conectado
  const el = $('presencia');
  const dest = peer || $('target').value;
  if (!dest) { el.textContent = 'Sin destinatario'; el.className = 'badge off'; return; }
  const p2p = !!chatDC && chatDC.readyState === 'open';
  if (p2p) { el.textContent = `${dest}: conectado (P2P)`; el.className = 'badge on'; }
  else if (enLinea.has(dest)) { el.textContent = `${dest}: en línea`; el.className = 'badge on'; }
  else { el.textContent = `${dest}: desconectado`; el.className = 'badge off'; }
}
function setEstado(texto, on) {
  const b = $('estado');
  b.textContent = texto;
  b.className = 'badge ' + (on ? 'on' : 'off');
}
function setLlamada(texto) { $('estado-llamada').textContent = texto; }
function addMensaje(quien, texto, via, mio) {
  const p = document.createElement('p');
  p.className = 'msg' + (mio ? ' mio' : '');
  const q = document.createElement('span'); q.className = 'quien'; q.textContent = quien + ': ';
  const t = document.createElement('span'); t.textContent = texto;
  const v = document.createElement('span'); v.className = 'via'; v.textContent = ` (${via})`;
  p.append(q, t, v);
  const caja = $('mensajes');
  caja.appendChild(p);
  caja.scrollTop = caja.scrollHeight;
}
function actualizarBotones() {
  const enLlamada = !!pc;
  $('btn-llamar').disabled = enLlamada;
  $('btn-colgar').disabled = !enLlamada;
  $('btn-mic').disabled = !enLlamada;
  $('btn-cam').disabled = !enLlamada || !(localStream && localStream.getVideoTracks().length);
  $('btn-archivo').disabled = !(fileDC && fileDC.readyState === 'open');
}
function formatoTamano(n) {
  if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MiB';
  if (n >= 1024) return (n / 1024).toFixed(1) + ' KiB';
  return n + ' B';
}

/* ---------------- WebSocket: registro y mensajes del servidor ---------------- */
function send(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}
function sendSignal(to, data) { send({ type: 'signal', to, data }); }

function conectar(user) {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.onopen = () => send({ type: 'register', user });
  ws.onmessage = (ev) => onServidor(JSON.parse(ev.data));
  ws.onerror = () => log('Error en la conexión con el servidor', 'error');
  ws.onclose = () => {
    clearInterval(listTimer);
    if (me) log('Se cerró la conexión con el servidor', 'error');
    me = null;
    setEstado('Desconectado', false);
    terminarLlamada(false);
    $('app').hidden = true;
    $('login').hidden = false;
  };
}

function onServidor(m) {
  switch (m.type) {
    case 'registered':
      me = m.user;
      setEstado(`${me} en ${m.node}`, true);
      $('login').hidden = true;
      $('app').hidden = false;
      log(`Registrado como ${me} en ${m.node}`);
      send({ type: 'list' });
      listTimer = setInterval(() => send({ type: 'list' }), 3000);
      break;
    case 'users': llenarUsuarios(m); break;
    case 'chat': addMensaje(m.from, m.text, `servidor, desde ${m.fromNode}`, false); break;
    case 'signal': onSenal(m.from, m.data); break;
    case 'ack': break;
    case 'error':
      log(`Error del servidor (${m.code}): ${m.message || ''}`, 'error');
      if (m.code === 'USER_NOT_FOUND' && pc && !remoteDescSet) terminarLlamada(false);
      break;
    default: break;
  }
}

function llenarUsuarios(m) {
  const sel = $('target');
  const actual = sel.value;
  const otros = [
    ...m.local.filter((u) => u !== me).map((u) => ({ u, nodo: m.node })),
    ...m.remote.filter((u) => u !== me).map((u) => ({ u, nodo: 'otro nodo' })),
  ];
  enLinea = new Set(otros.map((x) => x.u));
  if (pc && peer && !enLinea.has(peer) && pc.connectionState !== 'connected') {
    alerta(`${peer} se desconectó`);
    terminarLlamada(false);
  }
  sel.replaceChildren();
  if (!otros.length) {
    const o = document.createElement('option');
    o.value = ''; o.textContent = '(no hay otros usuarios conectados)';
    sel.appendChild(o);
    actualizarPresencia();
    return;
  }
  for (const { u, nodo } of otros) {
    const o = document.createElement('option');
    o.value = u; o.textContent = `${u} (${nodo})`;
    sel.appendChild(o);
  }
  if (otros.some((x) => x.u === actual)) sel.value = actual;
  actualizarPresencia();
}

/* ---------------- Medios locales ---------------- */
async function obtenerMedios() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('El navegador no permite acceder a la cámara aquí (¿contexto no seguro? usa http://localhost)');
  }
  const denegado = (e) => e.name === 'NotAllowedError' || e.name === 'SecurityError';
  const msgDenegado = 'Permiso de cámara o micrófono denegado. Permítelo en la barra de direcciones del navegador y vuelve a intentarlo.';
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
  } catch (e) {
    if (denegado(e)) throw new Error(msgDenegado);
    alerta(`No se pudo usar la cámara (${e.name}); la llamada seguirá solo con audio`);
    try {
      localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    } catch (e2) {
      throw new Error(denegado(e2) ? msgDenegado : `No se pudo acceder al micrófono (${e2.name})`);
    }
  }
  $('local').srcObject = localStream;
}

/* ---------------- RTCPeerConnection ---------------- */
function crearPC() {
  pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
  remoteDescSet = false;
  for (const t of localStream.getTracks()) pc.addTrack(t, localStream);
  pc.ontrack = (e) => { $('remoto').srcObject = e.streams[0]; };
  pc.onicecandidate = (e) => { if (e.candidate && peer) sendSignal(peer, { kind: 'candidate', candidate: e.candidate }); };
  pc.onconnectionstatechange = () => {
    const s = pc ? pc.connectionState : 'closed';
    log(`Estado de la conexión: ${s}`);
    if (s === 'connected') setLlamada(`En llamada con ${peer}`);
    if (s === 'failed') { alerta('La conexión falló (¿equipos en redes distintas sin STUN/TURN?)'); terminarLlamada(true); }
    if (s === 'disconnected') setLlamada('Conexión inestable…');
  };
  pc.ondatachannel = (e) => {
    if (e.channel.label === 'chat') configurarChat(e.channel);
    else if (e.channel.label === 'archivos') configurarArchivos(e.channel);
  };
  actualizarBotones();
}

async function llamar() {
  const destino = $('target').value;
  if (!destino) { log('Elige un usuario para llamar', 'error'); return; }
  if (pc) return;
  peer = destino;
  pendingCandidates = [];
  try { await obtenerMedios(); } catch (e) { alerta(e.message); peer = null; return; }
  crearPC();
  configurarChat(pc.createDataChannel('chat'));
  configurarArchivos(pc.createDataChannel('archivos'));
  const oferta = await pc.createOffer();
  await pc.setLocalDescription(oferta);
  sendSignal(peer, { kind: 'offer', sdp: pc.localDescription });
  setLlamada(`Llamando a ${peer}…`);
  log(`Oferta enviada a ${peer}`);
}

async function aceptar() {
  const { from, data } = pendingOffer;
  pendingOffer = null;
  $('entrante').hidden = true;
  peer = from;
  try { await obtenerMedios(); } catch (e) {
    alerta(e.message);
    sendSignal(from, { kind: 'reject', reason: 'sin-medios' });
    peer = null;
    return;
  }
  crearPC();
  await pc.setRemoteDescription(data.sdp);
  remoteDescSet = true;
  await vaciarCandidatos();
  const respuesta = await pc.createAnswer();
  await pc.setLocalDescription(respuesta);
  sendSignal(peer, { kind: 'answer', sdp: pc.localDescription });
  setLlamada(`Conectando con ${peer}…`);
  log(`Respuesta enviada a ${peer}`);
}

function rechazar() {
  if (!pendingOffer) return;
  sendSignal(pendingOffer.from, { kind: 'reject', reason: 'rechazada' });
  log(`Llamada de ${pendingOffer.from} rechazada`);
  pendingOffer = null;
  pendingCandidates = [];
  $('entrante').hidden = true;
}

async function vaciarCandidatos() {
  const lista = pendingCandidates;
  pendingCandidates = [];
  for (const c of lista) {
    try { await pc.addIceCandidate(c); } catch (e) { log(`Candidato ICE descartado: ${e.message}`, 'error'); }
  }
}

async function onSenal(from, data) {
  switch (data.kind) {
    case 'offer':
      if (pc || pendingOffer) { sendSignal(from, { kind: 'reject', reason: 'ocupado' }); return; }
      pendingOffer = { from, data };
      $('entrante-texto').textContent = `${from} te está llamando`;
      $('entrante').hidden = false;
      log(`Llamada entrante de ${from}`);
      break;
    case 'answer':
      if (!pc || from !== peer) return;
      await pc.setRemoteDescription(data.sdp);
      remoteDescSet = true;
      await vaciarCandidatos();
      log(`Respuesta recibida de ${from}`);
      break;
    case 'candidate':
      if (pc && remoteDescSet) {
        try { await pc.addIceCandidate(data.candidate); } catch (e) { log(`Candidato ICE descartado: ${e.message}`, 'error'); }
      } else {
        pendingCandidates.push(data.candidate);
      }
      break;
    case 'reject':
      if (from === peer) { alerta(`${from} no puede atender la llamada (${data.reason})`); terminarLlamada(false); }
      break;
    case 'hangup':
      if (from === peer) { alerta(`${from} colgó la llamada`); terminarLlamada(false); }
      else if (pendingOffer && pendingOffer.from === from) {
        pendingOffer = null; $('entrante').hidden = true; log(`${from} canceló la llamada`);
      }
      break;
    default: break;
  }
}

function terminarLlamada(avisar) {
  if (avisar && peer) sendSignal(peer, { kind: 'hangup' });
  if (incoming) incoming.fila.error('Transferencia interrumpida: la llamada terminó');
  for (const f of sending.values()) f.error('Transferencia interrumpida: la llamada terminó antes de la confirmación');
  sending.clear();
  for (const dc of [chatDC, fileDC]) { try { if (dc) dc.close(); } catch { /* ya cerrado */ } }
  chatDC = null; fileDC = null;
  if (pc) { pc.onconnectionstatechange = null; pc.close(); pc = null; }
  if (localStream) { localStream.getTracks().forEach((t) => t.stop()); localStream = null; }
  $('local').srcObject = null;
  $('remoto').srcObject = null;
  peer = null; remoteDescSet = false; pendingCandidates = []; incoming = null;
  $('btn-mic').textContent = 'Silenciar';
  $('btn-cam').textContent = 'Apagar cámara';
  setLlamada('Sin llamada');
  actualizarBotones();
  actualizarPresencia();
}

function alternar(tipo, boton, textoOn, textoOff) {
  if (!localStream) return;
  const pistas = tipo === 'audio' ? localStream.getAudioTracks() : localStream.getVideoTracks();
  if (!pistas.length) return;
  const nuevo = !pistas[0].enabled;
  pistas.forEach((t) => { t.enabled = nuevo; });
  boton.textContent = nuevo ? textoOn : textoOff;
}

/* ---------------- Chat (DataChannel «chat») ---------------- */
function configurarChat(dc) {
  chatDC = dc;
  dc.onopen = () => { log('Canal de chat abierto (P2P)'); actualizarBotones(); actualizarPresencia(); };
  dc.onclose = () => {
    log('Canal de chat cerrado');
    if (pc && chatDC === dc) { alerta(`${peer} se desconectó`); terminarLlamada(false); }   // cierre inesperado
    actualizarPresencia();
  };
  dc.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.t === 'chat') addMensaje(peer || 'remoto', m.text, 'P2P', false);
  };
}

function enviarChat(texto) {
  if (chatDC && chatDC.readyState === 'open') {
    chatDC.send(JSON.stringify({ t: 'chat', text: texto }));
    addMensaje('Yo', texto, 'P2P', true);
    return;
  }
  const destino = $('target').value;
  if (!destino) { log('Elige un destinatario para escribirle', 'error'); return; }
  send({ type: 'chat', to: destino, text: texto });
  addMensaje('Yo → ' + destino, texto, 'servidor', true);
}

/* ---------------- Archivos (DataChannel «archivos») ---------------- */
async function sha256(buffer) {
  if (!(window.crypto && crypto.subtle)) throw new Error('crypto.subtle requiere un contexto seguro (localhost o HTTPS)');
  const h = await crypto.subtle.digest('SHA-256', buffer);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function tipoMedio(nombre, tipo) {
  const t = (tipo || '').split('/')[0];
  if (['image', 'audio', 'video'].includes(t)) return t;
  const ext = (nombre.split('.').pop() || '').toLowerCase();
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'].includes(ext)) return 'image';
  if (['mp3', 'wav', 'ogg', 'oga', 'm4a', 'aac', 'flac'].includes(ext)) return 'audio';
  if (['mp4', 'webm', 'ogv', 'mov', 'm4v'].includes(ext)) return 'video';
  return null;
}

function filaTransferencia(titulo, tamano) {
  const li = document.createElement('li');
  const t = document.createElement('div'); t.textContent = `${titulo} (${formatoTamano(tamano)})`;
  const barra = document.createElement('progress'); barra.max = 1; barra.value = 0;
  const estado = document.createElement('div'); estado.className = 'nota';
  li.append(t, barra, estado);
  $('transferencias').prepend(li);
  return {
    progreso: (x) => { barra.value = x; estado.textContent = `${Math.round(x * 100)} %`; },
    texto: (s) => { estado.textContent = s; },
    enlace: (url, nombre, tipo) => {
      const a = document.createElement('a'); a.href = url; a.download = nombre; a.textContent = `Descargar ${nombre}`;
      estado.replaceChildren(document.createTextNode('Recibido y verificado (SHA-256 correcto). '), a);
      const clase = tipoMedio(nombre, tipo);                       // reproducción en el receptor
      if (clase) {
        const el = document.createElement(clase === 'image' ? 'img' : clase);
        el.src = url;
        if (clase !== 'image') el.controls = true;
        el.className = 'previa';
        el.alt = nombre;
        li.appendChild(el);
      }
    },
    error: (s) => { barra.value = 0; estado.textContent = s; estado.style.color = 'var(--rojo)'; },
  };
}

function esperarBufferBajo(dc) {
  return new Promise((resolve, reject) => {
    const limpiar = () => { dc.removeEventListener('bufferedamountlow', ok); dc.removeEventListener('close', cerrado); };
    const ok = () => { limpiar(); resolve(); };
    const cerrado = () => { limpiar(); reject(new Error('El canal se cerró durante el envío')); };
    dc.addEventListener('bufferedamountlow', ok);
    dc.addEventListener('close', cerrado);
  });
}

async function enviarArchivo(file) {
  const dc = fileDC;
  if (!dc || dc.readyState !== 'open') { log('Necesitas una llamada activa para enviar archivos', 'error'); return; }
  if (file.size > MAX_FILE) { log(`El archivo supera el límite de ${formatoTamano(MAX_FILE)}`, 'error'); return; }
  const fila = filaTransferencia(`Enviando ${file.name}`, file.size);
  try {
    fila.texto('Calculando SHA-256…');
    const buf = await file.arrayBuffer();
    const hash = await sha256(buf);
    const total = Math.max(1, Math.ceil(buf.byteLength / CHUNK));
    const id = (crypto.randomUUID && crypto.randomUUID()) || String(Date.now());
    sending.set(id, fila);
    dc.bufferedAmountLowThreshold = LOW_WATER;
    dc.send(JSON.stringify({ t: 'meta', id, name: file.name, size: buf.byteLength, type: file.type, chunks: total, sha256: hash }));
    for (let i = 0; i < total; i++) {
      if (dc.bufferedAmount > HIGH_WATER) await esperarBufferBajo(dc);   // control de flujo
      dc.send(buf.slice(i * CHUNK, (i + 1) * CHUNK));
      if (i % 16 === 0 || i === total - 1) fila.progreso((i + 1) / total);
    }
    dc.send(JSON.stringify({ t: 'fin', id }));
    fila.texto('Enviado; esperando verificación del receptor…');
    log(`Archivo enviado: ${file.name} (${formatoTamano(file.size)}, ${total} fragmentos)`);
  } catch (e) {
    fila.error(`Error: ${e.message}`);
    log(`Error al enviar ${file.name}: ${e.message}`, 'error');
  }
}

function configurarArchivos(dc) {
  fileDC = dc;
  dc.binaryType = 'arraybuffer';
  dc.onopen = () => { log('Canal de archivos abierto'); actualizarBotones(); };
  dc.onclose = () => {
    log('Canal de archivos cerrado');
    if (incoming) { incoming.fila.error('Transferencia interrumpida: el otro extremo se desconectó'); alerta('Se interrumpió la recepción de un archivo'); incoming = null; }
    actualizarBotones();
  };
  dc.onmessage = (ev) => alRecibirArchivo(dc, ev.data);
}

async function alRecibirArchivo(dc, data) {
  if (typeof data !== 'string') {                        // fragmento binario
    if (!incoming) return;
    incoming.partes.push(data);
    incoming.bytes += data.byteLength;
    incoming.fila.progreso(incoming.bytes / incoming.meta.size);
    return;
  }
  const m = JSON.parse(data);
  if (m.t === 'meta') {
    incoming = { meta: m, partes: [], bytes: 0, fila: filaTransferencia(`Recibiendo ${m.name}`, m.size) };
    log(`Recibiendo ${m.name} (${formatoTamano(m.size)})`);
  } else if (m.t === 'fin') {
    const inc = incoming; incoming = null;
    if (!inc) return;
    const blob = new Blob(inc.partes, { type: inc.meta.type || 'application/octet-stream' });
    let ok = blob.size === inc.meta.size && inc.partes.length === inc.meta.chunks;
    if (ok) ok = (await sha256(await blob.arrayBuffer())) === inc.meta.sha256;
    if (dc.readyState === 'open') dc.send(JSON.stringify({ t: 'resultado', id: inc.meta.id, ok, name: inc.meta.name }));
    if (ok) {
      inc.fila.progreso(1);
      inc.fila.enlace(URL.createObjectURL(blob), inc.meta.name, inc.meta.type);
      log(`Archivo ${inc.meta.name} recibido y verificado`);
    } else {
      inc.fila.error('El archivo llegó dañado (tamaño o SHA-256 no coinciden); se descartó');
      log(`Archivo ${inc.meta.name} descartado: falló la verificación`, 'error');
    }
  } else if (m.t === 'resultado') {
    const fila = sending.get(m.id);
    sending.delete(m.id);
    if (fila) {
      if (m.ok) { fila.progreso(1); fila.texto('Entregado y verificado por el receptor ✓'); }
      else fila.error('El receptor reportó que el archivo llegó dañado');
    }
  }
}

/* ---------------- Eventos de la interfaz ---------------- */
$('form-login').addEventListener('submit', (e) => {
  e.preventDefault();
  const user = $('user').value.trim();
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(user)) { log('Usuario inválido: usa letras, números, _ o - (máx. 32)', 'error'); return; }
  conectar(user);
});
$('btn-actualizar').addEventListener('click', () => send({ type: 'list' }));
$('target').addEventListener('change', actualizarPresencia);
$('btn-llamar').addEventListener('click', () => llamar().catch((e) => { alerta(`Error al llamar: ${e.message}`); terminarLlamada(false); }));
$('btn-colgar').addEventListener('click', () => terminarLlamada(true));
$('btn-aceptar').addEventListener('click', () => aceptar().catch((e) => { alerta(`Error al aceptar: ${e.message}`); terminarLlamada(true); }));
$('btn-rechazar').addEventListener('click', rechazar);
$('btn-mic').addEventListener('click', () => alternar('audio', $('btn-mic'), 'Silenciar', 'Activar micrófono'));
$('btn-cam').addEventListener('click', () => alternar('video', $('btn-cam'), 'Apagar cámara', 'Encender cámara'));
$('form-chat').addEventListener('submit', (e) => {
  e.preventDefault();
  const t = $('texto').value.trim();
  if (!t) return;
  enviarChat(t);
  $('texto').value = '';
});
$('btn-archivo').addEventListener('click', () => {
  const f = $('archivo').files[0];
  if (!f) { log('Primero elige un archivo', 'error'); return; }
  enviarArchivo(f);
});

if (!window.isSecureContext) $('aviso-seguro').hidden = false;
actualizarBotones();
actualizarPresencia();
log('Interfaz lista. Escribe tu nombre y pulsa Conectar.');
