# ĐẶC TẢ THIẾT KẾ HỆ THỐNG - MODULE 4: HỖ TRỢ VÀ GIÁM SÁT HỆ THỐNG
## (SUPPORT & SYSTEM MONITORING MODULE SPECIFICATION)

---

### THÔNG TIN DỰ ÁN VÀ TÀI LIỆU
* **Đề tài tốt nghiệp:** *Phát triển hệ thống SaaS All-in-one tự động hóa dịch thuật, nhân bản giọng nói và khớp khẩu hình miệng bằng AI cho nhà sáng tạo nội dung số toàn cầu*
* **Sinh viên thực hiện:** Bùi Hoàng Lộc
* **Mã sinh viên / Lớp:** 25CT401
* **Đơn vị đào tạo:** Khoa Công nghệ Thông tin – Trường Đại học Lạc Hồng (LHU)
* **Phân hệ phụ trách:** Module 4 – Hỗ trợ và Giám sát Hệ thống (Support & System Monitoring)
* **Phiên bản tài liệu:** v1.0.0
* **Công nghệ tích hợp:** Microsoft SQL Server (SSMS), Cloud Storage (Amazon S3 / Cloudflare R2), Content Delivery Network (Cloudflare CDN / AWS CloudFront), HLS / Byte-range Streaming HTTP 206

---

## 1. TỔNG QUAN PHÂN HỆ (MODULE OVERVIEW)

Module Hỗ trợ và Giám sát Hệ thống (Support & System Monitoring Module) đóng vai trò là "tấm lá chắn vận hành", bảo đảm chất lượng dịch vụ (SLA) và trải nghiệm liền mạch cho nền tảng SaaS toàn cầu. 
Phân hệ đảm nhiệm 2 trụ cột trọng yếu:
1. **Tiếp nhận phản hồi và Xử lý sự cố người dùng (Helpdesk Support Ticket System):** Cung cấp kênh giao tiếp chính thức giữa Khách hàng và Đội ngũ Quản trị viên nhằm tiếp nhận, phân loại và giải quyết nhanh chóng các khiếu nại phát sinh trong quá trình xử lý video AI (lệch khẩu hình, lỗi dịch thuật) hoặc thắc mắc thanh toán Quota.
2. **Lưu trữ đám mây an toàn và Mạng lưới phân phối nội dung (Cloud Storage & Global CDN Infrastructure):** Đảm bảo hạ tầng lưu trữ bền bỉ (Durable Storage 99.999999999%), bảo mật quyền riêng tư cho các tệp video gốc/thành phẩm và tăng tốc truyền tải băng thông cực cao (High-throughput Streaming) phục vụ người sáng tạo nội dung số trên khắp thế giới thông qua mạng lưới CDN biên (Edge Caching).

```
[ Khách hàng toàn cầu ] 
       │ (1. Khiếu nại sự cố)
       ├─────────────────────────────────────────► [ Helpdesk Ticket API ]
       │                                                    │
       │ (2. Streaming Video Preview tốc độ cao)            ▼
       ▼                                           [ Quản trị viên (Admin) ]
[ Mạng lưới CDN Biên (Edge CDN) ]                  (Tiếp nhận & Xử lý Ticket)
       │ (Cache Hit: Phản hồi tức thì)                      │
       │ (Cache Miss: Kéo file từ Origin)                   ▼
       ▼                                           [ MS SQL Server (SSMS) ]
[ Cloud Storage Bucket (S3 / R2) ] ◄─────────────── [ Bảng Support & Storage ]
(Lưu trữ an toàn video gốc & thành phẩm)
```

---

## 2. DANH MỤC TÁC NHÂN (ACTORS & PERMISSIONS)

Tuân thủ chính xác các Actor đã được quy hoạch cho phân hệ:

