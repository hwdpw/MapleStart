FROM node:20-alpine
WORKDIR /app
ARG NPM_REGISTRY=https://registry.npmmirror.com
COPY package.json package-lock.json ./
RUN npm config set registry "$NPM_REGISTRY" && npm ci --omit=dev
COPY src ./src
COPY public ./public
COPY admin ./admin
COPY scripts ./scripts
RUN mkdir -p /app/uploads && chown node:node /app/uploads
ENV NODE_ENV=production
USER node
EXPOSE 3210
CMD ["node", "src/index.js"]
