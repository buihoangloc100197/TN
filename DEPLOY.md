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
