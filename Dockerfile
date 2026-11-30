# Imagen del nodo del Mensajero WebRTC (servidor de señalización)
FROM node:22-alpine

# Carpeta de trabajo dentro del contenedor
WORKDIR /app

# Primero solo package.json: Docker reutiliza esta capa si las dependencias no cambian
COPY server/package*.json ./
RUN npm install --omit=dev

# Luego el código del servidor
COPY server/ ./

# Interfaz web: la sirve el propio nodo en la ruta /
COPY client/ ./public/

# Valores por defecto (docker-compose.yml los sobrescribe por nodo)
ENV PORT=8080

# Documenta el puerto en que escucha el servidor (NO lo publica)
EXPOSE 8080

# El proceso no corre como root
USER node

# Docker consulta /health para saber si el nodo está sano
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://localhost:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
