FROM node:24-bookworm-slim
WORKDIR /workspace
COPY app/package*.json ./app/
WORKDIR /workspace/app
RUN npm ci --omit=dev
WORKDIR /workspace
COPY app/server ./app/server
COPY app/public/ui ./app/public/ui
COPY app/public/assets/fonts ./app/public/assets/fonts
COPY app/tests ./app/tests
COPY docs/openapi.json ./docs/openapi.json
WORKDIR /workspace/app
USER node
EXPOSE 3000
CMD ["npm", "run", "server"]
