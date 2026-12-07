FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY public ./public
ENV BOBINIER_DATA=/data PORT=7920
VOLUME /data
EXPOSE 7920
CMD ["node", "--no-warnings", "src/server.js"]
