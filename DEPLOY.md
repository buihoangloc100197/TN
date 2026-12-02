# Hướng Dẫn Triển Khai Máy Chủ Thật (Production Deployment Guide)

Tài liệu cấu hình kết nối nhanh cho hệ thống **ZOREN AI Video Localization** (Next.js Frontend + NestJS Backend + Python AI Worker + Microsoft SQL Server + Cloudinary).

---

## 1. Chuẩn bị 4 thành phần trên Cloud

1. **Cloud Storage (Cloudinary):**
   - Lấy `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`.
   - Khuyến nghị đặt `CLOUDINARY_MAX_VIDEO_MB=95` (gói Free giới hạn 100 MB/video) và `CLOUDINARY_PURGE_LOCAL=true` trên VPS ổ cứng nhỏ.
2. **Database (Microsoft SQL Server 2022 trên Cloud VPS hoặc Azure SQL Database):**
   - Tạo database `CSDL_SAAS_AI_DICH_THUAT_LONG_TIENG`.
   - Chạy toàn bộ script [Data/co-so-du-lieu-saas-ai.sql](Data/co-so-du-lieu-saas-ai.sql) (hoặc import file `.bacpac` xuất từ SSMS).
   - **Bắt buộc sau khi khởi tạo:** đăng ký tài khoản hoặc đổi ngay mật khẩu của tài khoản `admin`.
   - Với **Azure SQL**: bật `DB_ENCRYPT=true`, `DB_TRUST_CERT=false` và mở Firewall IP máy chủ Backend.
3. **Backend + Python AI Server (VPS Linux/Windows 24/24 — khuyến nghị >= 4 vCPU, 8–16 GB RAM hoặc có GPU):**
   - Copy `backend/.env.example` thành `backend/.env` và điền đầy đủ biến:
     - `NODE_ENV=production`
     - `BACKEND_PUBLIC_URL=https://api.your-domain.com`
     - `FRONTEND_ORIGIN=https://app.your-domain.com`
     - `SESSION_SECRET=<chuỗi ngẫu nhiên >= 32 ký tự>` *(ví dụ sinh bằng `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`)*.
     - `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DB_DATABASE`
     - `CLOUDINARY_*`, `GEMINI_API_KEY`, `PAYOS_*`, `GOOGLE_*`
     - `ZOREN_AI_MODELS_DIR=/opt/zoren_ai_models` *(thư mục chứa weights AI)*
   - Build & chạy bằng PM2:
     ```bash
     npm --prefix backend ci
     npm --prefix backend run build
     node backend/scripts/sync_cloudinary.js --ping
     pm2 start ecosystem.config.js --only zoren-backend
     ```
4. **Frontend Next.js (Vercel hoặc chung VPS với PM2):**
   - **Nếu deploy trên Vercel:** chọn Root Directory = `frontend`, thêm 2 biến môi trường:
     - `NEXT_PUBLIC_API_URL=https://api.your-domain.com/api/v1`
     - `NEXT_PUBLIC_GOOGLE_CLIENT_ID=<Google Client ID>`
   - **Nếu chạy chung VPS:** tạo `frontend/.env.local` từ `frontend/.env.example`, sau đó:
     ```bash
     npm --prefix frontend ci
     npm --prefix frontend run build
     pm2 start ecosystem.config.js --only zoren-frontend
     pm2 save
     ```

---

## 2. Reverse Proxy HTTPS & Kiểm tra sau triển khai

- Cấu hình Nginx / Caddy / Cloudflare Proxy trỏ HTTPS:
  - `https://app.your-domain.com` -> `http://127.0.0.1:3000`
  - `https://api.your-domain.com` -> `http://127.0.0.1:4000` *(bật WebSocket Upgrade cho `/socket.io` và `client_max_body_size 2048M` cho upload video lớn)*.
- Kiểm tra sức khỏe hệ thống:
  - `GET https://api.your-domain.com/api/v1/system/health` -> xác nhận `success: true`, `database` hoạt động và `cloudStorage.provider === "cloudinary"`.
- Cập nhật Redirect URI trên Google Cloud Console & Webhook URL trên PayOS Dashboard sang domain HTTPS thật.

