# ĐẶC TẢ THIẾT KẾ HỆ THỐNG - MODULE 3: THANH TOÁN VÀ QUẢN LÝ HẠN MỨC
## (PAYMENT & QUOTA MANAGEMENT MODULE SPECIFICATION)

---

### THÔNG TIN DỰ ÁN VÀ TÀI LIỆU
* **Đề tài tốt nghiệp:** *Phát triển hệ thống SaaS All-in-one tự động hóa dịch thuật, nhân bản giọng nói và khớp khẩu hình miệng bằng AI cho nhà sáng tạo nội dung số toàn cầu*
* **Sinh viên thực hiện:** Bùi Hoàng Lộc
* **Mã sinh viên / Lớp:** 25CT401
* **Đơn vị đào tạo:** Khoa Công nghệ Thông tin – Trường Đại học Lạc Hồng (LHU)
* **Phân hệ phụ trách:** Module 3 – Thanh toán và Quản lý Hạn mức (Payment & Quota Management)
* **Phiên bản tài liệu:** v1.0.0
* **Công nghệ tích hợp:** Microsoft SQL Server (SSMS), PayOS Gateway (VietQR/Thanh toán trực tuyến), Webhook Security (HMAC-SHA256 Signature), Database Transaction & Idempotency Engine

---

## 1. TỔNG QUAN PHÂN HỆ (MODULE OVERVIEW)

Module Thanh toán và Quản lý Hạn mức (Payment & Quota Management Module) là huyết mạch tài chính của mô hình kinh doanh phần mềm dạng dịch vụ (SaaS). 
Phân hệ đảm nhiệm:
1. Quản lý danh mục các gói cước dịch vụ và tính năng nạp hạn mức phút linh hoạt (Usage-based Quota Model).
2. Tích hợp trực tiếp với cổng thanh toán trực tuyến hiện đại (PayOS - quét mã VietQR tự động xác nhận giao dịch trong 3 giây).
3. Đảm bảo **tính nguyên tử (Atomicity)** và **tính bất biến chống trùng lặp (Idempotency)** khi tiếp nhận tín hiệu Webhook từ ngân hàng / cổng thanh toán: Ngăn chặn tuyệt đối việc người dùng nhận Quota nhiều lần do Webhook gửi lặp lại (Network Retry), ghi nhận minh bạch lịch sử giao dịch và tự động cộng dồn số phút Quota vào tài khoản trên Microsoft SQL Server một cách an toàn tuyệt đối.

```
                      +---------------------------------------+
                      |          Khách hàng (Customer)        |
                      +-------------------+-------------------+
                                          |
                      (1. Chọn gói cước / nạp thêm phút Quota)
                                          v
                      +-------------------+-------------------+
                      |         Backend API Service           |
                      +-------------------+-------------------+
                                          |
                         (2. Tạo đơn & lấy link thanh toán)
                                          v
                      +-------------------+-------------------+
                      |      Cổng thanh toán (PayOS)          |
                      |  - Hiển thị VietQR thanh toán 24/7    |
                      |  - Xác nhận tiền về tài khoản         |
                      +-------------------+-------------------+
                                          |
                               (3. Webhook Callback)
                                          v
                      +-------------------+-------------------+
                      |     Webhook Handler (HMAC SHA256)     |
                      +-------------------+-------------------+
                                          |
                        (4. Gọi Stored Procedure Transaction)
                                          v
                      +---------------------------------------+
                      |      Microsoft SQL Server (SSMS)      |
                      |  - Kiểm tra Idempotency (Trùng lặp)   |
                      |  - Cập nhật PaymentTransactions       |
                      |  - Tự động cộng dồn UserQuotas        |
                      |  - COMMIT / ROLLBACK TRANSACTION      |
                      +---------------------------------------+
```

---

## 2. DANH MỤC TÁC NHÂN (ACTORS & PERMISSIONS)

Tuân thủ chính xác các Actor đã được quy hoạch cho phân hệ:

