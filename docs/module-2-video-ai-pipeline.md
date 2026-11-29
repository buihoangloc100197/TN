# ĐẶC TẢ THIẾT KẾ HỆ THỐNG - MODULE 2: XỬ LÝ VIDEO VÀ PIPELINE AI
## (VIDEO PROCESSING & AI PIPELINE MODULE SPECIFICATION)

---

### THÔNG TIN DỰ ÁN VÀ TÀI LIỆU
* **Đề tài tốt nghiệp:** *Phát triển hệ thống SaaS All-in-one tự động hóa dịch thuật, nhân bản giọng nói và khớp khẩu hình miệng bằng AI cho nhà sáng tạo nội dung số toàn cầu*
* **Sinh viên thực hiện:** Bùi Hoàng Lộc
* **Mã sinh viên / Lớp:** 25CT401
* **Đơn vị đào tạo:** Khoa Công nghệ Thông tin – Trường Đại học Lạc Hồng (LHU)
* **Phân hệ phụ trách:** Module 2 – Xử lý Video và Pipeline AI (Video Processing & AI Pipeline)
* **Phiên bản tài liệu:** v1.0.0
* **Công nghệ tích hợp:** Microsoft SQL Server (SSMS), Redis & BullMQ, Cloud Storage (S3-Compatible), OpenAI Whisper, NMT Translation, Neural Voice Cloning, Lip-sync AI Model

---

## 1. TỔNG QUAN PHÂN HỆ (MODULE OVERVIEW)

Module Xử lý Video và Pipeline AI (Video Processing & AI Pipeline Module) là trái tim công nghệ và giá trị cốt lõi của toàn bộ giải pháp SaaS All-in-one. 
Do các tác vụ AI (Speech-to-Text, Neural Machine Translation, Zero-shot Voice Cloning, Generative Lip-sync Video Synthesis) tiêu tốn tài nguyên tính toán phần cứng cực lớn (GPU/VRAM) và thời gian xử lý kéo dài từ vài phút đến hàng chục phút tùy vào thời lượng video, hệ thống **bắt buộc phải áp dụng kiến trúc hướng sự kiện bất đồng bộ (Asynchronous Event-driven Architecture)** kết hợp hàng đợi phân tán (Redis/BullMQ) nhằm triệt tiêu hoàn toàn nguy cơ nghẽn máy chủ (Server Freezing / Connection Timeout).

```
[ Khách hàng ] 
      │ (1. Direct Upload via Presigned URL)
      ▼
[ Cloud Storage (S3 / R2) ] 
      ▲
      │ (Read / Write Assets)
      │
[ Backend API ] ──(2. Check Quota & Push Job)──► [ Redis / BullMQ ]
      │                                                │
      │                                       (3. Pull Job Task)
      │                                                ▼
      │                                      [ AI Pipeline Worker ]
      │                                      ┌───────────────────────┐
      │                                      │ (1) OpenAI Whisper    │
      │                                      │ (2) Neural Translation│
      │                                      │ (3) Voice Cloning     │
      │                                      │ (4) Lip-sync AI       │
      │                                      └───────────────────────┘
      │                                                │
      ▼                                                ▼
[ MS SQL Server ] ◄──(4. Update Progress & Sync)───────┘
      ▲
      │ (5. Real-time Progress Notification via WebSocket)
      ▼
[ Khách hàng (Progress Bar & Live Preview Player) ]
```

---

## 2. DANH MỤC TÁC NHÂN (ACTORS & PERMISSIONS)

Tuân thủ chính xác các Actor đã được quy hoạch cho phân hệ:

| STT | Actor | Phân loại | Mô tả vai trò & Trách nhiệm |
| :---: | :--- | :--- | :--- |
| 1 | **Khách hàng (Customer)** | End-User (Người dùng cuối) | Nhà sáng tạo nội dung trực tiếp tải video lên, cấu hình ngôn ngữ nguồn/đích, kích hoạt tác vụ dịch thuật và lồng tiếng AI, theo dõi tiến độ thời gian thực trên thanh Progress Bar, sau đó xem trước và tải video hoàn thiện về máy. |
| 2 | **Hệ thống Hàng đợi & Xử lý Bất đồng bộ (Queue Worker)** | Background Autonomous Agent (Tiến trình máy) | Cụm dịch vụ nền xử lý hàng đợi (Redis/BullMQ kết hợp GPU Compute Nodes). Tác nhân này hoạt động ngầm, tiêu thụ các Job trong queue, điều phối lần lượt 4 mắt xích AI nặng, cập nhật trạng thái tiến trình và ghi nhận kết quả. |

---

## 3. ĐẶC TẢ CHI TIẾT CÁC CHỨC NĂNG (FUNCTIONAL REQUIREMENTS - SRS)

### 3.1. Chức năng 1: Tải lên video nguồn (Video Upload & Storage Integration)

#### A. Mô tả chi tiết (Nguyên văn nghiệp vụ)
> Cho phép khách hàng tải tệp video định dạng MP4, MOV lên hệ thống thông qua Presigned URL kết nối trực tiếp với Cloud Storage an toàn, đồng thời hiển thị tiến trình tải lên.

