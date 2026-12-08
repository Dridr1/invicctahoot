# Inviccta Hoot: uma imagem só. O NestJS entrega a API, o Socket.IO e o build do React na porta 3000.
# O HTTPS fica no proxy do Coolify (Traefik).

# 1. Front-end. Imagem slim (glibc), não alpine: o Vite 8 traz binários nativos para glibc.
FROM node:26-slim AS client
WORKDIR /app/client
COPY client/package.json client/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY client/ ./
RUN npm run build

# 2. Servidor: compila o TypeScript e mantém só as dependências de produção.
FROM node:26-slim AS server
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY server/ ./
RUN npm run build && npm prune --omit=dev

# 3. Execução. O SQLite é o node:sqlite embutido no Node, sem dependência nativa.
FROM node:26-alpine
ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/data \
    CLIENT_DIR=/app/public \
    TZ=America/Sao_Paulo
WORKDIR /app
COPY server/package.json ./
COPY --from=server /app/server/node_modules ./node_modules
COPY --from=server /app/server/dist ./dist
COPY --from=client /app/client/dist ./public
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s \
  CMD wget -qO- http://127.0.0.1:3000/healthz || exit 1
CMD ["node", "dist/main.js"]