| STT | Actor | Phân loại | Mô tả vai trò & Trách nhiệm |
| :---: | :--- | :--- | :--- |
| 1 | **Khách hàng (Customer)** | End-User (Người dùng cuối) | Người dùng truy cập trang bảng giá gói cước, lựa chọn gói phút phù hợp khi tài khoản hết hạn mức, thực hiện quét mã VietQR để thanh toán trực tuyến và kiểm tra số dư Quota sau khi giao dịch thành công. |
| 2 | **Cổng thanh toán (Payment Gateway)** | External Third-Party System (Hệ thống thanh toán đối tác) | Nền tảng thanh toán trực tuyến PayOS, chịu trách nhiệm sinh mã thanh toán VietQR chuẩn NAPAS 247, xác thực luồng tiền thực tế và tự động phát tín hiệu Webhook bảo mật (kèm chữ ký số) về máy chủ SaaS khi nhận được thanh toán. |

---

## 3. ĐẶC TẢ CHI TIẾT CÁC CHỨC NĂNG (FUNCTIONAL REQUIREMENTS - SRS)

### 3.1. Chức năng 1: Quản lý gói cước và Thanh toán (Subscription & Online Payment Integration)

#### A. Mô tả chi tiết (Nguyên văn nghiệp vụ)
> Trường hợp tài khoản không đủ Quota để xử lý video, hệ thống chuyển hướng khách hàng sang trang nạp phút hoặc mua gói cước tích hợp qua cổng thanh toán trực tuyến (PayOS). Khi thanh toán thành công, hệ thống gọi Stored Procedure kết hợp Transaction xử lý Webhook nhằm đảm bảo tính nguyên tử (Atomicity): chống trùng lặp giao dịch (Idempotency), ghi nhận lịch sử vào bảng thanh toán và tự động cộng dồn số phút Quota vào tài khoản người dùng trên SQL Server một cách an toàn tuyệt đối.

#### B. Thông tin định danh & Phân loại
* **Mã chức năng:** `PAY-UC-01`
* **Tên chức năng:** Quản lý gói cước và Thanh toán (Subscription & Online Payment Integration)
* **Actor sử dụng:** Khách hàng (Customer), Cổng thanh toán (Payment Gateway)

#### C. Điều kiện tiên quyết (Pre-conditions)
* Khách hàng đã đăng nhập tài khoản SaaS hợp lệ.
* Cấu hình kết nối cổng thanh toán PayOS (`PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY`) đã được thiết lập chính xác trên Backend.

#### D. Luồng sự kiện chính (Main Flow)

##### Giai đoạn 1: Lựa chọn gói cước và Khởi tạo phiên thanh toán (Checkout)
1. Khi khách hàng bị từ chối tác vụ video do thiếu Quota (từ Module 2) hoặc chủ động vào menu **"Nâng cấp / Nạp Quota"**, hệ thống hiển thị danh mục các gói cước:
   * **Gói Starter (Khởi nghiệp):** 30 phút xử lý AI (~ 99,000 VNĐ).
   * **Gói Creator (Nhà sáng tạo):** 120 phút xử lý AI (~ 299,000 VNĐ) - Phổ biến nhất.
   * **Gói Studio Pro (Chuyên nghiệp):** 500 phút xử lý AI (~ 999,000 VNĐ).
   * **Nạp phút tùy chỉnh (Flexi Addon):** Nhập số phút theo nhu cầu lẻ.
2. Khách hàng lựa chọn gói cước mong muốn và nhấn nút **"Thanh toán ngay với VietQR"**.
3. Client gửi request `POST /api/v1/payments/create-checkout` kèm `packageId`.
4. Backend tạo một mã đơn hàng duy nhất (`OrderCode` dạng số nguyên nguyên tử hoặc timestamp + random hash).
5. Backend thực thi Stored Procedure `sp_CreatePendingPayment` trên SQL Server để ghi nhận bản ghi giao dịch ở trạng thái `PaymentStatus = 'PENDING'`.
6. Backend gọi API của cổng thanh toán PayOS (`POST /v2/payment-requests`) để khởi tạo liên kết thanh toán.
7. PayOS trả về đường link thanh toán (Checkout URL) chứa mã VietQR động, số tiền chuẩn xác và nội dung chuyển khoản bảo mật.
8. Giao diện Client mở Modal hiển thị mã VietQR cùng đồng hồ đếm ngược thanh toán (thời hạn 15 phút).

