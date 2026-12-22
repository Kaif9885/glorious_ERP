FROM node:20-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY backend ./backend
COPY database ./database
COPY frontend ./frontend

ENV NODE_ENV=production
EXPOSE 8080

CMD ["node", "backend/server.js"]
