FROM node:20-alpine
WORKDIR /app

COPY package.json package-lock.json tsconfig.json ./
COPY src ./src
COPY config ./config
COPY data ./data
COPY docs ./docs

RUN npm ci && npm run build && cp config/tokens.example.json config/tokens.json

ENV LATTICE_HOME=/app
ENV PORT=8080
EXPOSE 8080

CMD ["node", "dist/http.js"]