##### Giai đoạn 2: Khách hàng chuyển khoản và Cổng thanh toán xác nhận
1. Khách hàng mở ứng dụng Ngân hàng (Mobile Banking) hoặc Ví điện tử bất kỳ, thực hiện quét mã VietQR trên màn hình.
2. Ứng dụng ngân hàng tự động điền đúng Số tài khoản, Ngân hàng thụ hưởng, Số tiền và Nội dung thanh toán. Khách hàng xác nhận chuyển tiền.
3. Cổng thanh toán PayOS nhận được tiền qua hệ thống NAPAS liên ngân hàng, tự động đối chiếu nội dung và xác nhận thanh toán thành công.

##### Giai đoạn 3: Xử lý Webhook, Kiểm tra Idempotency và Cộng dồn Quota trên SQL Server
1. Cổng thanh toán PayOS lập tức bắn một HTTP POST Request (Webhook Callback) đến Backend API: `POST /api/v1/payments/payos-webhook`.
2. **Kiểm tra chữ ký bảo mật (Security Signature Verification):**
   * Backend lấy chuỗi dữ liệu trong Webhook payload và chữ ký `signature`.
   * Sử dụng thuật toán HMAC-SHA256 kết hợp mã khóa bí mật `PAYOS_CHECKSUM_KEY` để tính toán Digest.
   * So khớp Digest với signature của PayOS. Nếu không khớp: Lập tức từ chối `400 Bad Request` nhằm chống giả mạo Webhook từ hacker.
3. Sau khi xác minh chữ ký hợp lệ, Backend trích xuất: `orderCode`, `amount`, `reference`, `transactionDateTime`.
4. Backend gọi Stored Procedure chuyên dụng **`sp_ProcessPayOSWebhook`** trên Microsoft SQL Server.
5. **Cơ chế đảm bảo tính nguyên tử (Atomicity) & Chống trùng lặp (Idempotency) bên trong Stored Procedure:**
   * Mở giao dịch T-SQL với mức cô lập nghiêm ngặt: `BEGIN TRANSACTION`.
   * Khóa dòng dữ liệu giao dịch trong bảng `PaymentTransactions` bằng `UPDLOCK, ROWLOCK` dựa theo `OrderCode`.
   * **Kiểm tra trạng thái Idempotency:** 
     - Nếu trạng thái hiện tại của đơn hàng này đã là `'PAID'` (do Webhook gửi lại nhiều lần hoặc mạng chập chờn): Stored Procedure lập tức bỏ qua lệnh cộng phút, trả về trạng thái `ALREADY_PROCESSED` và thực hiện `COMMIT TRANSACTION`. Không bao giờ cộng phút 2 lần!
     - Nếu trạng thái đang là `'PENDING'`:
       * (a) Cập nhật trạng thái giao dịch sang `'PAID'`, ghi nhận mã giao dịch ngân hàng (`PayOSTransactionId`) và thời gian thực thanh toán.
       * (b) Tìm bản ghi người dùng trong bảng `UserQuotas`.
       * (c) Thực hiện phép toán cộng dồn hạn mức: `RemainingMinutes = RemainingMinutes + @MinutesToAdd` và `TotalPurchasedMinutes = TotalPurchasedMinutes + @MinutesToAdd`.
       * (d) Ghi nhận nhật ký biến động hạn mức vào bảng `QuotaAuditLogs`.
       * (e) Thực thi `COMMIT TRANSACTION`.
6. Nếu có bất kỳ lỗi cú pháp hoặc xung đột khóa nào xảy ra trong chuỗi trên: T-SQL Trigger/CATCH tự động thực hiện **`ROLLBACK TRANSACTION`**, hoàn nguyên 100% dữ liệu về trạng thái ban đầu, bảo vệ dữ liệu không bị sai lệch tài chính.
7. Backend nhận kết quả thành công từ SQL Server, lập tức gửi phản hồi `200 OK` cho PayOS để báo cáo Webhook đã xử lý xong.
8. Đồng thời, Backend kích hoạt sự kiện thời gian thực (qua WebSocket/Socket.IO) thông báo cho Client của khách hàng: *"Thanh toán thành công! Đã cộng thêm X phút Quota vào tài khoản của bạn."*. Giao diện tự động cập nhật số dư Quota mới trên thanh tiêu đề và mở khóa cho tác vụ xử lý video tiếp tục.

