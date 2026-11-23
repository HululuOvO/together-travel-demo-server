FROM node:22-slim

WORKDIR /app

# Copy application source (strictly filtered by .dockerignore)
COPY . .

# Build static rehearsal bundle into dist/
RUN npm run build:pages

# Fetch and verify official @fly-ai/flyai-cli@1.0.16 bundle from npm registry into default vendor/ path
RUN node -e "\
const crypto = require('node:crypto');\
const fs = require('node:fs');\
const path = require('node:path');\
const { execFileSync } = require('node:child_process');\
(async () => {\
  const metaRes = await fetch('https://registry.npmjs.org/@fly-ai%2Fflyai-cli/1.0.16', { headers: { Accept: 'application/json' }, redirect: 'error' });\
  if (!metaRes.ok) throw new Error('Failed to fetch package metadata: ' + metaRes.status);\
  const meta = await metaRes.json();\
  const binPath = String(meta.bin?.flyai || '').replace(/^\.\//, '');\
  if (meta.name !== '@fly-ai/flyai-cli' || meta.version !== '1.0.16' || binPath !== 'dist/flyai-bundle.cjs') throw new Error('Package metadata mismatch');\
  const tarball = String(meta.dist?.tarball || '');\
  const integrity = String(meta.dist?.integrity || '');\
  if (!tarball.startsWith('https://registry.npmjs.org/') || !integrity.startsWith('sha512-')) throw new Error('Invalid tarball or integrity');\
  const tarRes = await fetch(tarball, { redirect: 'error' });\
  if (!tarRes.ok) throw new Error('Failed to fetch tarball: ' + tarRes.status);\
  const tarBuf = Buffer.from(await tarRes.arrayBuffer());\
  const actual = 'sha512-' + crypto.createHash('sha512').update(tarBuf).digest('base64');\
  if (actual !== integrity) throw new Error('Tarball SHA-512 integrity mismatch');\
  fs.mkdirSync('/app/vendor', { recursive: true });\
  const bundleBuf = execFileSync('tar', ['-xzOf', '-', 'package/dist/flyai-bundle.cjs'], { input: tarBuf, maxBuffer: 10 * 1024 * 1024 });\
  fs.writeFileSync('/app/vendor/flyai-bundle.cjs', bundleBuf);\
  console.log('Verified and installed /app/vendor/flyai-bundle.cjs (' + bundleBuf.length + ' bytes)');\
})().catch(e => { console.error(e); process.exit(1); });"

RUN mkdir -p /data && chown -R node:node /app /data

USER node

ENV HOST=0.0.0.0 \
    PORT=4319 \
    GROUP_DATA_FILE=/data/groups-v4.json

EXPOSE 4319

CMD ["node", "server.mjs"]