#### B. Thông tin định danh & Phân loại
* **Mã chức năng:** `PIPE-UC-01`
* **Tên chức năng:** Tải lên video nguồn (Video Upload & Storage Integration)
* **Actor sử dụng:** Khách hàng (Customer)

#### C. Điều kiện tiên quyết (Pre-conditions)
* Khách hàng đã đăng nhập tài khoản hợp lệ trên hệ thống.
* Tệp video nguồn thuộc định dạng được hỗ trợ: `.mp4`, `.mov`. Kích thước tệp không vượt quá giới hạn tối đa cho phép (ví dụ: tối đa 2GB/video).

#### D. Luồng sự kiện chính (Main Flow)
1. Khách hàng nhấp vào vùng tải lên hoặc kéo-thả tệp video vào màn hình tạo dự án mới.
2. Trình duyệt client đọc metadata của tệp video: tên tệp, dung lượng (bytes), định dạng MIME (`video/mp4`, `video/quicktime`), và thời lượng video (duration in seconds) thông qua HTML5 Video Element.
3. Client gửi request xin cấp quyền tải lên tới Backend API: `POST /api/v1/videos/presigned-upload-url` kèm theo tên file, định dạng và kích thước.
4. Backend kiểm tra tính hợp lệ của định dạng và dung lượng. Sau đó, Backend gọi Cloud Storage SDK để sinh một **Presigned Upload URL** (có chữ ký bảo mật HMAC, thời hạn hiệu lực giới hạn trong 15 phút) trỏ trực tiếp đến Bucket lưu trữ bảo mật (S3/Cloudflare R2/GCS).
5. Đồng thời, Backend thực thi Stored Procedure `sp_CreateVideoProject` trên Microsoft SQL Server để tạo bản ghi dự án mới với trạng thái `Status = 'UPLOAD_PENDING'`.
6. Client nhận Presigned URL và thực hiện đẩy dữ liệu nhị phân (Binary Stream) của file video **trực tiếp từ trình duyệt lên Cloud Storage** thông qua phương thức `PUT`. (Không truyền tải qua máy chủ Backend trung gian, giúp tiết kiệm tuyệt đối băng thông của Backend).
7. Trong suốt quá trình truyền dữ liệu, Client sử dụng sự kiện `onUploadProgress` của XMLHttpRequest / Fetch Axios để tính toán và cập nhật phần trăm tải lên (% Uploaded) trên thanh tiến trình cho khách hàng quan sát trực quan.
8. Sau khi tải lên thành công 100%, Client gửi tín hiệu xác nhận: `POST /api/v1/videos/{videoId}/upload-complete`.
9. Backend xác minh sự tồn tại của tệp trên Cloud Storage, cập nhật trạng thái video trong SQL Server thành `Status = 'READY_TO_PROCESS'`, và trích xuất độ dài video chính xác (ví dụ thông qua FFprobe).

---

### 3.2. Chức năng 2: Cấu hình và Khởi chạy Tác vụ AI (AI Pipeline Configuration & Job Dispatch)

#### A. Mô tả chi tiết (Nguyên văn nghiệp vụ)
> Cho phép khách hàng lựa chọn ngôn ngữ nguồn và ngôn ngữ đích (Anh, Nhật, Hàn,...). Hệ thống kiểm tra số dư hạn mức (Quota/phút xử lý) của tài khoản; nếu đủ, khách hàng bấm "Bắt đầu xử lý" và hệ thống sẽ đẩy Job vào hàng đợi (Redis/BullMQ).

#### B. Thông tin định danh & Phân loại
* **Mã chức năng:** `PIPE-UC-02`
* **Tên chức năng:** Cấu hình và Khởi chạy Tác vụ AI (AI Pipeline Configuration & Job Dispatch)
* **Actor sử dụng:** Khách hàng (Customer)

#### C. Điều kiện tiên quyết (Pre-conditions)
* Video nguồn đã tải lên thành công và ở trạng thái `READY_TO_PROCESS`.
* Khách hàng sở hữu số dư Quota (thời lượng phút xử lý khả dụng) lớn hơn hoặc bằng thời lượng của video cần xử lý.

#### D. Luồng sự kiện chính (Main Flow)
1. Khách hàng lựa chọn các tham số cấu hình trên giao diện Studio:
   * **Ngôn ngữ nguồn (Source Language):** Tự động nhận diện (Auto-detect), Tiếng Việt, Tiếng Anh, v.v.
   * **Ngôn ngữ đích (Target Language):** Tiếng Anh (en), Tiếng Nhật (ja), Tiếng Hàn (ko), Tiếng Trung (zh), Tiếng Pháp (fr), v.v.
   * **Tùy chọn nâng cao:** Giữ nguyên sắc thái giọng nói (Preserve Emotional Tone), Tự động khớp khẩu hình miệng (Enable Neural Lip-sync).
2. Hệ thống hiển thị tóm tắt thời lượng video cần xử lý (ví dụ: Video dài 3 phút 20 giây làm tròn thành 4 phút Quota) và số dư phút hiện có trong tài khoản.
3. Khách hàng bấm nút **"Bắt đầu xử lý" (Start Localization)**.
4. Client gửi request: `POST /api/v1/videos/{videoId}/dispatch-job` chứa các tham số cấu hình pipeline.
5. Backend gọi Stored Procedure `sp_CheckAndDeductQuotaForJob` trên Microsoft SQL Server:
   * Stored Procedure kiểm tra số dư Quota khả dụng của khách hàng trong bảng `UserQuotas`.
   * **Trường hợp đủ Quota:** Stored Procedure tạm khóa (hoặc khấu trừ an toàn) số phút xử lý tương ứng trong một Transaction để tránh trừ âm; cập nhật trạng thái video sang `QUEUED`.