---

## 3. Triển khai siêu nhẹ trên Dokploy (AWS t3a.large chia sẻ) + Vercel

Phù hợp khi dùng chung VPS AWS 2 vCPU / 8 GB RAM (Dokploy + SQL Server chung) mà **tuyệt đối không làm quá tải RAM/CPU/ổ cứng**:

1. **Frontend Next.js -> Vercel (miễn phí, tách khỏi AWS):**
   - Root Directory: `frontend`
   - Env: `NEXT_PUBLIC_API_URL=https://api-zoren.your-domain.com/api/v1`, `NEXT_PUBLIC_GOOGLE_CLIENT_ID=...`
2. **Database SQL Server chung (`ZorenB`):**
   - Chạy script [Data/co-so-du-lieu-saas-ai.sql](Data/co-so-du-lieu-saas-ai.sql) trên database `ZorenB`.
3. **Backend API -> Dokploy (tự build bằng `Dockerfile` ở thư mục gốc):**
   - `Dockerfile` đã cấu hình sẵn chế độ **Cloud Lite** (`backend/requirements.cloud.txt`, không cài PyTorch/Demucs/ONNX/OpenCV/Whisper local, image ~500 MB).
   - Biến môi trường bắt buộc trên Dokploy:
     ```env
     NODE_ENV=production
     PORT=4000
     NODE_OPTIONS=--max-old-space-size=512
     ZOREN_CLOUD_LITE=true
     STORAGE_DRIVER=auto
     CLOUDINARY_PURGE_LOCAL=true
     MAX_UPLOAD_MB=50
     DB_HOST=mssql
     DB_PORT=1433
     DB_DATABASE=ZorenB
     DB_USERNAME=<user>
     DB_PASSWORD=<password>
     DB_ENCRYPT=true
     DB_TRUST_CERT=true
     DB_POOL_MAX=10
     DB_POOL_MIN=1
     BACKEND_PUBLIC_URL=https://api-zoren.your-domain.com
     FRONTEND_ORIGIN=https://your-vercel-app.vercel.app
     SESSION_SECRET=<random-64-hex>
     # Bo dich xoay tua mien phi (dien >= 1 key, khuyen dung Groq + Cerebras + OpenRouter/NVIDIA)
     GROQ_API_KEY=<gsk_...>
     GROQ_ASR_MODEL=whisper-large-v3-turbo
     GROQ_CHAT_MODEL=llama-3.3-70b-versatile
     CEREBRAS_API_KEY=<optional_free_1M_tokens_day>
     OPENROUTER_API_KEY=<optional_free_deepseek_v3>
     NVIDIA_API_KEY=<optional_free_nvidia_nim>
     SAMBANOVA_API_KEY=<optional_free_sambanova>
     DEEPSEEK_API_KEY=<optional_deepseek_v3>
     GEMINI_API_KEY=<optional_fallback>
     ZOREN_TRANSLATE_BATCH_SIZE=50
     GEMINI_TTS_ENABLED=0
     CLOUDINARY_CLOUD_NAME=<cloud>
     CLOUDINARY_API_KEY=<key>
     CLOUDINARY_API_SECRET=<secret>
     ```
   - Khóa trần tài nguyên trên Dokploy (`Advanced -> Resources`): **Memory Limit = `1536 MB`**, **CPU Limit = `1.0`**.

---

## 4. Phương án Hybrid (GPU máy nhà qua Cloudflare Tunnel)

Nếu muốn giữ full sức mạnh AI local (Demucs, UVR-MDX, RapidOCR, F5-TTS, NVENC GPU) mà không tốn tiền thuê server GPU:
- **Frontend:** Vercel (`NEXT_PUBLIC_API_URL=https://api-zoren.your-domain.com/api/v1`)
- **Database:** SQL Server (`ZorenB`) trên AWS
- **Backend + Python GPU:** Chạy trực tiếp trên máy cá nhân có GPU (`ZOREN_CLOUD_LITE=false`) và nối ra domain HTTPS bằng **Cloudflare Tunnel** (`cloudflared tunnel`).