| STT | Actor | Phân loại | Mô tả vai trò & Trách nhiệm |
| :---: | :--- | :--- | :--- |
| 1 | **Khách hàng (Customer)** | End-User (Người dùng cuối) | Người dùng gửi các yêu cầu trợ giúp, báo cáo lỗi khi tác vụ AI bị gián đoạn hoặc giao dịch thanh toán gặp sự cố; theo dõi phản hồi và trạng thái giải quyết từ Admin. |
| 2 | **Quản trị viên (Admin)** | System Operator (Quản trị hệ thống) | Nhân sự vận hành tiếp nhận danh sách Ticket trên Admin Portal, kiểm tra nhật ký lỗi hệ thống, tương tác giải đáp thắc mắc, hoàn trả hạn mức Quota (nếu lỗi do AI) và cập nhật đóng/mở trạng thái Ticket. |
| 3 | **Hệ thống Lưu trữ Đám mây & CDN (Cloud Storage & CDN)** | Autonomous Infrastructure (Hạ tầng lưu trữ & phân phối) | Dịch vụ đám mây chuyên dụng (S3 / Cloudflare R2 kết hợp CDN toàn cầu) chịu trách nhiệm lưu trữ an toàn các file dung lượng lớn và tối ưu hóa luồng truyền tải video (Video Streaming) đến trình duyệt người dùng. |

---

## 3. ĐẶC TẢ CHI TIẾT CÁC CHỨC NĂNG (FUNCTIONAL REQUIREMENTS - SRS)

### 3.1. Chức năng 1: Gửi và Xử lý Ticket Hỗ trợ (Support Ticket Management)

#### A. Mô tả chi tiết (Nguyên văn nghiệp vụ)
> Cho phép khách hàng gửi các yêu cầu khiếu nại, báo lỗi liên quan đến xử lý video hoặc giao dịch. Quản trị viên tiếp nhận và cập nhật trạng thái giải quyết cho các ticket này.

#### B. Thông tin định danh & Phân loại
* **Mã chức năng:** `SUPP-UC-01`
* **Tên chức năng:** Gửi và Xử lý Ticket Hỗ trợ (Support Ticket Management)
* **Actor sử dụng:** Khách hàng (Customer), Quản trị viên (Admin)

#### C. Điều kiện tiên quyết (Pre-conditions)
* Khách hàng và Quản trị viên đã đăng nhập tài khoản với quyền hạn tương ứng.

#### D. Luồng sự kiện chính (Main Flow)

##### Giai đoạn 1: Khách hàng tạo Ticket hỗ trợ
1. Khách hàng truy cập mục **Hỗ trợ khách hàng (Help Center)** và chọn **"Tạo yêu cầu mới"**.
2. Biểu mẫu gửi ticket yêu cầu cung cấp các thông tin:
   * **Chủ đề (Subject):** Tóm tắt sự cố gặp phải.
   * **Phân loại sự cố (Category):** 
     - `VIDEO_PROCESSING`: Lỗi bóc băng sai, nhân bản giọng nói chưa chuẩn, lệch khẩu hình miệng, tác vụ bị lỗi `FAILED`.
     - `PAYMENT_BILLING`: Thanh toán thành công nhưng chưa nhận được phút Quota, khiếu nại đơn hàng.
     - `ACCOUNT_SECURITY`: Sự cố đổi mật khẩu, đăng nhập phiên đơn.
     - `OTHER`: Góp ý tính năng.
   * **Độ ưu tiên (Priority):** Thấp (`LOW`), Trung bình (`MEDIUM`), Cao (`HIGH`), Khẩn cấp (`URGENT`).
   * **Mã tham chiếu (Reference ID):** Nhập `VideoId` hoặc `OrderCode` liên quan để Admin dễ kiểm tra.
   * **Nội dung chi tiết (Description):** Mô tả chi tiết các bước dẫn đến lỗi kèm ảnh chụp màn hình minh chứng.
3. Client gửi request: `POST /api/v1/support/tickets`.
4. Backend thực thi Stored Procedure `sp_CreateSupportTicket` trên SQL Server:
   * Sinh mã Ticket tự động (ví dụ: `TK-20261026-001`).
   * Lưu trữ bản ghi vào bảng `SupportTickets` với trạng thái ban đầu là `Status = 'OPEN'`.
5. Hệ thống gửi email tự động xác nhận đã tiếp nhận yêu cầu đến hòm thư của khách hàng.

##### Giai đoạn 2: Quản trị viên tiếp nhận và Xử lý Ticket
1. Quản trị viên mở trang **Ticket Support Center** trên Admin Dashboard.
2. Giao diện hiển thị danh sách các ticket được truy vấn trực tiếp từ bảng `SupportTickets` trên SQL Server, hỗ trợ lọc theo trạng thái (`OPEN`, `IN_PROGRESS`, `RESOLVED`, `CLOSED`), độ ưu tiên và danh mục.
3. Quản trị viên nhấp vào xem chi tiết một ticket:
   * Hệ thống hiển thị thông tin người gửi, lịch sử dự án video hoặc lịch sử giao dịch liên quan.
   * Quản trị viên nhấn **"Tiếp nhận xử lý"**: Backend gọi Stored Procedure `sp_AdminAssignTicket` chuyển trạng thái sang `Status = 'IN_PROGRESS'`.
