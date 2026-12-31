FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js ./
COPY public ./public
ENV HOTE=0.0.0.0 PORT=8787 DONNEES=/donnees
RUN mkdir /donnees && chown node:node /donnees
USER node
VOLUME /donnees
EXPOSE 8787
CMD ["node", "server.js"]
