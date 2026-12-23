FROM node:24-slim
ENV NODE_ENV=production PORT=8000 SIPAE_HOST=0.0.0.0
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js schema.sql seed.json catalog.json ./
COPY src ./src
COPY scripts/backup.js ./scripts/
COPY static ./static
EXPOSE 8000
# O Docker usa este HEALTHCHECK; no Azure App Service configure o Health check com o caminho /healthz.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8000)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server.js"]