---

## 4. THIẾT KẾ CƠ SỞ DỮ LIỆU MICROSOFT SQL SERVER (T-SQL DDL & STORED PROCEDURES)

### 4.1. Cấu trúc Bảng dữ liệu Gói cước, Giao dịch và Hạn mức (Table Schemas)

```sql
USE [SaaS_AI_Localization_DB];
GO

-- 1. BẢNG GÓI CƯỚC DỊCH VỤ (ServicePackages)
IF OBJECT_ID(N'dbo.ServicePackages', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.ServicePackages (
        PackageId INT IDENTITY(1,1) NOT NULL,
        PackageCode NVARCHAR(50) NOT NULL,
        PackageName NVARCHAR(100) NOT NULL,
        PriceVND DECIMAL(18, 2) NOT NULL,
        QuotaMinutes INT NOT NULL,
        Description NVARCHAR(500) NULL,
        IsActive BIT NOT NULL DEFAULT 1,
        CreatedAt DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT PK_ServicePackages PRIMARY KEY CLUSTERED (PackageId),
        CONSTRAINT UQ_ServicePackages_Code UNIQUE (PackageCode)
    );

    -- Dữ liệu mẫu các gói cước tiêu chuẩn
    INSERT INTO dbo.ServicePackages (PackageCode, PackageName, PriceVND, QuotaMinutes, Description)
    VALUES 
    (N'STARTER', N'Gói Khởi Nghiệp AI', 99000.00, 30, N'30 phút dịch thuật, lồng tiếng & khớp khẩu hình AI'),
    (N'CREATOR', N'Gói Nhà Sáng Tạo', 299000.00, 120, N'120 phút xử lý AI chất lượng cao không giới hạn'),
    (N'STUDIO_PRO', N'Gói Studio Chuyên Nghiệp', 999000.00, 500, N'500 phút xử lý AI tốc độ ưu tiên cao');
END
GO

-- 2. BẢNG HẠN MỨC NGƯỜI DÙNG (UserQuotas)
IF OBJECT_ID(N'dbo.UserQuotas', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.UserQuotas (
        QuotaId UNIQUEIDENTIFIER NOT NULL DEFAULT NEWID(),
        UserId UNIQUEIDENTIFIER NOT NULL,
        TotalPurchasedMinutes INT NOT NULL DEFAULT 0,
        RemainingMinutes INT NOT NULL DEFAULT 0,
        UsedMinutes INT NOT NULL DEFAULT 0,
        UpdatedAt DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT PK_UserQuotas PRIMARY KEY CLUSTERED (QuotaId),
        CONSTRAINT UQ_UserQuotas_UserId UNIQUE (UserId),
        CONSTRAINT FK_UserQuotas_Users FOREIGN KEY (UserId) REFERENCES dbo.Users(UserId) ON DELETE CASCADE,
        CONSTRAINT CK_UserQuotas_Positive CHECK (RemainingMinutes >= 0 AND UsedMinutes >= 0)
    );

    CREATE NONCLUSTERED INDEX IX_UserQuotas_UserId ON dbo.UserQuotas (UserId);
END
GO

-- 3. BẢNG LỊCH SỬ GIAO DỊCH THANH TOÁN (PaymentTransactions)
IF OBJECT_ID(N'dbo.PaymentTransactions', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.PaymentTransactions (
        TransactionId UNIQUEIDENTIFIER NOT NULL DEFAULT NEWID(),
        OrderCode BIGINT NOT NULL, -- Mã đơn hàng tương thích PayOS (dạng số nguyên dương lớn)
        UserId UNIQUEIDENTIFIER NOT NULL,
        PackageId INT NOT NULL,
        Amount DECIMAL(18, 2) NOT NULL,
        MinutesToAdd INT NOT NULL,
        PaymentMethod NVARCHAR(50) NOT NULL DEFAULT 'PayOS_VietQR',
        PaymentStatus NVARCHAR(30) NOT NULL DEFAULT 'PENDING'
            CONSTRAINT CK_PaymentTransactions_Status CHECK (PaymentStatus IN ('PENDING', 'PAID', 'FAILED', 'CANCELLED')),
        PayOSTransactionId NVARCHAR(100) NULL,
        RawWebhookPayload NVARCHAR(MAX) NULL,
        PaidAt DATETIME2(3) NULL,
        CreatedAt DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        UpdatedAt DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT PK_PaymentTransactions PRIMARY KEY CLUSTERED (TransactionId),
        CONSTRAINT UQ_PaymentTransactions_OrderCode UNIQUE (OrderCode), -- Đảm bảo tính độc nhất của OrderCode
        CONSTRAINT FK_PaymentTransactions_Users FOREIGN KEY (UserId) REFERENCES dbo.Users(UserId),
        CONSTRAINT FK_PaymentTransactions_Packages FOREIGN KEY (PackageId) REFERENCES dbo.ServicePackages(PackageId)
    );

    CREATE NONCLUSTERED INDEX IX_PaymentTransactions_OrderCode ON dbo.PaymentTransactions (OrderCode);
    CREATE NONCLUSTERED INDEX IX_PaymentTransactions_UserId ON dbo.PaymentTransactions (UserId);
END
GO

-- 4. BẢNG NHẬT KÝ BIẾN ĐỘNG HẠN MỨC (QuotaAuditLogs)
IF OBJECT_ID(N'dbo.QuotaAuditLogs', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.QuotaAuditLogs (
        AuditId BIGINT IDENTITY(1,1) NOT NULL,
        UserId UNIQUEIDENTIFIER NOT NULL,
        ChangeAmountMinutes INT NOT NULL,      -- Dương (+): Mua thêm; Âm (-): Đã dùng xử lý video
        BalanceBefore INT NOT NULL,
        BalanceAfter INT NOT NULL,
        ChangeReason NVARCHAR(100) NOT NULL,    -- 'PAYMENT_TOPUP', 'VIDEO_PROCESSING_DEDUCTION', 'REFUND'
        ReferenceId NVARCHAR(100) NULL,        -- TransactionId hoặc VideoId
        CreatedAt DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT PK_QuotaAuditLogs PRIMARY KEY CLUSTERED (AuditId),
        CONSTRAINT FK_QuotaAuditLogs_Users FOREIGN KEY (UserId) REFERENCES dbo.Users(UserId)
    );
END
GO
```

