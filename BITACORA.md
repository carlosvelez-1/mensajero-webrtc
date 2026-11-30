\# Bitácora



\## 2026-11-18

\- \*\*Tiempo dedicado:\*\* 1 h

\- \*\*Qué se hizo:\*\* Estudié el enunciado, elegí Docker como plataforma, creé el repositorio en GitHub, lo cloné y preparé la estructura inicial

\- \*\*Problemas y soluciones:\*\* Al clonar, GitHub rechazó la autenticación porque ya no acepta contraseña. Lo resolví con las credenciales de Windows o con un Personal Access Token

\- \*\*Uso de IA:\*\* Claude, para proponer la estructura del repositorio y ayudarme con el Personal Access Token



\- \*\*Fecha:\*\* 22/11/2026

\- \*\*Tiempo dedicado:\*\* 3h

\- \*\*Actividades realizadas:\*\*

&#x20; - Incorporación del Dockerfile y docker-compose.yml.

&#x20; - Implementación del servidor de señalización WebSocket.

&#x20; - Configuración de dos nodos conectados mediante una red Docker.

&#x20; - Incorporación de pruebas automáticas de comunicación.

&#x20; - Organización de los diagramas UML y documentación del proyecto.

\- \*\*Problemas encontrados:\*\* Durante la organización de los archivos fue necesario ubicar y copiar la carpeta del servidor en el repositorio.

\- \*\*Solución:\*\* Se verificó la estructura del proyecto y se comprobó el funcionamiento de Docker y los servicios.

\- \*\*Uso de inteligencia artificial:\*\* Se utilizó ChatGPT como apoyo para organizar el repositorio.


\## FECHA 2026-11-25

\- \*\*Tiempo dedicado:\*\* 3 h

\- \*\*Qué se hizo:\*\* Redacté el informe de investigación (bloques A a G, con fuentes y diagramas UML) y preparé el primer avance sin interfaz: servidor de señalización, Dockerfile y docker-compose con dos nodos.

\- \*\*Uso de IA:\*\* Claude, para redactar borradores del informe.



\## FECHA 2026-11-26

\- \*\*Tiempo dedicado:\*\* 4 h

\- \*\*Qué se hizo:\*\* Agregué la interfaz web (login, lista de usuarios, chat, videollamada, silenciar y apagar cámara, envío de archivos con barra de progreso y verificación SHA-256). El nodo ahora sirve la interfaz.

\- \*\*Uso de IA:\*\* Claude, para generar un borrador de la interfaz.

## FECHA 2026-11-29

\- \*\*Tiempo dedicado:\*\* 4 h

\- \*\*Qué se hizo:\*\* Terminé de ejecutar en Docker Desktop los últimos detalles del proyecto completo con `docker compose up --build`. Probé los dos nodos, el chat, la llamada y el envío de archivos.

\- \*\*Problemas y soluciones:\*\* tuve unos problemas con la cámara de mi pc y después de revisarla por buen rato pude arreglarlo 

\- \*\*Uso de IA:\*\* Claude, para ayudarme a arreglar el tema de la cámara



\## 2026-11-30

\- \*\*Tiempo dedicado:\*\* 6 h

\- \*\*Qué se hizo:\*\* Elaboré el documento final (manual técnico, manual de usuario y explicación) con mis capturas, grabé el video de demostración y subí todo al repositorio. Hice la prueba de clonado limpio.

\- \*\*Problemas y soluciones:\*\* Mi rama local y la de GitHub se habían separado porque subí archivos desde el navegador (el commit "Implementa primer avance de la fase 2" contiene informe y código juntos) y desde la terminal. Lo resolví respaldando mi carpeta, alineando con `git reset --hard origin/main`, restaurando mis archivos y haciendo commits nuevos; no reescribí el historial remoto.

\- \*\*Uso de IA:\*\* Claude, para generar la plantilla del documento final y ayudarme con el problema que tuve con GitHub.