6. Backend đóng gói thông tin tác vụ thành một Job Payload chuẩn hóa:
   ```json
   {
     "jobId": "job_948f2190-620e-40bc",
     "videoId": "vid_302a",
     "userId": "usr_1001",
     "sourceLang": "vi",
     "targetLang": "en",
     "requiredMinutes": 4,
     "videoStorageKey": "raw-videos/user_1001/vid_302a.mp4"
   }
   ```
7. Backend đẩy Job này vào hàng đợi ưu tiên cao trong **Redis / BullMQ** (`bull:ai-video-queue`).
8. Backend trả về phản hồi `202 Accepted` thông báo tác vụ đã được tiếp nhận vào hàng đợi. Khách hàng lập tức được chuyển sang màn hình theo dõi tiến trình trực quan.

#### E. Luồng ngoại lệ (Hết hạn mức Quota)
* Tại bước 5, nếu Stored Procedure phát hiện số phút Quota khả dụng nhỏ hơn thời lượng video yêu cầu:
  * SQL Server từ chối giao dịch, trả về mã trạng thái `INSUFFICIENT_QUOTA`.
  * Backend gửi phản hồi `402 Payment Required` hoặc `400 Bad Request` kèm thông báo: *"Hạn mức tài khoản không đủ để xử lý video này (Yêu cầu: X phút, Hiện có: Y phút). Vui lòng nạp thêm hạn mức để tiếp tục."*
  * Giao diện hiển thị nút CTA điều hướng sang Module 3: Mua gói cước / Nạp phút.

---

### 3.3. Chức năng 3: Điều phối hàng đợi tác vụ AI (Asynchronous Job Queue Worker)

#### A. Mô tả chi tiết (Nguyên văn nghiệp vụ)
> Hệ thống xử lý nền (Background Worker) lần lượt thực hiện các bước trong chuỗi AI: (1) Bóc băng giọng nói với mô hình OpenAI Whisper, (2) Dịch văn bản, (3) Nhân bản giọng nói (Voice Cloning giữ nguyên sắc thái), và (4) Khớp khẩu hình miệng (Lip-sync AI).

#### B. Thông tin định danh & Phân loại
* **Mã chức năng:** `PIPE-UC-03`
* **Tên chức năng:** Điều phối hàng đợi tác vụ AI (Asynchronous Job Queue Worker)
* **Actor sử dụng:** Hệ thống Hàng đợi & Xử lý Bất đồng bộ (Queue Worker)

#### C. Quy trình thực thi tuần tự của 4 mắt xích AI (The 4-Stage AI Pipeline)

Cụm Background Worker nhận Job từ Redis/BullMQ, tải video nguồn từ Cloud Storage vào vùng đệm tạm thời (Scratch Storage) của GPU Node và điều phối thực thi tuần tự:

```
+─────────────────────────────────────────────────────────────────────────────+
|                     BACKGROUND AI WORKER EXECUTION PIPELINE                 |
+─────────────────────────────────────────────────────────────────────────────+
|                                                                             |
|  [ Stage 1: Bóc băng giọng nói (OpenAI Whisper) ]                           |
|  ├─ Tách luồng Audio track gốc (16kHz WAV mono) từ video bằng FFmpeg.       |
|  ├─ Nạp mô hình OpenAI Whisper (Large-v3) để nhận diện ngôn ngữ và giọng nói|
|  └─ Xuất file Transcript định dạng JSON kèm Timecode chính xác đến từng từ  |
|     (Word-level timestamps: start_time, end_time, text, confidence).        |
|                                                                             |
|  [ Stage 2: Dịch văn bản (Context-Aware Neural Machine Translation) ]       |
|  ├─ Phân đoạn câu (Sentence Boundary Detection) dựa trên dấu câu và nhịp thở|
|  ├─ Chuyển đổi ngữ nghĩa sang ngôn ngữ đích (Anh, Nhật, Hàn,...)            |
|  └─ Tự động căn chỉnh độ dài ký tự (Syllable constraint) để khớp thời lượng |
|     âm thanh gốc, hạn chế lệch nhịp khi phát biểu.                          |
|                                                                             |
|  [ Stage 3: Nhân bản giọng nói (Voice Cloning giữ nguyên sắc thái) ]        |
|  ├─ Trích xuất Audio Reference của người nói gốc để lấy Voice Embedding     |
|     (Âm sắc, cao độ, ngữ điệu, giới tính, cảm xúc đặc trưng).              |
|  ├─ Tổng hợp âm thanh bằng Neural Zero-Shot Voice Cloning TTS.              |
|  └─ Đồng bộ hóa tốc độ phát (Time-stretch / Pitch preservation) để file     |
|     lồng tiếng mới khớp hoàn toàn với các mốc thời gian (Timecode).          |
|                                                                             |
|  [ Stage 4: Khớp khẩu hình miệng (Lip-sync AI) ]                            |
|  ├─ Trích xuất chuỗi khung hình video (Face Detection & Landmarks).         |
|  ├─ Nạp mô hình Generative Lip-sync (Wav2Lip / MuseTalk / LivePortrait).    |
|  ├─ Tái tạo chuyển động môi của người nói theo từng âm vị (Phoneme) của     |
|     file lồng tiếng mới, khử hiện tượng mờ nhòe bằng Face Super-Resolution. |
|  └─ Render và ghép luồng Audio mới cùng Video đã khớp khẩu hình thành tệp    |
|     video thành phẩm chuẩn H.264/AAC MP4 bằng FFmpeg.                       |
+─────────────────────────────────────────────────────────────────────────────+
```