---

### 4.2. T-SQL Stored Procedure: Tạo đơn thanh toán chờ duyệt

```sql
-- ============================================================================
-- STORED PROCEDURE: sp_CreatePendingPayment
-- MỤC ĐÍCH: Ghi nhận đơn hàng thanh toán mới ở trạng thái PENDING
-- ============================================================================
IF OBJECT_ID(N'dbo.sp_CreatePendingPayment', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_CreatePendingPayment;
GO

CREATE PROCEDURE dbo.sp_CreatePendingPayment
    @OrderCode BIGINT,
    @UserId UNIQUEIDENTIFIER,
    @PackageId INT,
    @Amount DECIMAL(18, 2),
    @MinutesToAdd INT
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        INSERT INTO dbo.PaymentTransactions (
            OrderCode, UserId, PackageId, Amount, MinutesToAdd, PaymentStatus, CreatedAt, UpdatedAt
        )
        VALUES (
            @OrderCode, @UserId, @PackageId, @Amount, @MinutesToAdd, 'PENDING', GETUTCDATE(), GETUTCDATE()
        );

        COMMIT TRANSACTION;
        SELECT 1 AS IsSuccess, N'Đã khởi tạo đơn hàng thành công' AS Message;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;

        DECLARE @ErrMsg NVARCHAR(4000) = ERROR_MESSAGE();
        RAISERROR (@ErrMsg, 16, 1);
    END CATCH
END
GO
```

---

### 4.3. T-SQL Stored Procedure Cốt Lõi: Xử lý Webhook PayOS (Atomicity, Idempotency & Auto Quota Credit)

Stored Procedure này là điểm chốt bảo mật quan trọng nhất của hệ thống tài chính SaaS:
1. **Kiểm tra tính trùng lặp (Idempotency):** Nếu Webhook gửi lại nhiều lần cho cùng một mã đơn `OrderCode`, hệ thống không cộng dồn thêm hạn mức.
2. **Giao dịch Nguyên tử (Transaction Atomicity):** Toàn bộ thao tác cập nhật trạng thái đơn hàng sang `PAID`, cộng số phút vào bảng `UserQuotas`, và ghi nhật ký kiểm toán `QuotaAuditLogs` nằm trọn trong 1 Transaction duy nhất. Nếu có lỗi, tất cả bị ROLLBACK hoàn toàn.

