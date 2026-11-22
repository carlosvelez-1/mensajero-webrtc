\# Mensajero WebRTC



Proyecto académico de la asignatura Sistemas Distribuidos de la Universidad Tecnológica de Pereira (UTP).



\## Descripción



Aplicación de mensajería distribuida basada en WebRTC, desplegada mediante contenedores Docker. El proyecto utiliza dos nodos que se comunican mediante WebSocket para intercambiar mensajes y señalización.



\## Tecnologías utilizadas



\- Node.js 22.

\- Docker y Docker Compose.

\- WebSocket mediante la biblioteca `ws`.

\- WebRTC para la comunicación entre pares.

\- Red Docker personalizada para la comunicación entre nodos.



\## Requisitos



\- Docker Desktop instalado y en ejecución.

\- Docker Compose disponible desde PowerShell.



\## Ejecución



Desde la carpeta raíz del proyecto, ejecutar:



```powershell

docker compose up --build

```



Este comando construye las imágenes y levanta los dos nodos.



Para detener los contenedores:



```powershell

docker compose down

```



\## Pruebas de comunicación



Con los contenedores en ejecución, abrir otra terminal en la carpeta del proyecto y ejecutar:



```powershell

docker compose exec nodo1 node prueba.js

```



Este script realiza pruebas de comunicación entre los nodos y verifica el intercambio de mensajes y el manejo de usuarios no encontrados.



\## Verificación de los servicios



Se puede comprobar el estado de los contenedores mediante:



```powershell

docker compose ps

```



También se pueden consultar los registros con:



```powershell

docker compose logs -f

```



\## Documentación



\- `docs/informe-investigacion.pdf`: informe de investigación de la fase 1.

\- `docs/uml/`: diagramas UML y sus archivos fuente.

\- `BITACORA.md`: registro de las sesiones de trabajo.



\## Estado del proyecto



\- Fase 1: investigación y diseño.

\- Fase 2: primer avance de implementación, despliegue de dos nodos y pruebas de comunicación.

\- Fase 3: interfaz web, videollamadas y transferencia de archivos.



