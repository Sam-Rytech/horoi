# Node 22 (Even SDK engines ^20 || >=22; node:sqlite built in)
FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV NODE_ENV=production NODE_NO_WARNINGS=1
EXPOSE 8080
CMD ["node", "--import", "tsx", "server/src/index.ts"]