```sql
-- ============================================================================
-- STORED PROCEDURE: sp_ProcessPayOSWebhook
-- MỤC ĐÍCH: Xử lý Webhook từ PayOS an toàn tuyệt đối, chống trùng lặp (Idempotency)
-- và tự động cộng dồn phút Quota cho người dùng trên SQL Server.
-- ============================================================================
IF OBJECT_ID(N'dbo.sp_ProcessPayOSWebhook', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_ProcessPayOSWebhook;
GO

CREATE PROCEDURE dbo.sp_ProcessPayOSWebhook
    @OrderCode BIGINT,
    @PayOSTransactionId NVARCHAR(100),
    @RawPayload NVARCHAR(MAX)
AS
BEGIN
    SET NOCOUNT ON;

    -- Thiết lập mức cô lập giao dịch cao để ngăn ngừa xung đột đồng thời (Concurrency)
    SET TRANSACTION ISOLATION LEVEL READ COMMITTED;

    BEGIN TRY
        BEGIN TRANSACTION;

        DECLARE @UserId UNIQUEIDENTIFIER;
        DECLARE @CurrentStatus NVARCHAR(30);
        DECLARE @MinutesToAdd INT;
        DECLARE @CurrentBalance INT;

        -- 1. Khóa bản ghi giao dịch bằng UPDLOCK, ROWLOCK để kiểm soát đồng thời
        SELECT 
            @UserId = UserId,
            @CurrentStatus = PaymentStatus,
            @MinutesToAdd = MinutesToAdd
        FROM dbo.PaymentTransactions WITH (UPDLOCK, ROWLOCK)
        WHERE OrderCode = @OrderCode;

        -- 2. Kiểm tra nếu đơn hàng không tồn tại
        IF @UserId IS NULL
        BEGIN
            ROLLBACK TRANSACTION;
            SELECT 0 AS IsSuccess, N'ORDER_NOT_FOUND' AS StatusCode, N'Không tìm thấy mã đơn hàng này trong hệ thống' AS Message;
            RETURN;
        END

        -- 3. XỬ LÝ IDEMPOTENCY: Nếu đơn hàng ĐÃ ĐƯỢC XỬ LÝ (PAID) trước đó
        IF @CurrentStatus = 'PAID'
        BEGIN
            -- Webhook bị gửi lặp lại bởi nhà mạng hoặc PayOS retry
            -- Lập tức COMMIT và trả về thành công an toàn, KHÔNG cộng thêm phút lần hai!
            COMMIT TRANSACTION;
            SELECT 1 AS IsSuccess, N'ALREADY_PROCESSED' AS StatusCode, N'Đơn hàng này đã được thanh toán và cộng hạn mức trước đó (Idempotent Hit)' AS Message;
            RETURN;
        END

        -- 4. Nếu đơn hàng đang PENDING: Tiến hành cập nhật trạng thái PAID
        UPDATE dbo.PaymentTransactions
        SET 
            PaymentStatus = 'PAID',
            PayOSTransactionId = @PayOSTransactionId,
            RawWebhookPayload = @RawPayload,
            PaidAt = GETUTCDATE(),
            UpdatedAt = GETUTCDATE()
        WHERE OrderCode = @OrderCode;

        -- 5. Lấy số dư Quota hiện tại và khóa dòng trong UserQuotas
        SELECT @CurrentBalance = RemainingMinutes
        FROM dbo.UserQuotas WITH (UPDLOCK, ROWLOCK)
        WHERE UserId = @UserId;

        -- Nếu tài khoản chưa có bản ghi Quota, khởi tạo mới
        IF @CurrentBalance IS NULL
        BEGIN
            INSERT INTO dbo.UserQuotas (UserId, TotalPurchasedMinutes, RemainingMinutes, UsedMinutes, UpdatedAt)
            VALUES (@UserId, @MinutesToAdd, @MinutesToAdd, 0, GETUTCDATE());
            
            SET @CurrentBalance = 0;
        END
        ELSE
        BEGIN
            -- 6. Tự động CỘNG DỒN số phút Quota vào tài khoản người dùng
            UPDATE dbo.UserQuotas
            SET 
                RemainingMinutes = RemainingMinutes + @MinutesToAdd,
                TotalPurchasedMinutes = TotalPurchasedMinutes + @MinutesToAdd,
                UpdatedAt = GETUTCDATE()
            WHERE UserId = @UserId;
        END

        -- 7. Ghi nhận lịch sử biến động số dư vào bảng Audit Log minh bạch
        INSERT INTO dbo.QuotaAuditLogs (
            UserId, ChangeAmountMinutes, BalanceBefore, BalanceAfter, ChangeReason, ReferenceId, CreatedAt
        )
        VALUES (
            @UserId,
            @MinutesToAdd,
            @CurrentBalance,
            (@CurrentBalance + @MinutesToAdd),
            N'PAYMENT_TOPUP',
            CAST(@OrderCode AS NVARCHAR(50)),
            GETUTCDATE()
        );

        -- 8. Hoàn tất toàn bộ chuỗi thay đổi một cách nguyên tử
        COMMIT TRANSACTION;

        SELECT 
            1 AS IsSuccess, 
            N'SUCCESS' AS StatusCode, 
            N'Giao dịch thanh toán hợp lệ. Đã cộng thành công ' + CAST(@MinutesToAdd AS NVARCHAR(20)) + N' phút Quota vào CSDL.' AS Message,
            @UserId AS UserId,
            (@CurrentBalance + @MinutesToAdd) AS NewRemainingMinutes;

    END TRY
    BEGIN CATCH
        -- Bất kỳ lỗi nào phát sinh đều được Rollback nguyên trạng
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;

        DECLARE @ErrorText NVARCHAR(4000) = ERROR_MESSAGE();
        RAISERROR (@ErrorText, 16, 1);
    END CATCH
END
GO
```

