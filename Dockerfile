FROM node:22-slim

ENV NODE_ENV=production
WORKDIR /app

# No dependencies to install: the server uses only Node built-ins.
COPY package.json ./
COPY src ./src
COPY public ./public

USER node
EXPOSE 3000
CMD ["node", "src/server.mjs"]