1. **Sau khi hoàn thành:** 
   * Worker đẩy tệp video thành phẩm lên Cloud Storage (`localized-videos/{videoId}.mp4`).
   * Worker gọi Stored Procedure `sp_CompleteVideoJob` cập nhật trạng thái `COMPLETED` trong CSDL SQL Server và lưu trữ đường dẫn Cloud Storage URL.
   * Dọn dẹp tệp tạm thời trên GPU Worker để giải phóng ổ cứng.
2. **Xử lý sự cố lỗi (Worker Failure / Retry):**
   * Nếu có lỗi phát sinh tại bất kỳ stage nào (ví dụ GPU Out of Memory): BullMQ áp dụng chính sách Exponential Backoff Retry (thử lại tối đa 3 lần).
   * Nếu thất bại hoàn toàn: Đánh dấu `FAILED`, gọi Stored Procedure hoàn trả lại Quota phút cho khách hàng để đảm bảo quyền lợi.

---

### 3.4. Chức năng 4: Theo dõi tiến trình thời gian thực (Real-time Progress Tracking)

#### A. Mô tả chi tiết (Nguyên văn nghiệp vụ)
> Cập nhật liên tục trạng thái và phần trăm tiến độ xử lý của video qua từng giai đoạn của pipeline AI để hiển thị trực quan dạng Progress Bar trên giao diện của khách hàng.

#### B. Thông tin định danh & Phân loại
* **Mã chức năng:** `PIPE-UC-04`
* **Tên chức năng:** Theo dõi tiến trình thời gian thực (Real-time Progress Tracking)
* **Actor sử dụng:** Khách hàng (Customer)

#### C. Điều kiện tiên quyết (Pre-conditions)
* Khách hàng đã khởi chạy tác vụ AI cho video và đang mở trang chi tiết dự án.

#### D. Luồng sự kiện chính (Main Flow)
1. Khi khách hàng mở trang theo dõi, Client thiết lập kết nối hai chiều thời gian thực với hệ thống thông qua giao thức **WebSocket** (`ws://.../api/v1/ws/progress?videoId=...`) hoặc **Server-Sent Events (SSE)**.
2. Trong quá trình Background Worker xử lý, tại mỗi bước chuyển giao giai đoạn và từng mốc phần trăm, Worker gửi sự kiện tiến độ vào Redis Pub/Sub:
   * **Stage 1 (OpenAI Whisper):** Tiến trình từ `0% -> 25%` (Mô tả: *"Đang bóc băng giọng nói và trích xuất mốc thời gian..."*).
   * **Stage 2 (Dịch thuật ngữ cảnh):** Tiến trình từ `26% -> 45%` (Mô tả: *"Đang dịch văn bản và tối ưu nhịp điệu phát biểu..."*).
   * **Stage 3 (Nhân bản giọng nói):** Tiến trình từ `46% -> 70%` (Mô tả: *"Đang nhân bản âm sắc giọng nói và tổng hợp audio lồng tiếng..."*).
   * **Stage 4 (Khớp khẩu hình Lip-sync):** Tiến trình từ `71% -> 99%` (Mô tả: *"Đang xử lý khớp khẩu hình miệng bằng Generative AI..."*).
   * **Hoàn tất:** Tiến trình đạt `100%` (Mô tả: *"Tác vụ hoàn tất! Video sẵn sàng để xem trước."*).
3. WebSocket Server lắng nghe từ Redis Pub/Sub và lập tức đẩy gói tin JSON tới đúng Client session của khách hàng:
   ```json
   {
     "videoId": "vid_302a",
     "currentStage": "LIP_SYNC",
     "stageIndex": 4,
     "totalStages": 4,
     "progressPercent": 85,
     "stageDescription": "Đang tái tạo cử động môi theo âm vị ngôn ngữ mới..."
   }
   ```
4. Giao diện Client cập nhật động chiều rộng của thanh `Progress Bar`, hiển thị badge bước tương ứng kèm hiệu ứng động (Wave animation) và thời gian ước lượng còn lại (ETA).
5. Khi tiến trình chạm `100%`, giao diện phát âm thanh thông báo ngắn, tự động mở khóa khung phát video (Preview Player).

---

### 3.5. Chức năng 5: Xem trước và Tải xuống video thành phẩm (Video Preview & Download)

#### A. Mô tả chi tiết (Nguyên văn nghiệp vụ)
> Cung cấp trình phát video trực tiếp trên trình duyệt để kiểm tra kết quả, kèm theo nút tải xuống tệp video hoàn chỉnh đã bản địa hóa về thiết bị.

