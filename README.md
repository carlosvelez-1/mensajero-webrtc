# Mensajero WebRTC

Laboratorio de Sistemas Distribuidos - Universidad Tecnológica de Pereira.

Mensajero que corre en **dos nodos Docker** conectados entre sí. Dos usuarios, cada uno conectado a un nodo distinto,
pueden hacer una **videollamada** (audio y video en ambos sentidos), **chatear** y **enviar archivos** (de cualquier tipo,
con barra de progreso) desde una interfaz web sencilla.

## Autor
- Carlos Abiecer Velez Cardona

## Video de demostración
- ENLACE AL VIDEO (máximo 5 minutos)

## Requisitos
- Docker Desktop (o Docker Engine) con Docker Compose v2: `docker compose version`
- Un navegador moderno (Chrome, Edge o Firefox), con cámara y micrófono si se quiere probar la videollamada
- Puertos libres en el equipo: **3001** y **3002**

## Puertos
| Servicio | Puerto en el equipo | Puerto en el contenedor | Uso |
|---|---|---|---|
| nodo1 | 3001 | 8080 | interfaz web, WebSocket `/ws`, enlace `/peer`, `/health` |
| nodo2 | 3002 | 8080 | ídem |

Entre sí, los nodos usan el puerto interno 8080 y se encuentran por **nombre** (`nodo1`, `nodo2`), no por IP.
Si 3001 o 3002 están ocupados, cambia el número de la izquierda en `docker-compose.yml`.

## Cómo ejecutar
```bash
docker compose up --build
```
Deja esa terminal abierta: allí se ven los logs de ambos nodos.
En segundo plano: `docker compose up --build -d` y luego `docker compose logs -f`.
Para detener: `docker compose down`.

## Cómo usar la interfaz
1. Abre **http://localhost:3001** en una ventana del navegador (nodo1) y **http://localhost:3002** en otra (nodo2).
   Se debe usar `localhost`: la cámara y el micrófono solo funcionan en contextos seguros.
2. En cada una escribe un nombre distinto (por ejemplo `ana` y `bob`) y pulsa **Conectar**.
   La insignia superior muestra tu usuario y el nodo al que quedaste conectado.
3. Elige al otro usuario en la lista (pulsa **Actualizar** si no aparece). El indicador **Otro extremo** dice si está en línea.
4. **Chat:** escribe y pulsa Enviar. Antes de la llamada el mensaje viaja por los nodos (se ve «servidor»); durante la llamada, por el canal P2P (se ve «P2P»).
5. **Llamar:** quien llama pulsa **Llamar**; el otro ve una ventana con **Aceptar** o **Rechazar**.
   Durante la llamada están **Silenciar**, **Apagar cámara** y **Colgar**.
6. **Archivos:** con la llamada activa, elige un archivo y pulsa **Enviar archivo**. Se ve la barra de progreso en ambos extremos.
   El receptor lo puede **descargar**, y si es imagen, audio o video, **verlo o reproducirlo** en la misma página.
   Antes de entregarlo se verifica su integridad con SHA-256.

## Pruebas desde la consola (sin interfaz)
En PowerShell usa `curl.exe` (en Windows `curl` es otro comando):
```powershell
curl.exe http://localhost:3001/health
curl.exe http://localhost:3002/health
```
Debe aparecer `"peerConnected":true` en ambos.

Prueba automática entre los dos nodos (usa los nombres `nodo1` y `nodo2` dentro de la red de Docker):
```bash
docker compose exec nodo1 node prueba.js
```
Debe terminar con `TODO CORRECTO`.

Prueba manual con wscat (terminales distintas):
```bash
npx wscat -c ws://localhost:3001/ws
> {"type":"register","user":"ana"}
npx wscat -c ws://localhost:3002/ws
> {"type":"register","user":"bob"}
```
Desde la primera: `{"type":"chat","to":"bob","text":"Hola desde el nodo1"}`.
Bob lo recibe, ana recibe `{"type":"ack", ... "route":"peer"}`, y los logs de ambos nodos muestran el reenvío.

## Mensajes del protocolo (JSON por WebSocket)
| Mensaje del cliente | Respuesta |
|---|---|
| `{"type":"register","user":"ana"}` | `registered` o `error` (`USER_TAKEN`, `BAD_USER`...) |
| `{"type":"chat","to":"bob","text":"..."}` | `ack` (`route`: `local` o `peer`) o `error` (`USER_NOT_FOUND`, `TIMEOUT`) |
| `{"type":"signal","to":"bob","data":{"kind":"offer"\|"answer"\|"candidate"\|"reject"\|"hangup", ...}}` | igual que `chat`; es la señalización de WebRTC |
| `{"type":"list"}` | `users` con los usuarios de cada nodo |

## Estructura
```
.
├── Dockerfile              # imagen del nodo (Node.js 22 sobre Alpine)
├── docker-compose.yml      # nodo1, nodo2 y la red red-mensajero
├── server/
│   ├── server.js           # señalización, enlace entre nodos y servidor de la interfaz
│   ├── prueba.js           # prueba automática entre los dos nodos
│   └── package.json
├── client/                 # interfaz web (HTML + CSS + JavaScript puro)
│   ├── index.html
│   ├── style.css
│   └── app.js
└── docs/                   # informe, diagramas UML y documento final
```

## Documentación
- [Informe de investigación](docs/informe-investigacion.pdf)
- [Documento final: manual técnico, manual de usuario y explicación](docs/documento-final.pdf)
- [Diagramas UML (fuentes e imágenes)](docs/uml)
- [Bitácora](BITACORA.md)

## Problemas conocidos
- **Solo `localhost` o HTTPS.** Desde otro equipo de la red (`http://IP-del-anfitrión:3001`) el navegador bloquea la cámara y el micrófono. Haría falta un proxy HTTPS con certificado, que no está incluido.
- **Sin TURN.** Funciona en el mismo equipo o en la misma red local. Con equipos en redes distintas puede fallar; se puede probar con un STUN: `http://localhost:3001/?stun=stun:stun.l.google.com:19302`.
- **Una sola cámara para dos pestañas.** Si pruebas las dos ventanas en el mismo equipo y el navegador no comparte la cámara, la segunda continúa solo con audio (se avisa en pantalla). Usa Chrome, y auriculares para evitar eco.
- **Archivos en memoria.** El archivo se carga completo en memoria para calcular el SHA-256; el límite está fijado en 200 MiB.
- **Un archivo a la vez** por llamada y **una llamada a la vez** por usuario (si está ocupado, se rechaza automáticamente).
- Los nombres de usuario no tienen contraseña: es un laboratorio en red local.