---

## 5. BIỂU ĐỒ TUẦN TỰ THANH TOÁN VÀ XỬ LÝ WEBHOOK (MERMAID SEQUENCE DIAGRAM)

```mermaid
sequenceDiagram
    autonumber
    actor Customer as Khách hàng (Customer)
    participant Client as Frontend (Checkout UI)
    participant Backend as Backend SaaS API
    participant PayOS as Cổng thanh toán (PayOS)
    participant DB as Microsoft SQL Server (SSMS)
    participant Bank as Ngân hàng / App VietQR

    Customer->>Client: Bấm "Mua gói cước Creator 120 phút"
    Client->>Backend: POST /api/v1/payments/create-checkout (packageId)
    Backend->>DB: EXEC sp_CreatePendingPayment (OrderCode: 261020261)
    DB-->>Backend: Ghi nhận Order PENDING thành công
    Backend->>PayOS: Gọi API tạo thanh toán (OrderCode, 299000 VND)
    PayOS-->>Backend: Trả về Payment Link & VietQR Data
    Backend-->>Client: Hiển thị VietQR Modal kèm hướng dẫn
    Customer->>Bank: Quét mã VietQR trên App Ngân hàng & Chuyển tiền
    Bank->>PayOS: Giao dịch thành công qua NAPAS 247
    
    Note over PayOS, Backend: BẮN WEBHOOK CALLBACK KÈM CHỮ KÝ BẢO MẬT
    PayOS->>Backend: POST /api/v1/payments/payos-webhook (Body + Signature)
    Backend->>Backend: Xác thực HMAC-SHA256 (Checksum Key) == TRUE
    
    Note over Backend, DB: THỰC THI STORED PROCEDURE KẾT HỢP TRANSACTION
    Backend->>DB: EXEC sp_ProcessPayOSWebhook @OrderCode, @PayOSTransactionId
    
    critical Quá trình xử lý nguyên tử (Atomicity & Idempotency)
        DB->>DB: Khóa bản ghi đơn hàng (UPDLOCK)
        alt Đơn hàng đang PENDING (Lần đầu nhận Webhook)
            DB->>DB: Cập nhật PaymentTransactions -> 'PAID'
            DB->>DB: Cộng dồn Quota: RemainingMinutes += 120
            DB->>DB: Ghi bản ghi QuotaAuditLogs (+120 phút)
            DB->>DB: COMMIT TRANSACTION (Thành công tuyệt đối)
        else Đơn hàng đã PAID (Webhook trùng lặp do mạng thử lại)
            DB->>DB: Phát hiện Idempotency Hit -> Bỏ qua cộng phút!
            DB->>DB: COMMIT TRANSACTION (Không cộng trùng)
        end
    end

    DB-->>Backend: Xác nhận cập nhật CSDL thành công
    Backend-->>PayOS: 200 OK (Xác nhận đã xử lý Webhook)
    Backend->>Client: WebSocket Push Event: {type: "PAYMENT_SUCCESS", quotaAdded: 120}
    Client-->>Customer: Hiển thị Popup chúc mừng & Cập nhật số dư 120 phút trên giao diện!
```