#### B. Thông tin định danh & Phân loại
* **Mã chức năng:** `PIPE-UC-05`
* **Tên chức năng:** Xem trước và Tải xuống video thành phẩm (Video Preview & Download)
* **Actor sử dụng:** Khách hàng (Customer)

#### C. Điều kiện tiên quyết (Pre-conditions)
* Video đã hoàn thành toàn bộ chuỗi AI Pipeline (`Status = 'COMPLETED'`).

#### D. Luồng sự kiện chính (Main Flow)

##### Nghiệp vụ 1: Xem trước video (Video Preview Player)
1. Giao diện Client nhúng trình phát video HTML5 chuyên nghiệp (Custom Video Player) hỗ trợ phát video phân giải cao (1080p/4K) thông qua đường dẫn CDN Streaming an toàn.
2. Trình phát hỗ trợ các tính năng:
   * Chế độ phát song song so sánh (Side-by-Side Comparison): Xem đồng thời Video gốc vs Video đã bản địa hóa khẩu hình để kiểm chứng chất lượng.
   * Chuyển đổi bật/tắt hiển thị phụ đề dịch ngữ (Subtitles / Captions).
   * Điều chỉnh âm lượng, tốc độ phát (0.5x, 1x, 1.5x, 2x), phóng toàn màn hình.

##### Nghiệp vụ 2: Tải xuống video thành phẩm (Video Download)
1. Khách hàng nhấp vào nút **"Tải video hoàn chỉnh (.MP4)"**.
2. Client gửi request: `GET /api/v1/videos/{videoId}/download-url`.
3. Backend kiểm tra quyền sở hữu của user đối với video trong CSDL SQL Server.
4. Backend sinh một **Presigned Download URL** có gắn Header `Content-Disposition: attachment; filename="localized_video.mp4"` từ Cloud Storage CDN.
5. Client tự động kích hoạt tải tệp về máy tính hoặc thiết bị di động của khách hàng với băng thông tối đa nhờ mạng lưới CDN toàn cầu.

---

## 4. THIẾT KẾ CƠ SỞ DỮ LIỆU MICROSOFT SQL SERVER (T-SQL DDL & STORED PROCEDURES)

### 4.1. Cấu trúc Bảng dữ liệu Dự án và Tác vụ Video (Table Schemas)

```sql
USE [SaaS_AI_Localization_DB];
GO

-- 1. BẢNG DỰ ÁN VIDEO (VideoProjects)
IF OBJECT_ID(N'dbo.VideoProjects', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.VideoProjects (
        VideoId UNIQUEIDENTIFIER NOT NULL DEFAULT NEWID(),
        UserId UNIQUEIDENTIFIER NOT NULL,
        Title NVARCHAR(255) NOT NULL,
        SourceVideoStorageKey NVARCHAR(500) NULL,
        SourceVideoDurationSeconds INT NOT NULL DEFAULT 0,
        SourceVideoFormat NVARCHAR(10) NOT NULL, -- MP4, MOV
        SourceLanguage NVARCHAR(10) NULL,        -- 'vi', 'en', 'auto'
        TargetLanguage NVARCHAR(10) NULL,        -- 'en', 'ja', 'ko', 'zh', ...
        Status NVARCHAR(30) NOT NULL DEFAULT 'UPLOAD_PENDING'
            CONSTRAINT CK_VideoProjects_Status CHECK (Status IN (
                'UPLOAD_PENDING', 'READY_TO_PROCESS', 'QUEUED', 
                'PROCESSING', 'COMPLETED', 'FAILED'
            )),
        CurrentStage NVARCHAR(50) NULL,          -- 'WHISPER', 'TRANSLATE', 'VOICE_CLONE', 'LIP_SYNC'
        ProgressPercent INT NOT NULL DEFAULT 0,  -- 0 -> 100
        OutputVideoStorageKey NVARCHAR(500) NULL,
        ErrorMessage NVARCHAR(MAX) NULL,
        CreatedAt DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        UpdatedAt DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT PK_VideoProjects PRIMARY KEY CLUSTERED (VideoId),
        CONSTRAINT FK_VideoProjects_Users FOREIGN KEY (UserId) REFERENCES dbo.Users(UserId)
    );

    CREATE NONCLUSTERED INDEX IX_VideoProjects_UserId_Status ON dbo.VideoProjects (UserId, Status);
END
GO

-- 2. BẢNG THEO DÕI CÁC BƯỚC PIPELINE (VideoPipelineLogs)
IF OBJECT_ID(N'dbo.VideoPipelineLogs', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.VideoPipelineLogs (
        LogId BIGINT IDENTITY(1,1) NOT NULL,
        VideoId UNIQUEIDENTIFIER NOT NULL,
        StageName NVARCHAR(50) NOT NULL,
        ExecutionTimeSeconds INT NULL,
        StageStatus NVARCHAR(20) NOT NULL, -- 'RUNNING', 'SUCCESS', 'FAILED'
        LogDetail NVARCHAR(MAX) NULL,
        CreatedAt DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT PK_VideoPipelineLogs PRIMARY KEY CLUSTERED (LogId),
        CONSTRAINT FK_VideoPipelineLogs_VideoProjects FOREIGN KEY (VideoId) REFERENCES dbo.VideoProjects(VideoId) ON DELETE CASCADE
    );

    CREATE NONCLUSTERED INDEX IX_VideoPipelineLogs_VideoId ON dbo.VideoPipelineLogs (VideoId);
END
GO
```

