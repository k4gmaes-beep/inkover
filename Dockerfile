FROM node:22-slim
WORKDIR /app
COPY . .
RUN mkdir -p /data && chown node /data
ENV NODE_ENV=production DATABASE_PATH=/data/inkover.db
USER node
VOLUME /data
EXPOSE 3000
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