4. Quản trị viên kiểm tra nhật ký hệ thống (System Logs / BullMQ Worker Logs) để xác định nguyên nhân:
   * Nếu xác định lỗi do hệ thống AI làm hỏng video: Quản trị viên có thể bấm nút hoàn lại Quota phút cho khách hàng.
   * Quản trị viên soạn tin nhắn phản hồi giải thích và hướng dẫn khắc phục.
5. Backend ghi nhận phản hồi vào bảng `TicketMessages` và gửi thông báo Real-time / Email cho khách hàng.
6. Sau khi sự cố được giải quyết triệt để, Quản trị viên cập nhật trạng thái ticket sang `Status = 'RESOLVED'` hoặc `'CLOSED'`.
7. Khách hàng nhận được thông báo, có thể đánh giá mức độ hài lòng (1-5 sao) hoặc gửi thêm phản hồi nếu chưa thỏa mãn.

---

### 3.2. Chức năng 2: Lưu trữ đám mây và Phân phối nội dung (Cloud Storage & CDN)

#### A. Mô tả chi tiết (Nguyên văn nghiệp vụ)
> Đảm bảo hạ tầng lưu trữ an toàn cho file video gốc và video thành phẩm, phân phối băng thông tốc độ cao phục vụ tính năng streaming preview trên toàn cầu.

#### B. Thông tin định danh & Phân loại
* **Mã chức năng:** `SUPP-UC-02`
* **Tên chức năng:** Lưu trữ đám mây và Phân phối nội dung (Cloud Storage & CDN)
* **Actor sử dụng:** Hệ thống Lưu trữ Đám mây & CDN (Cloud Storage & CDN)

#### C. Quy trình Kiến trúc Hạ tầng & Cơ chế Vận hành

##### 1. Hạ tầng Lưu trữ Đám mây an toàn (Secure Cloud Storage Tier)
* **Phân vùng Bucket chuẩn hóa:**
  * `raw-videos/{userId}/{videoId}.mp4`: Lưu trữ tệp video gốc do khách hàng tải lên. Áp dụng chính sách lưu trữ mã hóa dữ liệu tĩnh (Server-Side Encryption with AES-256).
  * `ai-intermediates/{videoId}/`: Vùng đệm tạm thời chứa file bóc băng JSON, file audio WAV bóc tách và audio clone lồng tiếng.
  * `localized-videos/{userId}/{videoId}_translated.mp4`: Lưu trữ video thành phẩm sau khi đã render khớp khẩu hình miệng AI.
* **Chính sách vòng đời dữ liệu (Lifecycle Policies):**
  * Các file trung gian trong `ai-intermediates/` tự động bị xóa bỏ sau 7 ngày để tối ưu chi phí lưu trữ.
  * Video gốc và thành phẩm được đảm bảo tính toàn vẹn 99.999999999% (11 số 9) trên cụm lưu trữ phân tán.

##### 2. Mạng lưới Phân phối Nội dung Băng thông cao (Global Edge CDN Integration)
* **Kiến trúc Caching & CDN Edge:**
  * Điểm cuối phân phối nội dung (CDN Endpoint) được đặt phía trước Bucket lưu trữ đám mây, với hơn 300+ điểm hiện diện (PoP) trên khắp thế giới.
  * Khi khách hàng tại Châu Á, Châu Âu hay Bắc Mỹ bấm vào tính năng "Xem trước" (Streaming Preview), request video không cần kết nối về máy chủ gốc (Origin Server) mà được phục vụ ngay tại Edge Server gần nhất với độ trễ thấp (< 30ms).
* **Cơ chế Video Streaming Byte-Range HTTP 206 (Tối ưu hóa Tua video):**
  * CDN và Storage Server hỗ trợ đầy đủ chuẩn `Accept-Ranges: bytes`.
  * Khi khách hàng kéo thanh tua video (Scrubbing / Seeking), trình duyệt chỉ gửi request yêu cầu đúng đoạn byte dữ liệu cần xem (ví dụ: `Range: bytes=10485760-20971520`). 
  * CDN phản hồi mã trạng thái `206 Partial Content`, giúp video phát ngay tức thì mà không cần tải trước toàn bộ tệp video hàng trăm Megabytes.