---

### 4.2. T-SQL Stored Procedures Quản lý Pipeline và Khấu trừ Quota

#### 1. Stored Procedure tạo dự án video mới
```sql
-- ============================================================================
-- STORED PROCEDURE: sp_CreateVideoProject
-- MỤC ĐÍCH: Khởi tạo bản ghi video mới ở trạng thái UPLOAD_PENDING
-- ============================================================================
IF OBJECT_ID(N'dbo.sp_CreateVideoProject', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_CreateVideoProject;
GO

CREATE PROCEDURE dbo.sp_CreateVideoProject
    @UserId UNIQUEIDENTIFIER,
    @Title NVARCHAR(255),
    @SourceVideoFormat NVARCHAR(10),
    @NewVideoId UNIQUEIDENTIFIER OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    SET @NewVideoId = NEWID();

    INSERT INTO dbo.VideoProjects (
        VideoId, UserId, Title, SourceVideoFormat, Status, ProgressPercent, CreatedAt, UpdatedAt
    )
    VALUES (
        @NewVideoId, @UserId, @Title, UPPER(@SourceVideoFormat), 'UPLOAD_PENDING', 0, GETUTCDATE(), GETUTCDATE()
    );
END
GO
```

#### 2. Stored Procedure kiểm tra Quota và Đẩy sang trạng thái hàng đợi (Atomicity Transaction)
```sql
-- ============================================================================
-- STORED PROCEDURE: sp_CheckAndDeductQuotaForJob
-- MỤC ĐÍCH: Kiểm tra số phút khả dụng, khấu trừ an toàn và chuyển trạng thái QUEUED
-- ============================================================================
IF OBJECT_ID(N'dbo.sp_CheckAndDeductQuotaForJob', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_CheckAndDeductQuotaForJob;
GO

CREATE PROCEDURE dbo.sp_CheckAndDeductQuotaForJob
    @VideoId UNIQUEIDENTIFIER,
    @UserId UNIQUEIDENTIFIER,
    @SourceLang NVARCHAR(10),
    @TargetLang NVARCHAR(10),
    @RequiredMinutes INT
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        -- Bắt đầu giao dịch với mức cô lập cao để chống Race Condition trừ âm Quota
        BEGIN TRANSACTION;

        DECLARE @AvailableMinutes INT;

        -- Khóa dòng dữ liệu Quota của người dùng với UPDLOCK
        SELECT @AvailableMinutes = RemainingMinutes
        FROM dbo.UserQuotas WITH (UPDLOCK, ROWLOCK)
        WHERE UserId = @UserId;

        IF @AvailableMinutes IS NULL OR @AvailableMinutes < @RequiredMinutes
        BEGIN
            ROLLBACK TRANSACTION;
            -- Trả về mã thông báo không đủ Quota
            SELECT 0 AS IsSuccess, N'Hạn mức thời lượng không đủ để xử lý tác vụ này!' AS Message, ISNULL(@AvailableMinutes, 0) AS CurrentBalance;
            RETURN;
        END

        -- Khấu trừ Quota thời lượng
        UPDATE dbo.UserQuotas
        SET 
            RemainingMinutes = RemainingMinutes - @RequiredMinutes,
            UsedMinutes = UsedMinutes + @RequiredMinutes,
            UpdatedAt = GETUTCDATE()
        WHERE UserId = @UserId;

        -- Cập nhật thông tin dự án video sang trạng thái hàng đợi QUEUED
        UPDATE dbo.VideoProjects
        SET 
            SourceLanguage = @SourceLang,
            TargetLanguage = @TargetLang,
            Status = 'QUEUED',
            ProgressPercent = 5,
            CurrentStage = 'QUEUED_IN_REDIS',
            UpdatedAt = GETUTCDATE()
        WHERE VideoId = @VideoId AND UserId = @UserId;

        COMMIT TRANSACTION;

        SELECT 1 AS IsSuccess, N'Khấu trừ Quota và đưa vào hàng đợi thành công' AS Message, (@AvailableMinutes - @RequiredMinutes) AS CurrentBalance;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;

        DECLARE @Err NVARCHAR(4000) = ERROR_MESSAGE();
        RAISERROR (@Err, 16, 1);
    END CATCH
END
GO
```

#### 3. Stored Procedure cập nhật tiến trình Pipeline thời gian thực
```sql
-- ============================================================================
-- STORED PROCEDURE: sp_UpdateVideoJobProgress
-- MỤC ĐÍCH: Background Worker cập nhật trạng thái, stage và % tiến độ
-- ============================================================================
IF OBJECT_ID(N'dbo.sp_UpdateVideoJobProgress', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_UpdateVideoJobProgress;
GO

CREATE PROCEDURE dbo.sp_UpdateVideoJobProgress
    @VideoId UNIQUEIDENTIFIER,
    @CurrentStage NVARCHAR(50),
    @ProgressPercent INT
AS
BEGIN
    SET NOCOUNT ON;

    UPDATE dbo.VideoProjects
    SET 
        Status = 'PROCESSING',
        CurrentStage = @CurrentStage,
        ProgressPercent = @ProgressPercent,
        UpdatedAt = GETUTCDATE()
    WHERE VideoId = @VideoId;
END
GO
```

