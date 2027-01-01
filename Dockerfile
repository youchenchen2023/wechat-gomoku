FROM node:22-alpine

LABEL org.opencontainers.image.source="https://github.com/youchenchen2023/wechat-gomoku"
LABEL org.opencontainers.image.description="木韵五子棋：微信好友实时联机 H5"

WORKDIR /app

COPY package.json ./
COPY server ./server
COPY public ./public

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

CMD ["node", "server/index.js"]