* **Bảo vệ liên kết bằng Token bảo mật (Signed URLs / CDN Token Authentication):**
  * Ngăn ngừa tình trạng Hotlinking (trộm cắp băng thông từ bên ngoài). Mọi URL phát video đều có chữ ký xác thực thời gian thực và tự động hết hạn sau 2 giờ.

---

## 4. THIẾT KẾ CƠ SỞ DỮ LIỆU MICROSOFT SQL SERVER (T-SQL DDL & STORED PROCEDURES)

### 4.1. Cấu trúc Bảng dữ liệu Hỗ trợ và Tài sản Lưu trữ (Table Schemas)

```sql
USE [SaaS_AI_Localization_DB];
GO

-- 1. BẢNG TICKET HỖ TRỢ (SupportTickets)
IF OBJECT_ID(N'dbo.SupportTickets', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.SupportTickets (
        TicketId UNIQUEIDENTIFIER NOT NULL DEFAULT NEWID(),
        TicketCode NVARCHAR(30) NOT NULL, -- Mã hiển thị thân thiện (VD: TK-20261026-001)
        UserId UNIQUEIDENTIFIER NOT NULL,
        Category NVARCHAR(50) NOT NULL CONSTRAINT CK_SupportTickets_Category 
            CHECK (Category IN ('VIDEO_PROCESSING', 'PAYMENT_BILLING', 'ACCOUNT_SECURITY', 'OTHER')),
        Priority NVARCHAR(20) NOT NULL DEFAULT 'MEDIUM' CONSTRAINT CK_SupportTickets_Priority 
            CHECK (Priority IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')),
        Status NVARCHAR(30) NOT NULL DEFAULT 'OPEN' CONSTRAINT CK_SupportTickets_Status 
            CHECK (Status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED')),
        Subject NVARCHAR(255) NOT NULL,
        Description NVARCHAR(MAX) NOT NULL,
        ReferenceId NVARCHAR(100) NULL, -- VideoId hoặc OrderCode liên quan
        AssignedAdminId UNIQUEIDENTIFIER NULL,
        ResolutionNote NVARCHAR(MAX) NULL,
        CreatedAt DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        UpdatedAt DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT PK_SupportTickets PRIMARY KEY CLUSTERED (TicketId),
        CONSTRAINT UQ_SupportTickets_TicketCode UNIQUE (TicketCode),
        CONSTRAINT FK_SupportTickets_Users FOREIGN KEY (UserId) REFERENCES dbo.Users(UserId),
        CONSTRAINT FK_SupportTickets_Admin FOREIGN KEY (AssignedAdminId) REFERENCES dbo.Users(UserId)
    );

    CREATE NONCLUSTERED INDEX IX_SupportTickets_Status ON dbo.SupportTickets (Status);
    CREATE NONCLUSTERED INDEX IX_SupportTickets_UserId ON dbo.SupportTickets (UserId);
END
GO

-- 2. BẢNG PHẢN HỒI TIN NHẮN TICKET (TicketMessages)
IF OBJECT_ID(N'dbo.TicketMessages', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.TicketMessages (
        MessageId BIGINT IDENTITY(1,1) NOT NULL,
        TicketId UNIQUEIDENTIFIER NOT NULL,
        SenderId UNIQUEIDENTIFIER NOT NULL,
        SenderRole NVARCHAR(20) NOT NULL CONSTRAINT CK_TicketMessages_SenderRole CHECK (SenderRole IN ('user', 'admin')),
        MessageContent NVARCHAR(MAX) NOT NULL,
        AttachmentUrl NVARCHAR(500) NULL,
        CreatedAt DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT PK_TicketMessages PRIMARY KEY CLUSTERED (MessageId),
        CONSTRAINT FK_TicketMessages_Tickets FOREIGN KEY (TicketId) REFERENCES dbo.SupportTickets(TicketId) ON DELETE CASCADE,
        CONSTRAINT FK_TicketMessages_Sender FOREIGN KEY (SenderId) REFERENCES dbo.Users(UserId)
    );

    CREATE NONCLUSTERED INDEX IX_TicketMessages_TicketId ON dbo.TicketMessages (TicketId);
END
GO

-- 3. BẢNG QUẢN LÝ TÀI SẢN LƯU TRỮ VÀ CDN (StorageCDNAssets)
IF OBJECT_ID(N'dbo.StorageCDNAssets', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.StorageCDNAssets (
        AssetId UNIQUEIDENTIFIER NOT NULL DEFAULT NEWID(),
        VideoId UNIQUEIDENTIFIER NOT NULL,
        AssetType NVARCHAR(50) NOT NULL CONSTRAINT CK_StorageCDNAssets_Type 
            CHECK (AssetType IN ('RAW_VIDEO', 'AUDIO_EXTRACT', 'AUDIO_CLONED', 'OUTPUT_VIDEO', 'SUBTITLE_JSON')),
        BucketName NVARCHAR(100) NOT NULL,
        StorageKey NVARCHAR(500) NOT NULL,
        CdnDomain NVARCHAR(255) NOT NULL,
        FileSizeBytes BIGINT NOT NULL DEFAULT 0,
        MimeType NVARCHAR(100) NOT NULL,
        IsProtected BIT NOT NULL DEFAULT 1, -- 1: Yêu cầu Signed URL để truy cập
        HitCount BIGINT NOT NULL DEFAULT 0,
        CreatedAt DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT PK_StorageCDNAssets PRIMARY KEY CLUSTERED (AssetId),
        CONSTRAINT FK_StorageCDNAssets_VideoProjects FOREIGN KEY (VideoId) REFERENCES dbo.VideoProjects(VideoId) ON DELETE CASCADE
    );

    CREATE NONCLUSTERED INDEX IX_StorageCDNAssets_VideoId ON dbo.StorageCDNAssets (VideoId);
END
GO
```