#### 4. Stored Procedure hoàn tất tác vụ thành phẩm
```sql
-- ============================================================================
-- STORED PROCEDURE: sp_CompleteVideoJob
-- MỤC ĐÍCH: Ghi nhận đường dẫn video hoàn chỉnh và cập nhật trạng thái COMPLETED
-- ============================================================================
IF OBJECT_ID(N'dbo.sp_CompleteVideoJob', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_CompleteVideoJob;
GO

CREATE PROCEDURE dbo.sp_CompleteVideoJob
    @VideoId UNIQUEIDENTIFIER,
    @OutputStorageKey NVARCHAR(500)
AS
BEGIN
    SET NOCOUNT ON;

    UPDATE dbo.VideoProjects
    SET 
        Status = 'COMPLETED',
        CurrentStage = 'FINISHED',
        ProgressPercent = 100,
        OutputVideoStorageKey = @OutputStorageKey,
        UpdatedAt = GETUTCDATE()
    WHERE VideoId = @VideoId;
END
GO
```

---

## 5. BIỂU ĐỒ TUẦN TỰ VÀ QUY TRÌNH HỆ THỐNG (MERMAID SEQUENCE DIAGRAMS)

### 5.1. Quy trình Tải lên trực tiếp qua Presigned URL & Đẩy Job vào Hàng đợi

```mermaid
sequenceDiagram
    autonumber
    actor Customer as Khách hàng (Customer)
    participant Client as Web Frontend (UI)
    participant Backend as Backend API Gateway
    participant DB as Microsoft SQL Server
    participant Storage as Cloud Storage (S3 / R2)
    participant Queue as Redis / BullMQ Queue

    Customer->>Client: Kéo thả file video (.MP4, .MOV)
    Client->>Backend: POST /api/v1/videos/presigned-upload-url
    Backend->>DB: EXEC sp_CreateVideoProject -> Status = 'UPLOAD_PENDING'
    Backend->>Storage: Generate S3 Presigned Upload URL (15 min)
    Storage-->>Backend: Trả về Presigned URL có chữ ký HMAC
    Backend-->>Client: Trả về Presigned URL + VideoId
    Client->>Storage: PUT Binary Video File (Direct Upload)
    Storage-->>Client: 200 OK Upload Finished
    Client->>Backend: POST /api/v1/videos/{videoId}/upload-complete
    Backend->>DB: Update Status = 'READY_TO_PROCESS'
    Customer->>Client: Chọn ngôn ngữ (Anh/Nhật/Hàn) & Bấm "Bắt đầu xử lý"
    Client->>Backend: POST /api/v1/videos/{videoId}/dispatch-job
    Backend->>DB: EXEC sp_CheckAndDeductQuotaForJob
    alt Đủ Quota thời lượng
        DB-->>Backend: Khấu trừ Quota thành công -> Status = 'QUEUED'
        Backend->>Queue: Push Job payload into bull:ai-video-queue
        Backend-->>Client: 202 Accepted (Tác vụ đã vào hàng đợi)
        Client-->>Customer: Chuyển hướng sang màn hình Progress Bar
    else Không đủ Quota
        DB-->>Backend: INSUFFICIENT_QUOTA
        Backend-->>Client: 402 Payment Required
        Client-->>Customer: Cảnh báo hết Quota, điều hướng nạp thêm
    end
```

### 5.2. Quy trình Thực thi Chuỗi 4 Mắt xích AI & Bắn Tin Tiến độ Thời gian thực

```mermaid
sequenceDiagram
    autonumber
    actor Customer as Khách hàng (Customer)
    participant Client as Frontend Progress Bar / Player
    participant PubSub as Redis Pub/Sub & WebSocket
    participant Worker as Background Queue Worker
    participant AI_Wh as OpenAI Whisper (STT)
    participant AI_Trans as Neural Translation (NMT)
    participant AI_Voice as Voice Cloning (TTS)
    participant AI_Lip as Lip-sync Generative Model
    participant DB as Microsoft SQL Server

    Worker->>Worker: Nhận Job từ Redis Queue
    Worker->>DB: EXEC sp_UpdateVideoJobProgress (Stage 1, 15%)
    Worker->>PubSub: Publish Event {stage: "WHISPER", percent: 15}
    PubSub-->>Client: WebSocket Broadcast -> Cập nhật Progress Bar (15%)

    Note over Worker, AI_Wh: BƯỚC 1: BÓC BĂNG GIỌNG NÓI
    Worker->>AI_Wh: Audio Track -> Bóc băng kèm Word-level Timecodes
    AI_Wh-->>Worker: Trả về Subtitle JSON & Timecodes

    Note over Worker, AI_Trans: BƯỚC 2: DỊCH VĂN BẢN THEO NGỮ CẢNH
    Worker->>PubSub: Publish Event {stage: "TRANSLATE", percent: 35}
    PubSub-->>Client: Cập nhật Progress Bar (35%)
    Worker->>AI_Trans: Dịch sang ngôn ngữ đích (Anh/Nhật/Hàn)
    AI_Trans-->>Worker: Bản dịch tối ưu thời lượng nhịp phát âm

    Note over Worker, AI_Voice: BƯỚC 3: NHÂN BẢN GIỌNG NÓI (VOICE CLONING)
    Worker->>PubSub: Publish Event {stage: "VOICE_CLONE", percent: 60}
    PubSub-->>Client: Cập nhật Progress Bar (60%)
    Worker->>AI_Voice: Trích xuất Voice Timbre + Tổng hợp Audio đích
    AI_Voice-->>Worker: File Audio mới giữ nguyên sắc thái giọng gốc

    Note over Worker, AI_Lip: BƯỚC 4: KHỚP KHẨU HÌNH MIỆNG (LIP-SYNC AI)
    Worker->>PubSub: Publish Event {stage: "LIP_SYNC", percent: 85}
    PubSub-->>Client: Cập nhật Progress Bar (85%)
    Worker->>AI_Lip: Video gốc + Audio mới -> Sinh cử động môi đồng bộ
    AI_Lip-->>Worker: Video render hoàn thiện khớp khẩu hình 100%

    Worker->>DB: EXEC sp_CompleteVideoJob (Status = 'COMPLETED')
    Worker->>PubSub: Publish Event {stage: "COMPLETED", percent: 100}
    PubSub-->>Client: WebSocket Event -> Báo hoàn tất
    Client-->>Customer: Mở khóa trình phát Video Preview & Nút Download
```