---

## 6. ĐẶC TẢ GIAO DIỆN LẬP TRÌNH ỨNG DỤNG (API SPECIFICATIONS)

### 6.1. `POST /api/v1/payments/create-checkout`
* **Mục đích:** Khách hàng khởi tạo yêu cầu thanh toán mua gói phút.
* **Headers:** `Authorization: Bearer <Session_Token>`
* **Request Body:**
```json
{
  "packageId": 2,
  "paymentChannel": "PAYOS_VIETQR"
}
```
* **Response Body (`201 Created`):**
```json
{
  "success": true,
  "data": {
    "orderCode": 2026102601,
    "amount": 299000,
    "packageName": "Gói Nhà Sáng Tạo",
    "quotaMinutes": 120,
    "checkoutUrl": "https://pay.payos.vn/web/a38f729b...",
    "qrCodeString": "00020101021238540010A000000727...",
    "expiresAt": "2026-10-26T19:15:00Z"
  }
}
```

### 6.2. `POST /api/v1/payments/payos-webhook`
* **Mục đích:** Cổng thanh toán PayOS gọi callback khi có giao dịch tiền vào tài khoản.
* **Quyền truy cập:** Công khai (Xác thực qua HMAC SHA256 Signature).
* **Payload từ PayOS (Webhook Request Body):**
```json
{
  "code": "00",
  "desc": "success",
  "data": {
    "orderCode": 2026102601,
    "amount": 299000,
    "description": "THANH TOAN DON HANG 2026102601",
    "accountNumber": "1028374628",
    "reference": "FT26299104820",
    "transactionDateTime": "2026-10-26 18:45:00",
    "currency": "VND",
    "paymentLinkId": "link_83912a",
    "code": "00"
  },
  "signature": "7f8b919d3f10123cbba4e73819fa00bc1928471e9821a7c3902910fae120bc93"
}
```
* **Phản hồi từ SaaS Backend về PayOS (`200 OK`):**
```json
{
  "success": true,
  "message": "Webhook processed successfully"
}
```

---

## 7. YÊU CẦU PHI CHỨC NĂNG VÀ AN TOÀN TÀI CHÍNH (FINANCIAL INTEGRITY & SECURITY)

1. **Chuẩn chống trùng lặp (Idempotency Guarantee):** 
   * Thuật toán kiểm soát trạng thái giao dịch với `UPDLOCK` trên SQL Server đảm bảo nếu PayOS kích hoạt Webhook 10 lần liên tục vì lỗi mạng, số phút Quota của khách hàng chỉ được cộng **đúng 1 lần duy nhất**.
2. **Bảo vệ tính toàn vẹn chữ ký số (Checksum Verification):**
   * Mọi dữ liệu Webhook gửi đến đều phải trải qua bước kiểm tra chữ ký HMAC-SHA256 với khóa bí mật lưu trữ trong biến môi trường bảo mật của máy chủ. Bất kỳ request nào không hợp lệ đều bị ngắt ngay từ tầng Gateway.
3. **Nhật ký kiểm toán tài chính (Audit Trail):**
   * Mọi biến động tăng/giảm Quota thời lượng đều được ghi nhận vĩnh viễn vào bảng `QuotaAuditLogs` với số dư trước, số dư sau, thời điểm và mã tham chiếu giao dịch để phục vụ đối soát tài chính và giải quyết khiếu nại.
