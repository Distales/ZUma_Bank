FROM node:24-bookworm-slim AS frontend
WORKDIR /workspace/app
COPY app/package*.json ./
RUN npm ci --include=dev
COPY app/index.html app/vite.config.js ./
COPY app/src ./src
COPY app/shared ./shared
COPY app/public ./public
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim
WORKDIR /workspace
COPY app/package*.json ./app/
COPY --from=frontend /workspace/app/dist ./app/dist
COPY --from=frontend /workspace/app/node_modules ./app/node_modules
COPY app/server ./app/server
COPY app/shared ./app/shared
COPY docs/openapi.json ./docs/openapi.json
WORKDIR /workspace/app
USER node
EXPOSE 3000
CMD ["npm", "run", "server"]
