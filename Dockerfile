FROM node:20-slim

ENV NODE_ENV=production
ENV PORT=10000

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src

EXPOSE 10000

CMD ["npm", "start"]