---

## 6. ĐẶC TẢ GIAO DIỆN LẬP TRÌNH ỨNG DỤNG (API SPECIFICATIONS)

### 6.1. `POST /api/v1/videos/presigned-upload-url`
* **Mục đích:** Yêu cầu cấp URL tải trực tiếp lên Cloud Storage.
* **Headers:** `Authorization: Bearer <Session_Token>`
* **Request Body:**
```json
{
  "title": "Chuyen_Du_Lich_Nhat_Ban.mp4",
  "fileExtension": "mp4",
  "fileSizeBytes": 154820120
}
```
* **Response Body (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "videoId": "c71a3d02-4bb3-41e9-a78b-0bf7246e6a10",
    "uploadUrl": "https://storage.saas-ai.com/raw-videos/c71a3d02.mp4?X-Amz-Signature=...",
    "expiresInSeconds": 900
  }
}
```

### 6.2. `POST /api/v1/videos/{videoId}/dispatch-job`
* **Mục đích:** Cấu hình tham số và đẩy tác vụ vào hàng đợi.
* **Headers:** `Authorization: Bearer <Session_Token>`
* **Request Body:**
```json
{
  "sourceLanguage": "vi",
  "targetLanguage": "ja",
  "enableLipSync": true,
  "preserveVoiceTone": true
}
```
* **Response Body (`202 Accepted`):**
```json
{
  "success": true,
  "message": "Tác vụ đã được đẩy vào hàng đợi xử lý",
  "data": {
    "jobId": "bull_job_918203",
    "videoId": "c71a3d02-4bb3-41e9-a78b-0bf7246e6a10",
    "queuePosition": 2,
    "estimatedWaitSeconds": 180
  }
}
```

### 6.3. WebSocket Endpoint Theo dõi Tiến độ
* **URL:** `wss://api.saas-ai.com/v1/ws/progress?videoId=c71a3d02-4bb3-41e9-a78b-0bf7246e6a10`
* **Gói tin máy chủ đẩy xuống (Server-to-Client Payload):**
```json
{
  "event": "PIPELINE_PROGRESS_UPDATE",
  "data": {
    "videoId": "c71a3d02-4bb3-41e9-a78b-0bf7246e6a10",
    "status": "PROCESSING",
    "currentStage": "LIP_SYNC",
    "stageNumber": 4,
    "totalStages": 4,
    "progressPercent": 88,
    "message": "Đang tổng hợp khẩu hình miệng chuẩn xác theo âm sắc tiếng Nhật...",
    "elapsedSeconds": 142
  }
}
```

---

## 7. YÊU CẦU PHI CHỨC NĂNG VÀ TỐI ƯU HẠ TẦNG (NON-FUNCTIONAL & INFRASTRUCTURE)

1. **Khả năng mở rộng hàng đợi (Horizontal Worker Scalability):** Cụm Worker BullMQ có khả năng tự động co giãn (Auto-scaling) dựa trên độ dài hàng đợi chờ trong Redis (Queue Length).
2. **Quản lý bộ nhớ GPU & VRAM:** Mỗi Worker xử lý 1 video tuần tự tại một thời điểm trên một GPU Core nhằm tránh hiện tượng OOM (Out Of Memory) trong quá trình bóc băng Whisper và chạy Lip-sync.
3. **Cơ chế Idempotency & Fault-tolerance:** Nếu Worker gặp sự cố gián đoạn bất ngờ giữa chừng, BullMQ sẽ tự động định tuyến Job cho Worker dự phòng tiếp quản mà không gây trùng lặp trừ Quota của khách hàng.
4. **Tối ưu hóa Băng thông Mạng:** Cơ chế tải lên trực tiếp bằng Presigned URL giảm tải 100% gánh nặng I/O cho API Gateway chính, cho phép hệ thống chịu tải hàng nghìn video tải lên đồng thời.
