FROM node:24-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates ffmpeg python3 \
 && rm -rf /var/lib/apt/lists/*
# Pinned and checked, because it runs with your Instagram cookies. When Instagram downloads break, put a
# newer release here (https://github.com/yt-dlp/yt-dlp/releases) with its checksum from SHA2-256SUMS.
ADD --checksum=sha256:64dc23fcd1838b1c085d20b4e60c63add7d8847f93348f58f28dc91ddf9a07cf --chmod=755 \
  https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/yt-dlp /usr/local/bin/yt-dlp

WORKDIR /app
COPY package.json package-lock.json ./
# Transcription runs on the CPU, so skip the large GPU download.
ENV ONNXRUNTIME_NODE_INSTALL=skip
RUN npm ci --omit=dev && npm cache clean --force
COPY server.js ./
COPY lib ./lib
COPY public ./public
# Offered for download on the Extension page.
COPY extension ./extension
RUN python3 -m zipfile -c extension.zip extension/

RUN mkdir /data /updates && chown node:node /data /updates
USER node
ENV DATA_DIR=/data UPDATE_DIR=/updates PORT=8080 NODE_ENV=production
VOLUME /data
EXPOSE 8080 8443
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server.js"]
