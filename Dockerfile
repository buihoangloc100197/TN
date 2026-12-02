# ==============================================================================
# ZOREN AI Video Localization Studio — Backend Cloud-Lite Dockerfile (Dokploy)
# ==============================================================================
# Toi uu rieng cho server chia se (AWS t3a.large 2 vCPU / 8 GB RAM / Dokploy):
#   - Image nhe (~500 MB), KHONG cai PyTorch / Demucs / ONNX / OpenCV / Whisper local
#   - Tu dong bat ZOREN_CLOUD_LITE=true, STORAGE_DRIVER=auto, CLOUDINARY_PURGE_LOCAL=true
#   - Gioi han RAM Node (512 MB), Upload (50 MB), Pool SQL (10), CPU FFmpeg (1 luong)
#   - Frontend Next.js tach rieng len Vercel
# ==============================================================================

# ---------- Stage 1: Build NestJS Backend ----------
FROM node:20-slim AS builder
WORKDIR /app/backend

COPY backend/package.json backend/package-lock.json ./
RUN npm ci

COPY backend/tsconfig.json ./
COPY backend/src ./src
RUN npm run build && npm prune --omit=dev

# ---------- Stage 2: Production Runtime (Node 20 + Python 3 Cloud Lite + FFmpeg) ----------
FROM node:20-slim AS runner
WORKDIR /app/backend

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-venv \
    python3-pip \
    ffmpeg \
    libsndfile1 \
    ca-certificates \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Cai Python Cloud Lite trong venv doc lap (~80 MB, khong dung torch/onnx/cv2)
COPY backend/requirements.cloud.txt /app/backend/requirements.cloud.txt
RUN python3 -m venv /opt/zoren-venv \
    && /opt/zoren-venv/bin/pip install --no-cache-dir --upgrade pip \
    && /opt/zoren-venv/bin/pip install --no-cache-dir -r /app/backend/requirements.cloud.txt

ENV PATH="/opt/zoren-venv/bin:${PATH}" \
    PYTHON_BIN="/opt/zoren-venv/bin/python" \
    NODE_ENV="production" \
    PORT="4000" \
    NODE_OPTIONS="--max-old-space-size=512" \
    ZOREN_CLOUD_LITE="true" \
    ZOREN_TRANSLATE_BATCH_SIZE="50" \
    GEMINI_TTS_ENABLED="0" \
    GROQ_ASR_MODEL="whisper-large-v3-turbo" \
    GROQ_CHAT_MODEL="llama-3.3-70b-versatile" \
    ZOREN_AI_MODELS_DIR="/tmp/zoren_models" \
    STORAGE_DRIVER="auto" \
    CLOUDINARY_PURGE_LOCAL="true" \
    MAX_UPLOAD_MB="50" \
    DB_POOL_MAX="10" \
    DB_POOL_MIN="1" \
    DB_ENCRYPT="true" \
    DB_TRUST_CERT="true"

# Copy NestJS compiled output + production dependencies + Python Cloud-Lite engine
COPY --from=builder /app/backend/package.json ./package.json
COPY --from=builder /app/backend/node_modules ./node_modules
COPY --from=builder /app/backend/dist ./dist
COPY backend/scripts/ai_media_processor.py ./scripts/ai_media_processor.py

RUN mkdir -p /app/backend/storage/uploads /app/backend/storage/outputs /tmp/zoren_models

EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS http://127.0.0.1:4000/api/v1/system/health || exit 1

CMD ["node", "dist/main.js"]