---

### 4.2. T-SQL Stored Procedures: Nghiệp vụ Ticket và Giám sát Tài sản CDN

#### 1. Stored Procedure tạo Ticket hỗ trợ mới
```sql
-- ============================================================================
-- STORED PROCEDURE: sp_CreateSupportTicket
-- MỤC ĐÍCH: Khách hàng khởi tạo Ticket khiếu nại, tự động tạo mã thân thiện
-- ============================================================================
IF OBJECT_ID(N'dbo.sp_CreateSupportTicket', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_CreateSupportTicket;
GO

CREATE PROCEDURE dbo.sp_CreateSupportTicket
    @UserId UNIQUEIDENTIFIER,
    @Category NVARCHAR(50),
    @Priority NVARCHAR(20),
    @Subject NVARCHAR(255),
    @Description NVARCHAR(MAX),
    @ReferenceId NVARCHAR(100) = NULL,
    @NewTicketId UNIQUEIDENTIFIER OUTPUT,
    @NewTicketCode NVARCHAR(30) OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    SET @NewTicketId = NEWID();

    -- Tạo mã Ticket theo định dạng: TK-YYYYMMDD-XXXX
    DECLARE @DatePrefix NVARCHAR(8) = CONVERT(NVARCHAR(8), GETUTCDATE(), 112);
    DECLARE @RandomSuffix NVARCHAR(4) = RIGHT(CAST(ABS(CHECKSUM(NEWID())) AS NVARCHAR(10)), 4);
    SET @NewTicketCode = 'TK-' + @DatePrefix + '-' + @RandomSuffix;

    BEGIN TRY
        BEGIN TRANSACTION;

        INSERT INTO dbo.SupportTickets (
            TicketId, TicketCode, UserId, Category, Priority, Status, Subject, Description, ReferenceId, CreatedAt, UpdatedAt
        )
        VALUES (
            @NewTicketId, @NewTicketCode, @UserId, @Category, @Priority, 'OPEN', @Subject, @Description, @ReferenceId, GETUTCDATE(), GETUTCDATE()
        );

        COMMIT TRANSACTION;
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

#### 2. Stored Procedure cập nhật trạng thái và giải quyết Ticket của Quản trị viên
```sql
-- ============================================================================
-- STORED PROCEDURE: sp_AdminUpdateTicketStatus
-- MỤC ĐÍCH: Quản trị viên tiếp nhận xử lý và hoàn tất giải quyết Ticket
-- ============================================================================
IF OBJECT_ID(N'dbo.sp_AdminUpdateTicketStatus', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_AdminUpdateTicketStatus;
GO

CREATE PROCEDURE dbo.sp_AdminUpdateTicketStatus
    @TicketId UNIQUEIDENTIFIER,
    @AdminId UNIQUEIDENTIFIER,
    @NewStatus NVARCHAR(30),
    @ResolutionNote NVARCHAR(MAX) = NULL
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        UPDATE dbo.SupportTickets
        SET 
            AssignedAdminId = @AdminId,
            Status = @NewStatus,
            ResolutionNote = ISNULL(@ResolutionNote, ResolutionNote),
            UpdatedAt = GETUTCDATE()
        WHERE TicketId = @TicketId;

        COMMIT TRANSACTION;
        SELECT 1 AS IsSuccess, N'Cập nhật trạng thái Ticket thành công' AS Message;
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

#### 3. Stored Procedure đăng ký và theo dõi tài sản CDN
```sql
-- ============================================================================
-- STORED PROCEDURE: sp_RegisterStorageCDNAsset
-- MỤC ĐÍCH: Ghi nhận đường dẫn tệp trên Cloud Storage & CDN để phân phối streaming
-- ============================================================================
IF OBJECT_ID(N'dbo.sp_RegisterStorageCDNAsset', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_RegisterStorageCDNAsset;
GO

CREATE PROCEDURE dbo.sp_RegisterStorageCDNAsset
    @VideoId UNIQUEIDENTIFIER,
    @AssetType NVARCHAR(50),
    @BucketName NVARCHAR(100),
    @StorageKey NVARCHAR(500),
    @CdnDomain NVARCHAR(255),
    @FileSizeBytes BIGINT,
    @MimeType NVARCHAR(100)
AS
BEGIN
    SET NOCOUNT ON;

    INSERT INTO dbo.StorageCDNAssets (
        VideoId, AssetType, BucketName, StorageKey, CdnDomain, FileSizeBytes, MimeType, IsProtected, CreatedAt
    )
    VALUES (
        @VideoId, @AssetType, @BucketName, @StorageKey, @CdnDomain, @FileSizeBytes, @MimeType, 1, GETUTCDATE()
    );
END
GO
```

---

## 5. BIỂU ĐỒ TUẦN TỰ QUY TRÌNH HỖ TRỢ VÀ PHÂN PHỐI CDN (MERMAID SEQUENCE DIAGRAMS)

### 5.1. Quy trình Khiếu nại & Tiếp nhận Xử lý Ticket Hỗ trợ

```mermaid
sequenceDiagram
    autonumber
    actor Customer as Khách hàng (Customer)
    participant Client as Web UI (Helpdesk)
    participant Backend as Backend Support API
    participant DB as Microsoft SQL Server
    actor Admin as Quản trị viên (Admin)

    Customer->>Client: Tạo Ticket báo lỗi Video lệch khẩu hình (kèm VideoId)
    Client->>Backend: POST /api/v1/support/tickets (Category, Subject, Description)
    Backend->>DB: EXEC sp_CreateSupportTicket -> Sinh mã TK-20261026-001 (Status: OPEN)
    DB-->>Backend: Ghi nhận thành công
    Backend-->>Client: Trả về mã Ticket & Thông báo gửi thành công
    
    Note over Admin, DB: QUẢN TRỊ VIÊN TIẾP NHẬN TRÊN ADMIN DASHBOARD
    Admin->>Backend: GET /api/v1/admin/support/tickets?status=OPEN
    Backend->>DB: Truy vấn danh sách Ticket đang chờ
    DB-->>Backend: Danh sách Tickets
    Backend-->>Admin: Hiển thị lên Dashboard
    Admin->>Backend: PUT /api/v1/admin/support/tickets/{id}/assign (Status = 'IN_PROGRESS')
    Backend->>DB: EXEC sp_AdminUpdateTicketStatus
    Admin->>Backend: POST /api/v1/admin/support/tickets/{id}/reply (Phản hồi & hướng dẫn xử lý)
    Backend->>Client: Thông báo phản hồi mới đến khách hàng
    Admin->>Backend: Cập nhật Status = 'RESOLVED'
    Backend->>DB: EXEC sp_AdminUpdateTicketStatus (RESOLVED)
    Client-->>Customer: Hiển thị kết quả xử lý thỏa đáng
```

### 5.2. Luồng Phân phối Video Streaming Băng thông cao qua CDN

```mermaid
sequenceDiagram
    autonumber
    actor Customer as Khách hàng (Preview Video)
    participant Player as Trình phát Custom Video Player
    participant CDN as Mạng lưới Cloudflare / CloudFront CDN (Edge Server)
    participant Storage as Cloud Storage Origin Bucket (S3 / R2)

    Customer->>Player: Bấm nút Xem trước Video thành phẩm
    Player->>CDN: GET /video_translated.mp4 (Header: Range: bytes=0-20971520)
    alt Cache Hit (Video đã được lưu đệm tại PoP CDN biên gần nhất)
        CDN-->>Player: HTTP 206 Partial Content (Truyền tải siêu tốc < 20ms)
    else Cache Miss (Lần đầu tiên có người xem video này)
        CDN->>Storage: Tải các đoạn byte từ Cloud Storage Bucket
        Storage-->>CDN: Trả về Binary Chunk
        CDN->>CDN: Lưu bộ nhớ đệm (Edge Cache)
        CDN-->>Player: HTTP 206 Partial Content
    end
    Customer->>Player: Kéo tua nhanh đến phút thứ 05:00
    Player->>CDN: GET /video_translated.mp4 (Header: Range: bytes=52428800-73400320)
    CDN-->>Player: HTTP 206 Partial Content (Tua mượt mà không độ trễ)
```

---

## 6. ĐẶC TẢ GIAO DIỆN LẬP TRÌNH ỨNG DỤNG (API SPECIFICATIONS)

### 6.1. `POST /api/v1/support/tickets`
* **Mục đích:** Khách hàng gửi yêu cầu hỗ trợ mới.
* **Headers:** `Authorization: Bearer <Session_Token>`
* **Request Body:**
```json
{
  "category": "VIDEO_PROCESSING",
  "priority": "HIGH",
  "subject": "Khẩu hình video bị lệch ở giây thứ 45",
  "description": "Video sau khi dịch sang tiếng Nhật bị lệch cử động môi khoảng 1.5 giây ở đoạn phát biểu cao trào.",
  "referenceId": "c71a3d02-4bb3-41e9-a78b-0bf7246e6a10"
}
```
* **Response Body (`201 Created`):**
```json
{
  "success": true,
  "message": "Đã gửi yêu cầu hỗ trợ thành công",
  "data": {
    "ticketId": "fa9102c8-892b-42ab-b19e-e028919a0021",
    "ticketCode": "TK-20261026-8921",
    "status": "OPEN",
    "createdAt": "2026-10-26T18:50:00Z"
  }
}
```

### 6.2. `PUT /api/v1/admin/support/tickets/{ticketId}/status`
* **Mục đích:** Quản trị viên cập nhật trạng thái giải quyết cho ticket.
* **Headers:** `Authorization: Bearer <Admin_Session_Token>`
* **Request Body:**
```json
{
  "status": "RESOLVED",
  "resolutionNote": "Đã kiểm tra nhật ký AI Worker, tiến hành hoàn lại 4 phút Quota và kích hoạt chạy lại tác vụ với độ nhạy Lip-sync tăng cường."
}
```
* **Response Body (`200 OK`):**
```json
{
  "success": true,
  "message": "Trạng thái Ticket đã được cập nhật thành công"
}
```

---

## 7. YÊU CẦU PHI CHỨC NĂNG VÀ VẬN HÀNH TOÀN CẦU (NON-FUNCTIONAL & GLOBAL OPS)

1. **Cam kết Thời gian Phản hồi SLA Hỗ trợ:**
   * Ticket mức độ `URGENT` (lỗi thanh toán / hỏng tác vụ AI nghiêm trọng): Cam kết thời gian phản hồi đầu tiên < 30 phút.
   * Ticket mức độ `MEDIUM`/`LOW`: Phản hồi trong vòng 12-24 giờ làm việc.
2. **Khả năng Chịu tải và Tính sẵn sàng của Hạ tầng Streaming (CDN High Availability):**
   * Tỷ lệ sẵn sàng của mạng lưới phân phối đạt 99.99%.
   * Khả năng chịu tải đồng thời (Concurrent Streaming): Phục vụ hơn 10,000 phiên xem trước video đồng thời trên toàn cầu mà không gây nghẽn băng thông của máy chủ ứng dụng gốc.
3. **Bảo mật Nội dung Bản quyền (Content Security & DRM Compliance):**
   * Mọi tài sản video trên Cloud Storage đều được thiết lập ở chế độ riêng tư (Private Access).
   * Đường link CDN phân phối bắt buộc phải được gắn chữ ký bảo mật giới hạn thời gian (Expiring Signed URLs) kèm giới hạn theo địa chỉ IP hoặc phiên đăng nhập để chống trộm cắp nội dung của các nhà sáng tạo số.
