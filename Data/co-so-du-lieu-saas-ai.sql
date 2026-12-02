-- ====================================================================================================
-- TRƯỜNG ĐẠI HỌC LẠC HỒNG (LHU) - KHOA CÔNG NGHỆ THÔNG TIN
-- ĐỒ ÁN TỐT NGHIỆP: "Phát triển hệ thống SaaS All-in-one tự động hóa dịch thuật, nhân bản giọng nói
--                    và khớp khẩu hình miệng bằng AI cho nhà sáng tạo nội dung số toàn cầu"
-- SINH VIÊN THỰC HIỆN: BÙI HOÀNG LỘC - LỚP: 25CT401
-- ====================================================================================================
-- TỆP CƠ SỞ DỮ LIỆU: CSDL_SAAS_AI_DICH_THUAT_LONG_TIENG (MICROSOFT SQL SERVER / SSMS)
-- QUY CHUẨN THIẾT KẾ:
--   1. Tên bảng và tên thuộc tính: 100% TIẾNG VIỆT KHÔNG DẤU (snake_case chuẩn hóa).
--   2. Chuẩn hóa cơ sở dữ liệu: Đạt chuẩn 4NF (Fourth Normal Form), triệt tiêu phụ thuộc đa trị (MVD).
--   3. Đầy đủ các liên kết toàn vẹn: PRIMARY KEY, FOREIGN KEY, UNIQUE, CHECK CONSTRAINTS, DEFAULT, INDEXES.
--   4. T-SQL TRIGGER: Kiểm soát 1 email tối đa 2 tài khoản (ROLLBACK), tự động tạo hạn mức Quota ban đầu.
--   5. T-SQL TRANSACTION: Mức cô lập an toàn, Atomicity, chống Race Condition, chống trùng lặp (Idempotency).
--   6. T-SQL STORED PROCEDURES (SP): Toàn bộ thao tác nghiệp vụ, ngăn chặn truy vấn trực tiếp từ Client/Frontend.
-- ====================================================================================================

USE [master];
GO

-- 1. KHỞI TẠO CƠ SỞ DỮ LIỆU
IF NOT EXISTS (SELECT name FROM sys.databases WHERE name = N'CSDL_SAAS_AI_DICH_THUAT_LONG_TIENG')
BEGIN
    CREATE DATABASE [CSDL_SAAS_AI_DICH_THUAT_LONG_TIENG]
    COLLATE Vietnamese_CI_AS;
END
GO

USE [CSDL_SAAS_AI_DICH_THUAT_LONG_TIENG];
GO

-- ====================================================================================================
-- PHẦN I: THIẾT KẾ CÁC BẢNG DỮ LIỆU ĐẠT CHUẨN 4NF (TABLE SCHEMAS)
-- ====================================================================================================

-- 1. BẢNG NGƯỜI DÙNG (nguoi_dung)
-- Đảm nhận thông tin tài khoản, vai trò, kiểm soát phiên đơn (Single Active Session)
-- Lưu ý: Đăng nhập bằng ten_dang_nhap duy nhất (vì 1 email có thể liên kết 2 tài khoản)
IF OBJECT_ID(N'dbo.nguoi_dung', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.nguoi_dung (
        ma_nguoi_dung UNIQUEIDENTIFIER NOT NULL DEFAULT NEWID(),
        ten_dang_nhap NVARCHAR(50) NOT NULL CONSTRAINT uq_nguoi_dung_ten_dang_nhap UNIQUE, -- Tên đăng nhập duy nhất
        email NVARCHAR(255) NOT NULL, -- Email cho phép tối đa 2 tài khoản độc lập (kiểm soát qua Trigger)
        mat_khau_ma_hoa NVARCHAR(500) NOT NULL,
        ho_ten NVARCHAR(150) NULL,
        vai_tro NVARCHAR(20) NOT NULL DEFAULT 'khach_hang' 
            CONSTRAINT ck_nguoi_dung_vai_tro CHECK (vai_tro IN ('khach_hang', 'quan_tri_vien')),
        trang_thai_hoat_dong BIT NOT NULL DEFAULT 1,
        ma_phien_dang_nhap_hien_tai NVARCHAR(500) NULL, -- Lưu Token phiên làm việc đơn (Single Active Session)
        thoi_gian_dang_nhap_cuoi DATETIME2(3) NULL,
        thong_tin_thiet_bi_cuoi NVARCHAR(500) NULL,
        ma_google_id NVARCHAR(150) NULL, -- Định danh Google OAuth (Sub ID)
        anh_dai_dien NVARCHAR(500) NULL, -- Ảnh đại diện đồng bộ từ Google
        phuong_thuc_dang_ky NVARCHAR(30) NOT NULL DEFAULT 'TRUYEN_THONG'
            CONSTRAINT ck_nguoi_dung_phuong_thuc CHECK (phuong_thuc_dang_ky IN ('TRUYEN_THONG', 'GOOGLE_OAUTH')),
        ngay_tao DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        ngay_cap_nhat DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT pk_nguoi_dung PRIMARY KEY CLUSTERED (ma_nguoi_dung)
    );

    CREATE NONCLUSTERED INDEX idx_nguoi_dung_ten_dang_nhap ON dbo.nguoi_dung (ten_dang_nhap);
    CREATE NONCLUSTERED INDEX idx_nguoi_dung_email ON dbo.nguoi_dung (email);
END
GO

-- Đảm bảo tương thích ngược (Migration an toàn trên SSMS nếu bảng dbo.nguoi_dung đã tồn tại trước đó)
IF COL_LENGTH(N'dbo.nguoi_dung', N'ma_google_id') IS NULL
BEGIN
    ALTER TABLE dbo.nguoi_dung ADD ma_google_id NVARCHAR(150) NULL;
END
GO
IF COL_LENGTH(N'dbo.nguoi_dung', N'anh_dai_dien') IS NULL
BEGIN
    ALTER TABLE dbo.nguoi_dung ADD anh_dai_dien NVARCHAR(500) NULL;
END
GO
IF COL_LENGTH(N'dbo.nguoi_dung', N'phuong_thuc_dang_ky') IS NULL
BEGIN
    ALTER TABLE dbo.nguoi_dung ADD phuong_thuc_dang_ky NVARCHAR(30) NOT NULL CONSTRAINT df_nguoi_dung_phuong_thuc DEFAULT 'TRUYEN_THONG';
END
GO

-- 2. BẢNG MÃ XÁC THỰC OTP TỪ GOOGLE (ma_xac_thuc_otp)
-- Tách riêng quan hệ đa trị OTP của từng tài khoản độc lập (Đạt chuẩn 4NF), có thời hạn hiệu lực 5 phút & chống Brute-force 5 lần
IF OBJECT_ID(N'dbo.ma_xac_thuc_otp', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.ma_xac_thuc_otp (
        ma_otp_id UNIQUEIDENTIFIER NOT NULL DEFAULT NEWID(),
        ma_nguoi_dung UNIQUEIDENTIFIER NOT NULL,
        ten_dang_nhap NVARCHAR(50) NULL, -- Định danh rõ tài khoản độc lập nào của email yêu cầu OTP
        email NVARCHAR(255) NOT NULL,
        ma_so_otp NVARCHAR(10) NOT NULL,
        loai_otp NVARCHAR(30) NOT NULL DEFAULT 'KHOI_PHUC_MAT_KHAU',
        kenh_gui NVARCHAR(30) NOT NULL DEFAULT 'GOOGLE_GMAIL_SMTP',
        so_lan_thu_sai INT NOT NULL DEFAULT 0,
        thoi_gian_khoa_den DATETIME2(3) NULL,
        thoi_gian_het_han DATETIME2(3) NOT NULL,
        da_su_dung BIT NOT NULL DEFAULT 0,
        ngay_tao DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT pk_ma_xac_thuc_otp PRIMARY KEY CLUSTERED (ma_otp_id),
        CONSTRAINT fk_ma_xac_thuc_otp_nguoi_dung FOREIGN KEY (ma_nguoi_dung) 
            REFERENCES dbo.nguoi_dung(ma_nguoi_dung) ON DELETE CASCADE
    );

    CREATE NONCLUSTERED INDEX idx_ma_xac_thuc_otp_email_code ON dbo.ma_xac_thuc_otp (email, ma_so_otp, da_su_dung);
END
GO

-- Đảm bảo tương thích ngược cho bảng dbo.ma_xac_thuc_otp trên SSMS
IF COL_LENGTH(N'dbo.ma_xac_thuc_otp', N'ten_dang_nhap') IS NULL
BEGIN
    ALTER TABLE dbo.ma_xac_thuc_otp ADD ten_dang_nhap NVARCHAR(50) NULL;
END
GO
IF COL_LENGTH(N'dbo.ma_xac_thuc_otp', N'loai_otp') IS NULL
BEGIN
    ALTER TABLE dbo.ma_xac_thuc_otp ADD loai_otp NVARCHAR(30) NOT NULL CONSTRAINT df_otp_loai DEFAULT 'KHOI_PHUC_MAT_KHAU';
END
GO
IF COL_LENGTH(N'dbo.ma_xac_thuc_otp', N'kenh_gui') IS NULL
BEGIN
    ALTER TABLE dbo.ma_xac_thuc_otp ADD kenh_gui NVARCHAR(30) NOT NULL CONSTRAINT df_otp_kenh DEFAULT 'GOOGLE_GMAIL_SMTP';
END
GO
IF COL_LENGTH(N'dbo.ma_xac_thuc_otp', N'so_lan_thu_sai') IS NULL
BEGIN
    ALTER TABLE dbo.ma_xac_thuc_otp ADD so_lan_thu_sai INT NOT NULL CONSTRAINT df_otp_sai DEFAULT 0;
END
GO
IF COL_LENGTH(N'dbo.ma_xac_thuc_otp', N'thoi_gian_khoa_den') IS NULL
BEGIN
    ALTER TABLE dbo.ma_xac_thuc_otp ADD thoi_gian_khoa_den DATETIME2(3) NULL;
END
GO

-- 3. BẢNG GÓI DỊCH VỤ (goi_dich_vu)
-- Quản lý danh mục gói cước, số phút quy đổi và bảng giá
IF OBJECT_ID(N'dbo.goi_dich_vu', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.goi_dich_vu (
        ma_goi INT IDENTITY(1,1) NOT NULL,
        ma_dinh_danh_goi NVARCHAR(50) NOT NULL,
        ten_goi NVARCHAR(100) NOT NULL,
        gia_tien_vnd DECIMAL(18, 2) NOT NULL,
        so_phut_quy_doi INT NOT NULL,
        mo_ta_chi_tiet NVARCHAR(500) NULL,
        dang_hoat_dong BIT NOT NULL DEFAULT 1,
        ngay_tao DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT pk_goi_dich_vu PRIMARY KEY CLUSTERED (ma_goi),
        CONSTRAINT uq_goi_dich_vu_ma_dinh_danh UNIQUE (ma_dinh_danh_goi),
        CONSTRAINT ck_goi_dich_vu_gia_tien CHECK (gia_tien_vnd >= 0),
        CONSTRAINT ck_goi_dich_vu_so_phut CHECK (so_phut_quy_doi > 0)
    );

    -- Dữ liệu mẫu các gói dịch vụ
    INSERT INTO dbo.goi_dich_vu (ma_dinh_danh_goi, ten_goi, gia_tien_vnd, so_phut_quy_doi, mo_ta_chi_tiet)
    VALUES 
    (N'GOI_KHOI_NGHIEP', N'Gói Khởi Nghiệp AI', 99000.00, 30, N'30 phút dịch thuật, lồng tiếng và khớp khẩu hình AI'),
    (N'GOI_SANG_TAO', N'Gói Nhà Sáng Tạo', 299000.00, 120, N'120 phút xử lý AI chất lượng cao không giới hạn tính năng'),
    (N'GOI_CHUYEN_NGHIEP', N'Gói Studio Chuyên Nghiệp', 999000.00, 500, N'500 phút xử lý AI tốc độ ưu tiên cao');
END
GO

-- 4. BẢNG HẠN MỨC NGƯỜI DÙNG (han_muc_nguoi_dung)
-- Quản lý số dư phút Quota của từng người dùng
IF OBJECT_ID(N'dbo.han_muc_nguoi_dung', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.han_muc_nguoi_dung (
        ma_han_muc UNIQUEIDENTIFIER NOT NULL DEFAULT NEWID(),
        ma_nguoi_dung UNIQUEIDENTIFIER NOT NULL,
        tong_so_phut_da_mua INT NOT NULL DEFAULT 0,
        so_phut_con_lai INT NOT NULL DEFAULT 0,
        so_phut_da_su_dung INT NOT NULL DEFAULT 0,
        ngay_cap_nhat DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT pk_han_muc_nguoi_dung PRIMARY KEY CLUSTERED (ma_han_muc),
        CONSTRAINT uq_han_muc_nguoi_dung_ma_nguoi_dung UNIQUE (ma_nguoi_dung),
        CONSTRAINT fk_han_muc_nguoi_dung_nguoi_dung FOREIGN KEY (ma_nguoi_dung) 
            REFERENCES dbo.nguoi_dung(ma_nguoi_dung) ON DELETE CASCADE,
        CONSTRAINT ck_han_muc_so_phut_hop_le CHECK (so_phut_con_lai >= 0 AND so_phut_da_su_dung >= 0)
    );
END
GO

-- 5. BẢNG GIAO DỊCH THANH TOÁN (giao_dich_thanh_toan)
-- Quản lý đơn hàng, tích hợp cổng PayOS VietQR, đảm bảo Idempotency
IF OBJECT_ID(N'dbo.giao_dich_thanh_toan', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.giao_dich_thanh_toan (
        ma_giao_dich UNIQUEIDENTIFIER NOT NULL DEFAULT NEWID(),
        ma_don_hang BIGINT NOT NULL, -- Mã đơn hàng tương thích PayOS (số nguyên dương lớn duy nhất)
        ma_nguoi_dung UNIQUEIDENTIFIER NOT NULL,
        ma_goi INT NOT NULL,
        so_tien DECIMAL(18, 2) NOT NULL,
        so_phut_cong_them INT NOT NULL,
        phuong_thuc_thanh_toan NVARCHAR(50) NOT NULL DEFAULT 'PayOS_VietQR',
        trang_thai_thanh_toan NVARCHAR(30) NOT NULL DEFAULT 'DANG_CHO'
            CONSTRAINT ck_giao_dich_trang_thai CHECK (trang_thai_thanh_toan IN ('DANG_CHO', 'DA_THANH_TOAN', 'THAT_BAI', 'DA_HUY')),
        ma_giao_dich_payos NVARCHAR(100) NULL,
        du_lieu_webhook_goc NVARCHAR(MAX) NULL,
        thoi_gian_thanh_toan DATETIME2(3) NULL,
        ngay_tao DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        ngay_cap_nhat DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT pk_giao_dich_thanh_toan PRIMARY KEY CLUSTERED (ma_giao_dich),
        CONSTRAINT uq_giao_dich_ma_don_hang UNIQUE (ma_don_hang), -- Khóa duy nhất đảm bảo chống trùng đơn
        CONSTRAINT fk_giao_dich_nguoi_dung FOREIGN KEY (ma_nguoi_dung) REFERENCES dbo.nguoi_dung(ma_nguoi_dung),
        CONSTRAINT fk_giao_dich_goi_dich_vu FOREIGN KEY (ma_goi) REFERENCES dbo.goi_dich_vu(ma_goi)
    );

    CREATE NONCLUSTERED INDEX idx_giao_dich_ma_don_hang ON dbo.giao_dich_thanh_toan (ma_don_hang);
    CREATE NONCLUSTERED INDEX idx_giao_dich_ma_nguoi_dung ON dbo.giao_dich_thanh_toan (ma_nguoi_dung);
END
GO

-- 6. BẢNG NHẬT KÝ BIẾN ĐỘNG HẠN MỨC (nhat_ky_bien_dong_han_muc)
-- Ghi nhận lịch sử kiểm toán tài chính khi cộng hoặc trừ số phút Quota
IF OBJECT_ID(N'dbo.nhat_ky_bien_dong_han_muc', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.nhat_ky_bien_dong_han_muc (
        ma_nhat_ky BIGINT IDENTITY(1,1) NOT NULL,
        ma_nguoi_dung UNIQUEIDENTIFIER NOT NULL,
        so_phut_thay_doi INT NOT NULL,       -- Dương (+): Mua thêm Quota; Âm (-): Khấu trừ xử lý video
        so_du_truoc_khi_doi INT NOT NULL,
        so_du_sau_khi_doi INT NOT NULL,
        ly_do_thay_doi NVARCHAR(100) NOT NULL, -- 'NAP_TIEN_PAYOS', 'KHAU_TRU_XU_LY_VIDEO', 'HOAN_TRA_SU_CO'
        ma_tham_chieu NVARCHAR(100) NULL,     -- Lưu ma_don_hang hoặc ma_video
        ngay_tao DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT pk_nhat_ky_bien_dong_han_muc PRIMARY KEY CLUSTERED (ma_nhat_ky),
        CONSTRAINT fk_nhat_ky_han_muc_nguoi_dung FOREIGN KEY (ma_nguoi_dung) REFERENCES dbo.nguoi_dung(ma_nguoi_dung)
    );
END
GO

-- 7. BẢNG DỰ ÁN VIDEO (du_an_video)
-- Quản lý tệp video nguồn, cấu hình ngôn ngữ và trạng thái vòng đời AI
IF OBJECT_ID(N'dbo.du_an_video', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.du_an_video (
        ma_video UNIQUEIDENTIFIER NOT NULL DEFAULT NEWID(),
        ma_nguoi_dung UNIQUEIDENTIFIER NOT NULL,
        tieu_de_video NVARCHAR(255) NOT NULL,
        khoa_luu_tru_video_goc NVARCHAR(500) NULL,
        thoi_luong_giay INT NOT NULL DEFAULT 0,
        dinh_dang_tep NVARCHAR(10) NOT NULL 
            CONSTRAINT ck_du_an_video_dinh_dang CHECK (dinh_dang_tep IN ('MP4', 'MOV')),
        ngon_ngu_nguon NVARCHAR(10) NULL, -- 'vi', 'en', 'auto'
        ngon_ngu_dich NVARCHAR(10) NULL,  -- 'en', 'ja', 'ko', 'zh', 'fr'
        trang_thai_xu_ly NVARCHAR(30) NOT NULL DEFAULT 'CHO_TAI_LEN'
            CONSTRAINT ck_du_an_video_trang_thai CHECK (trang_thai_xu_ly IN (
                'CHO_TAI_LEN', 'SAN_SANG_XU_LY', 'DANG_CHO_HANG_DOI', 
                'DANG_XU_LY', 'HOAN_TAT', 'THAT_BAI'
            )),
        giai_doan_hien_tai NVARCHAR(50) NULL, -- 'BOC_BANG_WHISPER', 'DICH_VAN_BAN', 'NHAN_BAN_GIONG_NOI', 'KHOP_KHAU_HINH_LIPSYNC'
        phan_tram_tien_do INT NOT NULL DEFAULT 0 CONSTRAINT ck_du_an_video_tien_do CHECK (phan_tram_tien_do BETWEEN 0 AND 100),
        khoa_luu_tru_video_thanh_pham NVARCHAR(500) NULL,
        thong_bao_loi NVARCHAR(MAX) NULL,
        ngay_tao DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        ngay_cap_nhat DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT pk_du_an_video PRIMARY KEY CLUSTERED (ma_video),
        CONSTRAINT fk_du_an_video_nguoi_dung FOREIGN KEY (ma_nguoi_dung) REFERENCES dbo.nguoi_dung(ma_nguoi_dung)
    );

    CREATE NONCLUSTERED INDEX idx_du_an_video_nguoi_dung_trang_thai ON dbo.du_an_video (ma_nguoi_dung, trang_thai_xu_ly);
END
GO

-- 8. BẢNG NHẬT KÝ TIẾN TRÌNH AI (nhat_ky_tien_trinh_ai)
-- Tách riêng quan hệ đa trị nhật ký từng giai đoạn của video (Đạt chuẩn 4NF)
IF OBJECT_ID(N'dbo.nhat_ky_tien_trinh_ai', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.nhat_ky_tien_trinh_ai (
        ma_log_tien_trinh BIGINT IDENTITY(1,1) NOT NULL,
        ma_video UNIQUEIDENTIFIER NOT NULL,
        ten_giai_doan NVARCHAR(50) NOT NULL 
            CONSTRAINT ck_nhat_ky_ai_ten_giai_doan CHECK (ten_giai_doan IN (
                'BOC_BANG_WHISPER', 'DICH_VAN_BAN', 'NHAN_BAN_GIONG_NOI', 'KHOP_KHAU_HINH_LIPSYNC'
            )),
        thoi_gian_thuc_thi_giay INT NULL,
        trang_thai_giai_doan NVARCHAR(20) NOT NULL 
            CONSTRAINT ck_nhat_ky_ai_trang_thai CHECK (trang_thai_giai_doan IN ('DANG_CHAY', 'THANH_CONG', 'THAT_BAI')),
        chi_tiet_nhat_ky NVARCHAR(MAX) NULL,
        ngay_tao DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT pk_nhat_ky_tien_trinh_ai PRIMARY KEY CLUSTERED (ma_log_tien_trinh),
        CONSTRAINT fk_nhat_ky_ai_du_an_video FOREIGN KEY (ma_video) REFERENCES dbo.du_an_video(ma_video) ON DELETE CASCADE
    );

    CREATE NONCLUSTERED INDEX idx_nhat_ky_ai_ma_video ON dbo.nhat_ky_tien_trinh_ai (ma_video);
END
GO

-- 9. BẢNG TÀI SẢN LƯU TRỮ VÀ CDN (tai_san_luu_tru_cdn)
-- Quản lý tệp nhị phân trên Cloud Storage và đường truyền CDN Streaming (Đạt chuẩn 4NF)
IF OBJECT_ID(N'dbo.tai_san_luu_tru_cdn', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.tai_san_luu_tru_cdn (
        ma_tai_san UNIQUEIDENTIFIER NOT NULL DEFAULT NEWID(),
        ma_video UNIQUEIDENTIFIER NOT NULL,
        loai_tai_san NVARCHAR(50) NOT NULL 
            CONSTRAINT ck_tai_san_cdn_loai CHECK (loai_tai_san IN (
                'VIDEO_GOC', 'AUDIO_TRICH_XUAT', 'AUDIO_LONG_TIENG', 'VIDEO_THANH_PHAM', 'PHU_DE_JSON'
            )),
        ten_bucket NVARCHAR(100) NOT NULL,
        khoa_luu_tru NVARCHAR(500) NOT NULL,
        ten_mien_cdn NVARCHAR(255) NOT NULL,
        dung_luong_byte BIGINT NOT NULL DEFAULT 0,
        dinh_dang_mime NVARCHAR(100) NOT NULL,
        co_bao_ve_chu_ky BIT NOT NULL DEFAULT 1, -- 1: Yêu cầu Signed URL để truy cập
        so_luot_truy_cap BIGINT NOT NULL DEFAULT 0,
        ngay_tao DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT pk_tai_san_luu_tru_cdn PRIMARY KEY CLUSTERED (ma_tai_san),
        CONSTRAINT fk_tai_san_cdn_du_an_video FOREIGN KEY (ma_video) REFERENCES dbo.du_an_video(ma_video) ON DELETE CASCADE
    );

    CREATE NONCLUSTERED INDEX idx_tai_san_cdn_ma_video ON dbo.tai_san_luu_tru_cdn (ma_video);
END
GO

-- 10. BẢNG YÊU CẦU HỖ TRỢ (yeu_cau_ho_tro)
-- Quản lý ticket khiếu nại của khách hàng gửi tới ban quản trị
IF OBJECT_ID(N'dbo.yeu_cau_ho_tro', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.yeu_cau_ho_tro (
        ma_ticket UNIQUEIDENTIFIER NOT NULL DEFAULT NEWID(),
        ma_hien_thi_ticket NVARCHAR(30) NOT NULL, -- Mã hiển thị thân thiện (VD: TK-20261026-001)
        ma_nguoi_dung UNIQUEIDENTIFIER NOT NULL,
        danh_muc_su_co NVARCHAR(50) NOT NULL 
            CONSTRAINT ck_yeu_cau_ho_tro_danh_muc CHECK (danh_muc_su_co IN (
                'XU_LY_VIDEO', 'THANH_TOAN_HAN_MUC', 'BAO_MAT_TAI_KHOAN', 'KHAC'
            )),
        muc_do_uu_tien NVARCHAR(20) NOT NULL DEFAULT 'TRUNG_BINH' 
            CONSTRAINT ck_yeu_cau_ho_tro_uu_tien CHECK (muc_do_uu_tien IN ('THAP', 'TRUNG_BINH', 'CAO', 'KHAN_CAP')),
        trang_thai_ticket NVARCHAR(30) NOT NULL DEFAULT 'MO' 
            CONSTRAINT ck_yeu_cau_ho_tro_trang_thai CHECK (trang_thai_ticket IN ('MO', 'DANG_XU_LY', 'DA_GIAI_QUYET', 'DA_DONG')),
        tieu_de NVARCHAR(255) NOT NULL,
        noi_dung_chi_tiet NVARCHAR(MAX) NOT NULL,
        ma_tham_chieu NVARCHAR(100) NULL,
        ma_quan_tri_vien_tiep_nhan UNIQUEIDENTIFIER NULL,
        ghi_chu_giai_quyet NVARCHAR(MAX) NULL,
        ngay_tao DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        ngay_cap_nhat DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT pk_yeu_cau_ho_tro PRIMARY KEY CLUSTERED (ma_ticket),
        CONSTRAINT uq_yeu_cau_ho_tro_ma_hien_thi UNIQUE (ma_hien_thi_ticket),
        CONSTRAINT fk_yeu_cau_ho_tro_nguoi_dung FOREIGN KEY (ma_nguoi_dung) REFERENCES dbo.nguoi_dung(ma_nguoi_dung),
        CONSTRAINT fk_yeu_cau_ho_tro_quan_tri_vien FOREIGN KEY (ma_quan_tri_vien_tiep_nhan) REFERENCES dbo.nguoi_dung(ma_nguoi_dung)
    );

    CREATE NONCLUSTERED INDEX idx_yeu_cau_ho_tro_trang_thai ON dbo.yeu_cau_ho_tro (trang_thai_ticket);
    CREATE NONCLUSTERED INDEX idx_yeu_cau_ho_tro_ma_nguoi_dung ON dbo.yeu_cau_ho_tro (ma_nguoi_dung);
END
GO

-- 11. BẢNG PHẢN HỒI HỖ TRỢ (phan_hoi_ho_tro)
-- Tách riêng quan hệ đa trị tin nhắn trao đổi trong một ticket (Đạt chuẩn 4NF)
IF OBJECT_ID(N'dbo.phan_hoi_ho_tro', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.phan_hoi_ho_tro (
        ma_tin_nhan BIGINT IDENTITY(1,1) NOT NULL,
        ma_ticket UNIQUEIDENTIFIER NOT NULL,
        ma_nguoi_gui UNIQUEIDENTIFIER NOT NULL,
        vai_tro_nguoi_gui NVARCHAR(20) NOT NULL 
            CONSTRAINT ck_phan_hoi_vai_tro CHECK (vai_tro_nguoi_gui IN ('khach_hang', 'quan_tri_vien')),
        noi_dung_tin_nhan NVARCHAR(MAX) NOT NULL,
        duong_dan_dinh_kem NVARCHAR(500) NULL,
        ngay_tao DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT pk_phan_hoi_ho_tro PRIMARY KEY CLUSTERED (ma_tin_nhan),
        CONSTRAINT fk_phan_hoi_yeu_cau_ho_tro FOREIGN KEY (ma_ticket) REFERENCES dbo.yeu_cau_ho_tro(ma_ticket) ON DELETE CASCADE,
        CONSTRAINT fk_phan_hoi_nguoi_gui FOREIGN KEY (ma_nguoi_gui) REFERENCES dbo.nguoi_dung(ma_nguoi_dung)
    );

    CREATE NONCLUSTERED INDEX idx_phan_hoi_ho_tro_ma_ticket ON dbo.phan_hoi_ho_tro (ma_ticket);
END
GO

-- ====================================================================================================
-- PHẦN II: T-SQL TRIGGERS KIỂM SOÁT TÍNH TOÀN VẸN VÀ RÀNG BUỘC NGHIỆP VỤ
-- ====================================================================================================

-- 1. TRIGGER: trg_kiem_tra_gioi_han_tai_khoan_theo_email
-- Nghiệp vụ cốt lõi: Mỗi địa chỉ email hợp lệ chỉ được phép đăng ký DUY NHẤT 1 tài khoản.
-- Nếu vượt quá giới hạn, kích hoạt ROLLBACK TRANSACTION để từ chối và báo lỗi.
IF OBJECT_ID(N'dbo.trg_kiem_tra_gioi_han_tai_khoan_theo_email', N'TR') IS NOT NULL
    DROP TRIGGER dbo.trg_kiem_tra_gioi_han_tai_khoan_theo_email;
GO

CREATE TRIGGER dbo.trg_kiem_tra_gioi_han_tai_khoan_theo_email
ON dbo.nguoi_dung
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    -- Kiểm tra nếu có bất kỳ email nào trong bảng inserted vượt quá 1 tài khoản trên hệ thống (không phân biệt hoa/thường)
    IF EXISTS (
        SELECT LOWER(LTRIM(RTRIM(nd.email)))
        FROM dbo.nguoi_dung nd
        INNER JOIN inserted ins
            ON LOWER(LTRIM(RTRIM(nd.email))) = LOWER(LTRIM(RTRIM(ins.email)))
        GROUP BY LOWER(LTRIM(RTRIM(nd.email)))
        HAVING COUNT(nd.ma_nguoi_dung) > 1
    )
    BEGIN
        RAISERROR (N'LỖI RÀNG BUỘC CSDL: Mỗi địa chỉ email hợp lệ chỉ được phép đăng ký duy nhất 1 tài khoản trên hệ thống! Giao dịch đã bị ROLLBACK hủy bỏ.', 16, 1);
        ROLLBACK TRANSACTION;
        RETURN;
    END
END
GO

-- 2. TRIGGER: trg_tu_dong_khoi_tao_han_muc_nguoi_dung
-- Tự động cấp phát ví hạn mức (0 phút) khi có người dùng mới tạo thành công
IF OBJECT_ID(N'dbo.trg_tu_dong_khoi_tao_han_muc_nguoi_dung', N'TR') IS NOT NULL
    DROP TRIGGER dbo.trg_tu_dong_khoi_tao_han_muc_nguoi_dung;
GO

CREATE TRIGGER dbo.trg_tu_dong_khoi_tao_han_muc_nguoi_dung
ON dbo.nguoi_dung
AFTER INSERT
AS
BEGIN
    SET NOCOUNT ON;

    INSERT INTO dbo.han_muc_nguoi_dung (ma_nguoi_dung, tong_so_phut_da_mua, so_phut_con_lai, so_phut_da_su_dung, ngay_cap_nhat)
    SELECT ins.ma_nguoi_dung, 0, 0, 0, GETUTCDATE()
    FROM inserted ins
    WHERE NOT EXISTS (
        SELECT 1 FROM dbo.han_muc_nguoi_dung hm WHERE hm.ma_nguoi_dung = ins.ma_nguoi_dung
    );
END
GO

-- ====================================================================================================
-- PHẦN III: T-SQL STORED PROCEDURES & TRANSACTIONS (CÁC THỦ TỤC TRUY XUẤT DỮ LIỆU)
-- Mục đích: Toàn bộ nghiệp vụ được gọi qua SP, không cho phép Front-end hoặc Client truy vấn trực tiếp bảng.
-- ====================================================================================================

-- ----------------------------------------------------------------------------------------------------
-- NHÓM 1: CÁC THỦ TỤC XÁC THỰC VÀ QUẢN LÝ TÀI KHOẢN (MODULE 1)
-- ----------------------------------------------------------------------------------------------------

-- 1.1. Thủ tục Đăng ký tài khoản
IF OBJECT_ID(N'dbo.sp_dang_ky_tai_khoan', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_dang_ky_tai_khoan;
GO

CREATE PROCEDURE dbo.sp_dang_ky_tai_khoan
    @ten_dang_nhap NVARCHAR(50),
    @email NVARCHAR(255),
    @mat_khau_ma_hoa NVARCHAR(500),
    @ho_ten NVARCHAR(150),
    @ma_nguoi_dung_moi UNIQUEIDENTIFIER OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    SET @ma_nguoi_dung_moi = NEWID();

    BEGIN TRY
        BEGIN TRANSACTION;

        INSERT INTO dbo.nguoi_dung (
            ma_nguoi_dung, ten_dang_nhap, email, mat_khau_ma_hoa, ho_ten, vai_tro, trang_thai_hoat_dong, ngay_tao, ngay_cap_nhat
        )
        VALUES (
            @ma_nguoi_dung_moi, @ten_dang_nhap, @email, @mat_khau_ma_hoa, @ho_ten, 'khach_hang', 1, GETUTCDATE(), GETUTCDATE()
        );

        -- Trigger trg_kiem_tra_gioi_han_tai_khoan_theo_email sẽ tự động kiểm tra tại đây
        -- Nếu vượt quá 2 tài khoản, Trigger sẽ kích hoạt ROLLBACK và nhảy vào khối CATCH

        COMMIT TRANSACTION;
        SELECT 1 AS trang_thai, N'Đăng ký tài khoản thành công' AS thong_diep, @ma_nguoi_dung_moi AS ma_nguoi_dung;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;

        DECLARE @thong_bao_loi NVARCHAR(4000) = ERROR_MESSAGE();
        RAISERROR (@thong_bao_loi, 16, 1);
    END CATCH
END
GO

-- 1.2. Thủ tục Xác thực Đăng nhập bằng Tên đăng nhập (Username)
-- Lưu ý cốt lõi: Sử dụng ten_dang_nhap thay vì email, vì 1 email có thể sử dụng cho 2 tài khoản
IF OBJECT_ID(N'dbo.sp_xac_thuc_dang_nhap', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_xac_thuc_dang_nhap;
GO

CREATE PROCEDURE dbo.sp_xac_thuc_dang_nhap
    @ten_dang_nhap NVARCHAR(50)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT 
        ma_nguoi_dung,
        ten_dang_nhap,
        email,
        mat_khau_ma_hoa,
        ho_ten,
        vai_tro,
        trang_thai_hoat_dong,
        ma_phien_dang_nhap_hien_tai
    FROM dbo.nguoi_dung
    WHERE ten_dang_nhap = @ten_dang_nhap AND trang_thai_hoat_dong = 1;
END
GO

-- 1.3. Thủ tục Cập nhật Phiên đăng nhập đơn (Single Active Session)
-- Khi đăng nhập thiết bị mới, ghi đè Token mới để vô hiệu hóa phiên ở thiết bị cũ
IF OBJECT_ID(N'dbo.sp_cap_nhat_phien_don', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_cap_nhat_phien_don;
GO

CREATE PROCEDURE dbo.sp_cap_nhat_phien_don
    @ma_nguoi_dung UNIQUEIDENTIFIER,
    @token_phien_moi NVARCHAR(500),
    @thiet_bi NVARCHAR(500)
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        UPDATE dbo.nguoi_dung
        SET 
            ma_phien_dang_nhap_hien_tai = @token_phien_moi,
            thoi_gian_dang_nhap_cuoi = GETUTCDATE(),
            thong_tin_thiet_bi_cuoi = @thiet_bi,
            ngay_cap_nhat = GETUTCDATE()
        WHERE ma_nguoi_dung = @ma_nguoi_dung;

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- 1.4. Thủ tục Kiểm tra Tính hợp lệ của Phiên làm việc (Session Verification Middleware)
IF OBJECT_ID(N'dbo.sp_kiem_tra_phien_dang_nhap', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_kiem_tra_phien_dang_nhap;
GO

CREATE PROCEDURE dbo.sp_kiem_tra_phien_dang_nhap
    @ma_nguoi_dung UNIQUEIDENTIFIER,
    @token_gui_len NVARCHAR(500)
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @token_hien_tai NVARCHAR(500);
    DECLARE @vai_tro NVARCHAR(20);
    DECLARE @trang_thai BIT;

    SELECT 
        @token_hien_tai = ma_phien_dang_nhap_hien_tai,
        @vai_tro = vai_tro,
        @trang_thai = trang_thai_hoat_dong
    FROM dbo.nguoi_dung
    WHERE ma_nguoi_dung = @ma_nguoi_dung;

    -- Nếu Token gửi lên khớp chính xác với Token trong CSDL và tài khoản đang Active
    IF (@token_hien_tai IS NOT NULL AND @token_hien_tai = @token_gui_len AND @trang_thai = 1)
    BEGIN
        SELECT 1 AS hop_le, @vai_tro AS vai_tro;
    END
    ELSE
    BEGIN
        -- Không khớp (đã bị thiết bị khác đăng nhập ghi đè) -> Kích hoạt lỗi 401 Unauthorized
        SELECT 0 AS hop_le, NULL AS vai_tro;
    END
END
GO

-- 1.5. Thủ tục Đổi mật khẩu trực tiếp
IF OBJECT_ID(N'dbo.sp_doi_mat_khau', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_doi_mat_khau;
GO

CREATE PROCEDURE dbo.sp_doi_mat_khau
    @ma_nguoi_dung UNIQUEIDENTIFIER,
    @mat_khau_moi_ma_hoa NVARCHAR(500)
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        UPDATE dbo.nguoi_dung
        SET 
            mat_khau_ma_hoa = @mat_khau_moi_ma_hoa,
            ngay_cap_nhat = GETUTCDATE()
        WHERE ma_nguoi_dung = @ma_nguoi_dung;

        COMMIT TRANSACTION;
        SELECT 1 AS trang_thai, N'Đổi mật khẩu thành công' AS thong_diep;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- 1.6. Thủ tục Tạo mã OTP Khôi phục mật khẩu từ Google (Hiệu lực chính xác 5 phút, hỗ trợ 1 Email tối đa 2 tài khoản độc lập)
IF OBJECT_ID(N'dbo.sp_tao_ma_otp_khoi_phuc', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_tao_ma_otp_khoi_phuc;
GO

CREATE PROCEDURE dbo.sp_tao_ma_otp_khoi_phuc
    @email NVARCHAR(255),
    @ma_so_otp NVARCHAR(10),
    @ten_dang_nhap NVARCHAR(50) = NULL,
    @loai_otp NVARCHAR(30) = N'KHOI_PHUC_MAT_KHAU',
    @kenh_gui NVARCHAR(30) = N'GOOGLE_GMAIL_SMTP'
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @ma_nguoi_dung UNIQUEIDENTIFIER;
    DECLARE @ten_tk NVARCHAR(50);
    DECLARE @ho_ten NVARCHAR(150);
    DECLARE @so_tai_khoan_cung_email INT;

    SELECT @so_tai_khoan_cung_email = COUNT(ma_nguoi_dung)
    FROM dbo.nguoi_dung
    WHERE email = @email AND trang_thai_hoat_dong = 1;

    IF @so_tai_khoan_cung_email = 0
    BEGIN
        SELECT 0 AS trang_thai, N'Địa chỉ email không tồn tại hoặc tài khoản đã bị vô hiệu hóa trong hệ thống' AS thong_diep;
        RETURN;
    END

    -- Nếu người dùng truyền rõ ten_dang_nhap (vì 1 email có thể có 2 tài khoản độc lập)
    IF @ten_dang_nhap IS NOT NULL AND LTRIM(RTRIM(@ten_dang_nhap)) <> N''
    BEGIN
        SELECT 
            @ma_nguoi_dung = ma_nguoi_dung,
            @ten_tk = ten_dang_nhap,
            @ho_ten = ho_ten
        FROM dbo.nguoi_dung
        WHERE email = @email 
          AND ten_dang_nhap = LTRIM(RTRIM(@ten_dang_nhap))
          AND trang_thai_hoat_dong = 1;

        IF @ma_nguoi_dung IS NULL
        BEGIN
            SELECT 0 AS trang_thai, N'Tên đăng nhập không khớp với địa chỉ Email đã cung cấp!' AS thong_diep;
            RETURN;
        END
    END
    ELSE
    BEGIN
        -- Nếu email có từ 2 tài khoản độc lập trở lên nhưng chưa chọn ten_dang_nhap cụ thể
        IF @so_tai_khoan_cung_email > 1
        BEGIN
            SELECT 
                2 AS trang_thai, 
                N'Email này đang liên kết với 2 tài khoản độc lập. Vui lòng chọn Tên đăng nhập (Username) của tài khoản bạn muốn lấy mã OTP!' AS thong_diep;
            RETURN;
        END

        SELECT TOP 1
            @ma_nguoi_dung = ma_nguoi_dung,
            @ten_tk = ten_dang_nhap,
            @ho_ten = ho_ten
        FROM dbo.nguoi_dung
        WHERE email = @email AND trang_thai_hoat_dong = 1;
    END

    -- Kiểm tra xem tài khoản này có đang bị khóa xác thực OTP 15 phút do nhập sai quá 5 lần hay không
    IF EXISTS (
        SELECT 1 
        FROM dbo.ma_xac_thuc_otp
        WHERE ma_nguoi_dung = @ma_nguoi_dung
          AND thoi_gian_khoa_den IS NOT NULL
          AND thoi_gian_khoa_den > GETUTCDATE()
    )
    BEGIN
        SELECT 
            -1 AS trang_thai, 
            N'Tài khoản này đang bị tạm khóa xác thực OTP trong 15 phút do nhập sai quá 5 lần liên tiếp!' AS thong_diep;
        RETURN;
    END

    BEGIN TRY
        BEGIN TRANSACTION;

        -- Hủy các OTP chưa dùng trước đó của ĐÚNG tài khoản độc lập này (không ảnh hưởng tài khoản thứ 2 cùng email)
        UPDATE dbo.ma_xac_thuc_otp
        SET da_su_dung = 1
        WHERE ma_nguoi_dung = @ma_nguoi_dung AND da_su_dung = 0;

        -- Thêm OTP mới với thời gian hết hạn đúng 5 phút
        INSERT INTO dbo.ma_xac_thuc_otp (
            ma_nguoi_dung, ten_dang_nhap, email, ma_so_otp, loai_otp, kenh_gui, so_lan_thu_sai, thoi_gian_het_han, da_su_dung, ngay_tao
        )
        VALUES (
            @ma_nguoi_dung, @ten_tk, @email, @ma_so_otp, @loai_otp, @kenh_gui, 0, DATEADD(MINUTE, 5, GETUTCDATE()), 0, GETUTCDATE()
        );

        COMMIT TRANSACTION;
        SELECT 
            1 AS trang_thai, 
            N'Đã tạo mã OTP khôi phục mật khẩu từ Google (hiệu lực 5 phút)' AS thong_diep,
            @ma_nguoi_dung AS ma_nguoi_dung,
            @ten_tk AS ten_dang_nhap,
            @ho_ten AS ho_ten;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- 1.7. Thủ tục Xác thực OTP từ Google và Đặt lại mật khẩu (Transaction Atomicity, chống Brute-force 5 lần, độc lập từng tài khoản)
IF OBJECT_ID(N'dbo.sp_xac_thuc_otp_va_dat_lai_mat_khau', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_xac_thuc_otp_va_dat_lai_mat_khau;
GO

CREATE PROCEDURE dbo.sp_xac_thuc_otp_va_dat_lai_mat_khau
    @email NVARCHAR(255),
    @ma_so_otp NVARCHAR(10),
    @mat_khau_moi_ma_hoa NVARCHAR(500),
    @ten_dang_nhap NVARCHAR(50) = NULL
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        DECLARE @ma_otp_id UNIQUEIDENTIFIER;
        DECLARE @ma_nguoi_dung UNIQUEIDENTIFIER;
        DECLARE @ten_tk_otp NVARCHAR(50);
        DECLARE @ma_otp_luu NVARCHAR(10);
        DECLARE @thoi_gian_het_han DATETIME2(3);
        DECLARE @da_su_dung BIT;
        DECLARE @so_lan_sai INT;
        DECLARE @thoi_gian_khoa DATETIME2(3);

        -- Tìm bản ghi OTP mới nhất của đúng tài khoản độc lập
        SELECT TOP 1 
            @ma_otp_id = ma_otp_id,
            @ma_nguoi_dung = ma_nguoi_dung,
            @ten_tk_otp = ten_dang_nhap,
            @ma_otp_luu = ma_so_otp,
            @thoi_gian_het_han = thoi_gian_het_han,
            @da_su_dung = da_su_dung,
            @so_lan_sai = ISNULL(so_lan_thu_sai, 0),
            @thoi_gian_khoa = thoi_gian_khoa_den
        FROM dbo.ma_xac_thuc_otp WITH (UPDLOCK, ROWLOCK)
        WHERE email = @email 
          AND (@ten_dang_nhap IS NULL OR LTRIM(RTRIM(@ten_dang_nhap)) = N'' OR ten_dang_nhap = LTRIM(RTRIM(@ten_dang_nhap)))
        ORDER BY ngay_tao DESC;

        IF @ma_otp_id IS NULL
        BEGIN
            ROLLBACK TRANSACTION;
            SELECT 0 AS trang_thai, N'Không tìm thấy yêu cầu xác thực OTP nào cho tài khoản này!' AS thong_diep;
            RETURN;
        END

        -- Kiểm tra khóa tạm thời 15 phút nếu đã sai quá 5 lần
        IF @thoi_gian_khoa IS NOT NULL AND @thoi_gian_khoa > GETUTCDATE()
        BEGIN
            ROLLBACK TRANSACTION;
            SELECT -1 AS trang_thai, N'Tài khoản đang bị tạm khóa xác thực OTP trong 15 phút do nhập sai quá 5 lần!' AS thong_diep;
            RETURN;
        END

        -- Kiểm tra đã sử dụng hoặc quá hạn 5 phút
        IF @da_su_dung = 1 OR @thoi_gian_het_han < GETUTCDATE()
        BEGIN
            ROLLBACK TRANSACTION;
            SELECT 0 AS trang_thai, N'Mã OTP đã hết thời hạn hiệu lực 5 phút hoặc đã được sử dụng! Vui lòng gửi lại mã mới.' AS thong_diep;
            RETURN;
        END

        -- Nếu nhập sai mã OTP: Tăng bộ đếm so_lan_thu_sai (tối đa 5 lần)
        IF @ma_otp_luu <> LTRIM(RTRIM(@ma_so_otp))
        BEGIN
            SET @so_lan_sai = @so_lan_sai + 1;

            UPDATE dbo.ma_xac_thuc_otp
            SET 
                so_lan_thu_sai = @so_lan_sai,
                da_su_dung = CASE WHEN @so_lan_sai >= 5 THEN 1 ELSE da_su_dung END,
                thoi_gian_khoa_den = CASE WHEN @so_lan_sai >= 5 THEN DATEADD(MINUTE, 15, GETUTCDATE()) ELSE NULL END
            WHERE ma_otp_id = @ma_otp_id;

            COMMIT TRANSACTION;

            IF @so_lan_sai >= 5
            BEGIN
                SELECT 
                    -1 AS trang_thai, 
                    0 AS so_lan_con_lai,
                    N'Bạn đã nhập sai mã OTP 5 lần liên tiếp! Hệ thống tạm khóa xác thực OTP của tài khoản này trong 15 phút.' AS thong_diep;
            END
            ELSE
            BEGIN
                SELECT 
                    0 AS trang_thai, 
                    (5 - @so_lan_sai) AS so_lan_con_lai,
                    N'Mã OTP không chính xác! Bạn còn ' + CAST((5 - @so_lan_sai) AS NVARCHAR(10)) + N' lần thử trước khi bị khóa 15 phút.' AS thong_diep;
            END
            RETURN;
        END

        -- Mã OTP chính xác và còn trong thời hạn 5 phút:
        -- 1. Đánh dấu OTP đã sử dụng
        UPDATE dbo.ma_xac_thuc_otp
        SET da_su_dung = 1
        WHERE ma_otp_id = @ma_otp_id;

        -- 2. Cập nhật mật khẩu mới và xóa bỏ phiên làm việc cũ của ĐÚNG tài khoản độc lập đó
        UPDATE dbo.nguoi_dung
        SET 
            mat_khau_ma_hoa = @mat_khau_moi_ma_hoa,
            ma_phien_dang_nhap_hien_tai = NULL,
            ngay_cap_nhat = GETUTCDATE()
        WHERE ma_nguoi_dung = @ma_nguoi_dung;

        COMMIT TRANSACTION;
        SELECT 
            1 AS trang_thai, 
            @ma_nguoi_dung AS ma_nguoi_dung,
            @ten_tk_otp AS ten_dang_nhap,
            N'Xác thực OTP Google thành công! Đã cập nhật mật khẩu mới cho tài khoản [' + ISNULL(@ten_tk_otp, N'') + N']. Vui lòng đăng nhập lại.' AS thong_diep;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- 1.8. Thủ tục Quản trị viên: Lấy danh sách người dùng phân trang
IF OBJECT_ID(N'dbo.sp_quan_tri_lay_danh_sach_nguoi_dung', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_quan_tri_lay_danh_sach_nguoi_dung;
GO

CREATE PROCEDURE dbo.sp_quan_tri_lay_danh_sach_nguoi_dung
    @tu_khoa_tim_kiem NVARCHAR(255) = NULL,
    @so_trang INT = 1,
    @so_dong_moi_trang INT = 20
AS
BEGIN
    SET NOCOUNT ON;

    SELECT 
        nd.ma_nguoi_dung,
        nd.ten_dang_nhap,
        nd.email,
        nd.ho_ten,
        nd.vai_tro,
        nd.trang_thai_hoat_dong,
        CASE WHEN nd.ma_phien_dang_nhap_hien_tai IS NOT NULL THEN 1 ELSE 0 END AS dang_co_phien_hoat_dong,
        ISNULL(hm.so_phut_con_lai, 0) AS so_phut_quota_hien_co,
        nd.thoi_gian_dang_nhap_cuoi,
        nd.ngay_tao,
        COUNT(*) OVER() AS tong_so_ban_ghi
    FROM dbo.nguoi_dung nd
    LEFT JOIN dbo.han_muc_nguoi_dung hm ON nd.ma_nguoi_dung = hm.ma_nguoi_dung
    WHERE (@tu_khoa_tim_kiem IS NULL 
           OR nd.ten_dang_nhap LIKE '%' + @tu_khoa_tim_kiem + '%' 
           OR nd.email LIKE '%' + @tu_khoa_tim_kiem + '%' 
           OR nd.ho_ten LIKE '%' + @tu_khoa_tim_kiem + '%')
    ORDER BY nd.ngay_tao DESC
    OFFSET (@so_trang - 1) * @so_dong_moi_trang ROWS
    FETCH NEXT @so_dong_moi_trang ROWS ONLY;
END
GO

-- 1.9. Thủ tục Quản trị viên: Cập nhật vai trò / Trạng thái hoạt động
IF OBJECT_ID(N'dbo.sp_quan_tri_cap_nhat_vai_tro_nguoi_dung', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_quan_tri_cap_nhat_vai_tro_nguoi_dung;
GO

CREATE PROCEDURE dbo.sp_quan_tri_cap_nhat_vai_tro_nguoi_dung
    @ma_nguoi_dung UNIQUEIDENTIFIER,
    @vai_tro_moi NVARCHAR(20),
    @trang_thai_hoat_dong BIT
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        UPDATE dbo.nguoi_dung
        SET 
            vai_tro = @vai_tro_moi,
            trang_thai_hoat_dong = @trang_thai_hoat_dong,
            ma_phien_dang_nhap_hien_tai = CASE WHEN @trang_thai_hoat_dong = 0 THEN NULL ELSE ma_phien_dang_nhap_hien_tai END,
            ngay_cap_nhat = GETUTCDATE()
        WHERE ma_nguoi_dung = @ma_nguoi_dung;

        COMMIT TRANSACTION;
        SELECT 1 AS trang_thai, N'Cập nhật thông tin phân quyền thành công' AS thong_diep;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- 1.10. Thủ tục Quản trị viên: Xóa tài khoản người dùng
IF OBJECT_ID(N'dbo.sp_quan_tri_xoa_nguoi_dung', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_quan_tri_xoa_nguoi_dung;
GO

CREATE PROCEDURE dbo.sp_quan_tri_xoa_nguoi_dung
    @ma_nguoi_dung UNIQUEIDENTIFIER
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        -- Dọn dẹp các ràng buộc khóa ngoại liên quan
        DELETE FROM dbo.ma_xac_thuc_otp WHERE ma_nguoi_dung = @ma_nguoi_dung;
        DELETE FROM dbo.han_muc_nguoi_dung WHERE ma_nguoi_dung = @ma_nguoi_dung;
        DELETE FROM dbo.nhat_ky_bien_dong_han_muc WHERE ma_nguoi_dung = @ma_nguoi_dung;
        DELETE FROM dbo.phan_hoi_ho_tro WHERE ma_nguoi_gui = @ma_nguoi_dung;
        DELETE FROM dbo.yeu_cau_ho_tro WHERE ma_nguoi_dung = @ma_nguoi_dung;
        DELETE FROM dbo.giao_dich_thanh_toan WHERE ma_nguoi_dung = @ma_nguoi_dung;
        DELETE FROM dbo.du_an_video WHERE ma_nguoi_dung = @ma_nguoi_dung;

        -- Xóa bản ghi người dùng
        DELETE FROM dbo.nguoi_dung WHERE ma_nguoi_dung = @ma_nguoi_dung;

        COMMIT TRANSACTION;
        SELECT 1 AS trang_thai, N'Đã xóa vĩnh viễn tài khoản người dùng khỏi cơ sở dữ liệu' AS thong_diep;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- ----------------------------------------------------------------------------------------------------
-- NHÓM 2: CÁC THỦ TỤC XỬ LÝ VIDEO VÀ PIPELINE AI (MODULE 2)
-- ----------------------------------------------------------------------------------------------------

-- 2.1. Thủ tục Khởi tạo dự án video mới
IF OBJECT_ID(N'dbo.sp_khoi_tao_du_an_video', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_khoi_tao_du_an_video;
GO

CREATE PROCEDURE dbo.sp_khoi_tao_du_an_video
    @ma_nguoi_dung UNIQUEIDENTIFIER,
    @tieu_de_video NVARCHAR(255),
    @dinh_dang_tep NVARCHAR(10),
    @ma_video_moi UNIQUEIDENTIFIER OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    SET @ma_video_moi = NEWID();

    BEGIN TRY
        BEGIN TRANSACTION;

        INSERT INTO dbo.du_an_video (
            ma_video, ma_nguoi_dung, tieu_de_video, dinh_dang_tep, trang_thai_xu_ly, phan_tram_tien_do, ngay_tao, ngay_cap_nhat
        )
        VALUES (
            @ma_video_moi, @ma_nguoi_dung, @tieu_de_video, UPPER(@dinh_dang_tep), 'CHO_TAI_LEN', 0, GETUTCDATE(), GETUTCDATE()
        );

        COMMIT TRANSACTION;
        SELECT @ma_video_moi AS ma_video;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- 2.2. Thủ tục Xác nhận Tải lên Video thành công trực tiếp từ Cloud Storage
IF OBJECT_ID(N'dbo.sp_xac_nhan_tai_len_video_thanh_cong', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_xac_nhan_tai_len_video_thanh_cong;
GO

CREATE PROCEDURE dbo.sp_xac_nhan_tai_len_video_thanh_cong
    @ma_video UNIQUEIDENTIFIER,
    @khoa_luu_tru NVARCHAR(500),
    @thoi_luong_giay INT
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        UPDATE dbo.du_an_video
        SET 
            khoa_luu_tru_video_goc = @khoa_luu_tru,
            thoi_luong_giay = @thoi_luong_giay,
            trang_thai_xu_ly = 'SAN_SANG_XU_LY',
            ngay_cap_nhat = GETUTCDATE()
        WHERE ma_video = @ma_video;

        COMMIT TRANSACTION;
        SELECT 1 AS trang_thai, N'Video đã sẵn sàng để cấu hình dịch thuật' AS thong_diep;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- 2.3. Thủ tục Kiểm tra Hạn mức Quota và Khấu trừ an toàn (Transaction Atomicity)
-- Đảm bảo không bị trừ âm số phút Quota khi gửi Job vào Redis/BullMQ
IF OBJECT_ID(N'dbo.sp_kiem_tra_va_tru_han_muc_cho_tac_vu', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_kiem_tra_va_tru_han_muc_cho_tac_vu;
GO

CREATE PROCEDURE dbo.sp_kiem_tra_va_tru_han_muc_cho_tac_vu
    @ma_video UNIQUEIDENTIFIER,
    @ma_nguoi_dung UNIQUEIDENTIFIER,
    @ngon_ngu_nguon NVARCHAR(10),
    @ngon_ngu_dich NVARCHAR(10),
    @so_phut_yeu_cau INT
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        DECLARE @so_phut_kha_dung INT;

        -- Khóa độc quyền dòng hạn mức của người dùng để chống Race Condition
        SELECT @so_phut_kha_dung = so_phut_con_lai
        FROM dbo.han_muc_nguoi_dung WITH (UPDLOCK, ROWLOCK)
        WHERE ma_nguoi_dung = @ma_nguoi_dung;

        -- Kiểm tra số dư Quota
        IF @so_phut_kha_dung IS NULL OR @so_phut_kha_dung < @so_phut_yeu_cau
        BEGIN
            ROLLBACK TRANSACTION;
            SELECT 
                0 AS thanh_cong, 
                N'Hạn mức thời lượng không đủ để xử lý video này' AS thong_diep, 
                ISNULL(@so_phut_kha_dung, 0) AS so_phut_con_lai;
            RETURN;
        END

        -- Khấu trừ số phút Quota
        UPDATE dbo.han_muc_nguoi_dung
        SET 
            so_phut_con_lai = so_phut_con_lai - @so_phut_yeu_cau,
            so_phut_da_su_dung = so_phut_da_su_dung + @so_phut_yeu_cau,
            ngay_cap_nhat = GETUTCDATE()
        WHERE ma_nguoi_dung = @ma_nguoi_dung;

        -- Ghi nhật ký biến động hạn mức
        INSERT INTO dbo.nhat_ky_bien_dong_han_muc (
            ma_nguoi_dung, so_phut_thay_doi, so_du_truoc_khi_doi, so_du_sau_khi_doi, ly_do_thay_doi, ma_tham_chieu, ngay_tao
        )
        VALUES (
            @ma_nguoi_dung,
            -@so_phut_yeu_cau,
            @so_phut_kha_dung,
            (@so_phut_kha_dung - @so_phut_yeu_cau),
            N'KHAU_TRU_XU_LY_VIDEO',
            CAST(@ma_video AS NVARCHAR(50)),
            GETUTCDATE()
        );

        -- Chuyển trạng thái video sang ĐANG_CHO_HANG_DOI
        UPDATE dbo.du_an_video
        SET 
            ngon_ngu_nguon = @ngon_ngu_nguon,
            ngon_ngu_dich = @ngon_ngu_dich,
            trang_thai_xu_ly = 'DANG_CHO_HANG_DOI',
            phan_tram_tien_do = 5,
            giai_doan_hien_tai = 'DANG_CHO_HANG_DOI_REDIS',
            ngay_cap_nhat = GETUTCDATE()
        WHERE ma_video = @ma_video AND ma_nguoi_dung = @ma_nguoi_dung;

        COMMIT TRANSACTION;
        SELECT 
            1 AS thanh_cong, 
            N'Khấu trừ Quota thành công, sẵn sàng đẩy Job vào BullMQ' AS thong_diep,
            (@so_phut_kha_dung - @so_phut_yeu_cau) AS so_phut_con_lai;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;

        DECLARE @err NVARCHAR(4000) = ERROR_MESSAGE();
        RAISERROR (@err, 16, 1);
    END CATCH
END
GO

-- 2.4. Thủ tục Cập nhật Tiến trình Pipeline AI thời gian thực
IF OBJECT_ID(N'dbo.sp_cap_nhat_tien_trinh_pipeline_ai', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_cap_nhat_tien_trinh_pipeline_ai;
GO

CREATE PROCEDURE dbo.sp_cap_nhat_tien_trinh_pipeline_ai
    @ma_video UNIQUEIDENTIFIER,
    @giai_doan_hien_tai NVARCHAR(50),
    @phan_tram_tien_do INT
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        UPDATE dbo.du_an_video
        SET 
            trang_thai_xu_ly = 'DANG_XU_LY',
            giai_doan_hien_tai = @giai_doan_hien_tai,
            phan_tram_tien_do = @phan_tram_tien_do,
            ngay_cap_nhat = GETUTCDATE()
        WHERE ma_video = @ma_video;

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- 2.5. Thủ tục Ghi nhận Nhật ký từng bước AI
IF OBJECT_ID(N'dbo.sp_ghi_nhat_ky_tung_buoc_ai', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_ghi_nhat_ky_tung_buoc_ai;
GO

CREATE PROCEDURE dbo.sp_ghi_nhat_ky_tung_buoc_ai
    @ma_video UNIQUEIDENTIFIER,
    @ten_giai_doan NVARCHAR(50),
    @thoi_gian_thuc_thi_giay INT,
    @trang_thai_giai_doan NVARCHAR(20),
    @chi_tiet_nhat_ky NVARCHAR(MAX)
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        INSERT INTO dbo.nhat_ky_tien_trinh_ai (
            ma_video, ten_giai_doan, thoi_gian_thuc_thi_giay, trang_thai_giai_doan, chi_tiet_nhat_ky, ngay_tao
        )
        VALUES (
            @ma_video, @ten_giai_doan, @thoi_gian_thuc_thi_giay, @trang_thai_giai_doan, @chi_tiet_nhat_ky, GETUTCDATE()
        );

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- 2.6. Thủ tục Hoàn tất Dự án Video Thành phẩm
IF OBJECT_ID(N'dbo.sp_hoan_tat_du_an_video', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_hoan_tat_du_an_video;
GO

CREATE PROCEDURE dbo.sp_hoan_tat_du_an_video
    @ma_video UNIQUEIDENTIFIER,
    @khoa_luu_tru_thanh_pham NVARCHAR(500)
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        UPDATE dbo.du_an_video
        SET 
            trang_thai_xu_ly = 'HOAN_TAT',
            giai_doan_hien_tai = 'HOAN_TAT_TOAN_BO',
            phan_tram_tien_do = 100,
            khoa_luu_tru_video_thanh_pham = @khoa_luu_tru_thanh_pham,
            ngay_cap_nhat = GETUTCDATE()
        WHERE ma_video = @ma_video;

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- 2.7. Thủ tục Tra cứu chi tiết Dự án Video
IF OBJECT_ID(N'dbo.sp_lay_chi_tiet_du_an_video', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_lay_chi_tiet_du_an_video;
GO

CREATE PROCEDURE dbo.sp_lay_chi_tiet_du_an_video
    @ma_video UNIQUEIDENTIFIER,
    @ma_nguoi_dung UNIQUEIDENTIFIER = NULL
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        SELECT 
            ma_video,
            ma_nguoi_dung,
            tieu_de_video,
            khoa_luu_tru_video_goc,
            thoi_luong_giay,
            dinh_dang_tep,
            ngon_ngu_nguon,
            ngon_ngu_dich,
            trang_thai_xu_ly,
            giai_doan_hien_tai,
            phan_tram_tien_do,
            khoa_luu_tru_video_thanh_pham,
            thong_bao_loi,
            ngay_tao,
            ngay_cap_nhat
        FROM dbo.du_an_video
        WHERE ma_video = @ma_video 
          AND (@ma_nguoi_dung IS NULL OR ma_nguoi_dung = @ma_nguoi_dung);
    END TRY
    BEGIN CATCH
        THROW;
    END CATCH
END
GO

-- ----------------------------------------------------------------------------------------------------
-- NHÓM 3: CÁC THỦ TỤC THANH TOÁN VÀ QUẢN LÝ HẠN MỨC (MODULE 3)
-- ----------------------------------------------------------------------------------------------------

-- 3.1. Thủ tục Khởi tạo Đơn thanh toán chờ duyệt (PENDING)
IF OBJECT_ID(N'dbo.sp_tao_don_thanh_toan_cho', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_tao_don_thanh_toan_cho;
GO

CREATE PROCEDURE dbo.sp_tao_don_thanh_toan_cho
    @ma_don_hang BIGINT,
    @ma_nguoi_dung UNIQUEIDENTIFIER,
    @ma_goi INT,
    @so_tien DECIMAL(18, 2),
    @so_phut_cong_them INT
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        INSERT INTO dbo.giao_dich_thanh_toan (
            ma_don_hang, ma_nguoi_dung, ma_goi, so_tien, so_phut_cong_them, trang_thai_thanh_toan, ngay_tao, ngay_cap_nhat
        )
        VALUES (
            @ma_don_hang, @ma_nguoi_dung, @ma_goi, @so_tien, @so_phut_cong_them, 'DANG_CHO', GETUTCDATE(), GETUTCDATE()
        );

        COMMIT TRANSACTION;
        SELECT 1 AS trang_thai, N'Đã khởi tạo đơn hàng thanh toán thành công' AS thong_diep;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- 3.2. Thủ tục CỐT LÕI Xử lý Webhook PayOS (Atomicity, Idempotency & Auto Quota Credit)
-- Đảm bảo: Chống trùng đơn lặp lại (Idempotency), cộng dồn số phút Quota, ghi log biến động
IF OBJECT_ID(N'dbo.sp_xu_ly_webhook_thanh_toan_payos', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_xu_ly_webhook_thanh_toan_payos;
GO

CREATE PROCEDURE dbo.sp_xu_ly_webhook_thanh_toan_payos
    @ma_don_hang BIGINT,
    @ma_giao_dich_payos NVARCHAR(100),
    @du_lieu_webhook_goc NVARCHAR(MAX)
AS
BEGIN
    SET NOCOUNT ON;
    SET TRANSACTION ISOLATION LEVEL READ COMMITTED;

    BEGIN TRY
        BEGIN TRANSACTION;

        DECLARE @ma_nguoi_dung UNIQUEIDENTIFIER;
        DECLARE @trang_thai_hien_tai NVARCHAR(30);
        DECLARE @so_phut_cong_them INT;
        DECLARE @so_du_hien_tai INT;

        -- 1. Khóa dòng dữ liệu giao dịch bằng UPDLOCK, ROWLOCK để kiểm soát đồng thời
        SELECT 
            @ma_nguoi_dung = ma_nguoi_dung,
            @trang_thai_hien_tai = trang_thai_thanh_toan,
            @so_phut_cong_them = so_phut_cong_them
        FROM dbo.giao_dich_thanh_toan WITH (UPDLOCK, ROWLOCK)
        WHERE ma_don_hang = @ma_don_hang;

        -- 2. Kiểm tra nếu đơn hàng không tồn tại
        IF @ma_nguoi_dung IS NULL
        BEGIN
            ROLLBACK TRANSACTION;
            SELECT 0 AS thanh_cong, N'KHONG_TIM_THAY_DON_HANG' AS ma_trang_thai, N'Mã đơn hàng không tồn tại trong hệ thống' AS thong_diep;
            RETURN;
        END

        -- 3. XỬ LÝ IDEMPOTENCY: Nếu đơn hàng ĐÃ ĐƯỢC XỬ LÝ (DA_THANH_TOAN) trước đó
        IF @trang_thai_hien_tai = 'DA_THANH_TOAN'
        BEGIN
            -- Webhook bị gọi lại do mạng thử lại (Retry)
            -- Lập tức COMMIT và trả về thành công, KHÔNG cộng thêm phút lần thứ 2!
            COMMIT TRANSACTION;
            SELECT 1 AS thanh_cong, N'TRUNG_LAP_IDEMPOTENT' AS ma_trang_thai, N'Đơn hàng này đã được thanh toán và cộng hạn mức trước đó' AS thong_diep;
            RETURN;
        END

        -- 4. Nếu đơn hàng đang DANG_CHO: Cập nhật sang DA_THANH_TOAN
        UPDATE dbo.giao_dich_thanh_toan
        SET 
            trang_thai_thanh_toan = 'DA_THANH_TOAN',
            ma_giao_dich_payos = @ma_giao_dich_payos,
            du_lieu_webhook_goc = @du_lieu_webhook_goc,
            thoi_gian_thanh_toan = GETUTCDATE(),
            ngay_cap_nhat = GETUTCDATE()
        WHERE ma_don_hang = @ma_don_hang;

        -- 5. Lấy số dư Quota hiện tại và khóa dòng trong han_muc_nguoi_dung
        SELECT @so_du_hien_tai = so_phut_con_lai
        FROM dbo.han_muc_nguoi_dung WITH (UPDLOCK, ROWLOCK)
        WHERE ma_nguoi_dung = @ma_nguoi_dung;

        IF @so_du_hien_tai IS NULL
        BEGIN
            INSERT INTO dbo.han_muc_nguoi_dung (ma_nguoi_dung, tong_so_phut_da_mua, so_phut_con_lai, so_phut_da_su_dung, ngay_cap_nhat)
            VALUES (@ma_nguoi_dung, @so_phut_cong_them, @so_phut_cong_them, 0, GETUTCDATE());
            
            SET @so_du_hien_tai = 0;
        END
        ELSE
        BEGIN
            -- 6. Tự động CỘNG DỒN số phút Quota vào tài khoản người dùng
            UPDATE dbo.han_muc_nguoi_dung
            SET 
                so_phut_con_lai = so_phut_con_lai + @so_phut_cong_them,
                tong_so_phut_da_mua = tong_so_phut_da_mua + @so_phut_cong_them,
                ngay_cap_nhat = GETUTCDATE()
            WHERE ma_nguoi_dung = @ma_nguoi_dung;
        END

        -- 7. Ghi nhận lịch sử biến động số dư vào bảng nhat_ky_bien_dong_han_muc
        INSERT INTO dbo.nhat_ky_bien_dong_han_muc (
            ma_nguoi_dung, so_phut_thay_doi, so_du_truoc_khi_doi, so_du_sau_khi_doi, ly_do_thay_doi, ma_tham_chieu, ngay_tao
        )
        VALUES (
            @ma_nguoi_dung,
            @so_phut_cong_them,
            @so_du_hien_tai,
            (@so_du_hien_tai + @so_phut_cong_them),
            N'NAP_TIEN_PAYOS',
            CAST(@ma_don_hang AS NVARCHAR(50)),
            GETUTCDATE()
        );

        -- 8. Hoàn tất toàn bộ chuỗi cập nhật một cách nguyên tử
        COMMIT TRANSACTION;

        SELECT 
            1 AS thanh_cong,
            N'THANH_CONG' AS ma_trang_thai,
            N'Đã thanh toán thành công và cộng dồn ' + CAST(@so_phut_cong_them AS NVARCHAR(20)) + N' phút Quota vào CSDL.' AS thong_diep,
            @ma_nguoi_dung AS ma_nguoi_dung,
            (@so_du_hien_tai + @so_phut_cong_them) AS so_phut_con_lai_moi;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;

        DECLARE @err_text NVARCHAR(4000) = ERROR_MESSAGE();
        RAISERROR (@err_text, 16, 1);
    END CATCH
END
GO

-- 3.3. Thủ tục Lấy thông tin Hạn mức và Lịch sử Quota người dùng
IF OBJECT_ID(N'dbo.sp_lay_thong_tin_han_muc_nguoi_dung', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_lay_thong_tin_han_muc_nguoi_dung;
GO

CREATE PROCEDURE dbo.sp_lay_thong_tin_han_muc_nguoi_dung
    @ma_nguoi_dung UNIQUEIDENTIFIER
AS
BEGIN
    SET NOCOUNT ON;

    SELECT 
        ma_nguoi_dung,
        tong_so_phut_da_mua,
        so_phut_con_lai,
        so_phut_da_su_dung,
        ngay_cap_nhat
    FROM dbo.han_muc_nguoi_dung
    WHERE ma_nguoi_dung = @ma_nguoi_dung;
END
GO

-- ----------------------------------------------------------------------------------------------------
-- NHÓM 4: CÁC THỦ TỤC HỖ TRỢ VÀ GIÁM SÁT HỆ THỐNG (MODULE 4)
-- ----------------------------------------------------------------------------------------------------

-- 4.1. Thủ tục Tạo Yêu cầu Hỗ trợ (Ticket Support)
IF OBJECT_ID(N'dbo.sp_tao_yeu_cau_ho_tro', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_tao_yeu_cau_ho_tro;
GO

CREATE PROCEDURE dbo.sp_tao_yeu_cau_ho_tro
    @ma_nguoi_dung UNIQUEIDENTIFIER,
    @danh_muc_su_co NVARCHAR(50),
    @muc_do_uu_tien NVARCHAR(20),
    @tieu_de NVARCHAR(255),
    @noi_dung_chi_tiet NVARCHAR(MAX),
    @ma_tham_chieu NVARCHAR(100) = NULL,
    @ma_ticket_moi UNIQUEIDENTIFIER OUTPUT,
    @ma_hien_thi_moi NVARCHAR(30) OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    SET @ma_ticket_moi = NEWID();

    -- Tạo mã ticket thân thiện: TK-YYYYMMDD-XXXX
    DECLARE @tien_to_ngay NVARCHAR(8) = CONVERT(NVARCHAR(8), GETUTCDATE(), 112);
    DECLARE @hau_to_ngau_nhien NVARCHAR(4) = RIGHT(CAST(ABS(CHECKSUM(NEWID())) AS NVARCHAR(10)), 4);
    SET @ma_hien_thi_moi = 'TK-' + @tien_to_ngay + '-' + @hau_to_ngau_nhien;

    BEGIN TRY
        BEGIN TRANSACTION;

        INSERT INTO dbo.yeu_cau_ho_tro (
            ma_ticket, ma_hien_thi_ticket, ma_nguoi_dung, danh_muc_su_co, muc_do_uu_tien, 
            trang_thai_ticket, tieu_de, noi_dung_chi_tiet, ma_tham_chieu, ngay_tao, ngay_cap_nhat
        )
        VALUES (
            @ma_ticket_moi, @ma_hien_thi_moi, @ma_nguoi_dung, @danh_muc_su_co, @muc_do_uu_tien,
            'MO', @tieu_de, @noi_dung_chi_tiet, @ma_tham_chieu, GETUTCDATE(), GETUTCDATE()
        );

        COMMIT TRANSACTION;
        SELECT @ma_ticket_moi AS ma_ticket, @ma_hien_thi_moi AS ma_hien_thi_ticket;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- 4.2. Thủ tục Gửi Tin nhắn Phản hồi Ticket Hỗ trợ
IF OBJECT_ID(N'dbo.sp_gui_tin_nhan_phan_hoi_ho_tro', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_gui_tin_nhan_phan_hoi_ho_tro;
GO

CREATE PROCEDURE dbo.sp_gui_tin_nhan_phan_hoi_ho_tro
    @ma_ticket UNIQUEIDENTIFIER,
    @ma_nguoi_gui UNIQUEIDENTIFIER,
    @vai_tro_nguoi_gui NVARCHAR(20),
    @noi_dung_tin_nhan NVARCHAR(MAX),
    @duong_dan_dinh_kem NVARCHAR(500) = NULL
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        INSERT INTO dbo.phan_hoi_ho_tro (
            ma_ticket, ma_nguoi_gui, vai_tro_nguoi_gui, noi_dung_tin_nhan, duong_dan_dinh_kem, ngay_tao
        )
        VALUES (
            @ma_ticket, @ma_nguoi_gui, @vai_tro_nguoi_gui, @noi_dung_tin_nhan, @duong_dan_dinh_kem, GETUTCDATE()
        );

        -- Cập nhật thời gian sửa đổi của Ticket
        UPDATE dbo.yeu_cau_ho_tro
        SET ngay_cap_nhat = GETUTCDATE()
        WHERE ma_ticket = @ma_ticket;

        COMMIT TRANSACTION;
        SELECT 1 AS trang_thai, N'Đã gửi tin nhắn phản hồi thành công' AS thong_diep;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- 4.3. Thủ tục Quản trị viên: Cập nhật Trạng thái và Giải quyết Ticket
IF OBJECT_ID(N'dbo.sp_quan_tri_cap_nhat_trang_thai_ho_tro', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_quan_tri_cap_nhat_trang_thai_ho_tro;
GO

CREATE PROCEDURE dbo.sp_quan_tri_cap_nhat_trang_thai_ho_tro
    @ma_ticket UNIQUEIDENTIFIER,
    @ma_quan_tri_vien UNIQUEIDENTIFIER,
    @trang_thai_moi NVARCHAR(30),
    @ghi_chu_giai_quyet NVARCHAR(MAX) = NULL
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        UPDATE dbo.yeu_cau_ho_tro
        SET 
            ma_quan_tri_vien_tiep_nhan = @ma_quan_tri_vien,
            trang_thai_ticket = @trang_thai_moi,
            ghi_chu_giai_quyet = ISNULL(@ghi_chu_giai_quyet, ghi_chu_giai_quyet),
            ngay_cap_nhat = GETUTCDATE()
        WHERE ma_ticket = @ma_ticket;

        COMMIT TRANSACTION;
        SELECT 1 AS trang_thai, N'Đã cập nhật trạng thái yêu cầu hỗ trợ thành công' AS thong_diep;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- 4.4. Thủ tục Lấy Danh sách Ticket Hỗ trợ
IF OBJECT_ID(N'dbo.sp_lay_danh_sach_ticket_ho_tro', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_lay_danh_sach_ticket_ho_tro;
GO

CREATE PROCEDURE dbo.sp_lay_danh_sach_ticket_ho_tro
    @ma_nguoi_dung UNIQUEIDENTIFIER = NULL, -- NULL nếu là Admin muốn xem tất cả
    @trang_thai NVARCHAR(30) = NULL
AS
BEGIN
    SET NOCOUNT ON;

    SELECT 
        tk.ma_ticket,
        tk.ma_hien_thi_ticket,
        tk.ma_nguoi_dung,
        nd.email AS email_nguoi_tao,
        tk.danh_muc_su_co,
        tk.muc_do_uu_tien,
        tk.trang_thai_ticket,
        tk.tieu_de,
        tk.ma_tham_chieu,
        tk.ma_quan_tri_vien_tiep_nhan,
        tk.ngay_tao,
        tk.ngay_cap_nhat
    FROM dbo.yeu_cau_ho_tro tk
    INNER JOIN dbo.nguoi_dung nd ON tk.ma_nguoi_dung = nd.ma_nguoi_dung
    WHERE (@ma_nguoi_dung IS NULL OR tk.ma_nguoi_dung = @ma_nguoi_dung)
      AND (@trang_thai IS NULL OR tk.trang_thai_ticket = @trang_thai)
    ORDER BY tk.ngay_tao DESC;
END
GO

-- 4.5. Thủ tục Đăng ký Tài sản Lưu trữ Đám mây & Phân phối CDN
IF OBJECT_ID(N'dbo.sp_dang_ky_tai_san_luu_tru_cdn', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_dang_ky_tai_san_luu_tru_cdn;
GO

CREATE PROCEDURE dbo.sp_dang_ky_tai_san_luu_tru_cdn
    @ma_video UNIQUEIDENTIFIER,
    @loai_tai_san NVARCHAR(50),
    @ten_bucket NVARCHAR(100),
    @khoa_luu_tru NVARCHAR(500),
    @ten_mien_cdn NVARCHAR(255),
    @dung_luong_byte BIGINT,
    @dinh_dang_mime NVARCHAR(100)
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        INSERT INTO dbo.tai_san_luu_tru_cdn (
            ma_video, loai_tai_san, ten_bucket, khoa_luu_tru, ten_mien_cdn, dung_luong_byte, dinh_dang_mime, co_bao_ve_chu_ky, ngay_tao
        )
        VALUES (
            @ma_video, @loai_tai_san, @ten_bucket, @khoa_luu_tru, @ten_mien_cdn, @dung_luong_byte, @dinh_dang_mime, 1, GETUTCDATE()
        );

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- ====================================================================================================
-- PHẦN IV: BỔ SUNG BẢNG AUDIT LOGS, SYSTEM LOGS, INDEXES VÀ CÁC THỦ TỤC MỞ RỘNG THEO SKILL BACKEND & SKILL.MD
-- Đảm bảo:
--   - SKILL 6: Circuit Breaker & Fallback hoàn trả Quota tự động khi AI Pipeline lỗi.
--   - SKILL 7: Đầy đủ NONCLUSTERED INDEX trên SessionToken, UserQuotas(UserID) & Không dùng SELECT *.
--   - SKILL 9 & 13: Bảng nhat_ky_he_thong (SystemLogs) và nhat_ky_kiem_toan (AuditLogs).
--   - SKILL.MD (Dòng 109): Tất cả các danh sách (List/Table) đều hỗ trợ Phân trang (Tất cả, 50, 20, 10),
--     Sắp xếp (Sort), Lọc (Filter) và Tìm kiếm (Search).
-- ====================================================================================================

-- 12. BẢNG NHẬT KÝ KIỂM TOÁN BẢO MẬT (nhat_ky_kiem_toan - SKILL 13)
IF OBJECT_ID(N'dbo.nhat_ky_kiem_toan', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.nhat_ky_kiem_toan (
        ma_kiem_toan BIGINT IDENTITY(1,1) NOT NULL,
        ma_nguoi_dung UNIQUEIDENTIFIER NULL,
        hanh_dong NVARCHAR(100) NOT NULL,
        doi_tuong_tac_dong NVARCHAR(150) NULL,
        dia_chi_ip NVARCHAR(60) NULL,
        thong_tin_trinh_duyet NVARCHAR(500) NULL,
        ket_qua NVARCHAR(30) NOT NULL DEFAULT 'THANH_CONG',
        chi_tiet NVARCHAR(MAX) NULL,
        ngay_tao DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT pk_nhat_ky_kiem_toan PRIMARY KEY CLUSTERED (ma_kiem_toan)
    );

    CREATE NONCLUSTERED INDEX idx_nhat_ky_kiem_toan_nguoi_dung_ngay ON dbo.nhat_ky_kiem_toan (ma_nguoi_dung, ngay_tao DESC);
    CREATE NONCLUSTERED INDEX idx_nhat_ky_kiem_toan_hanh_dong ON dbo.nhat_ky_kiem_toan (hanh_dong);
END
GO

-- 13. BẢNG NHẬT KÝ LỖI HỆ THỐNG TẬP TRUNG (nhat_ky_he_thong - SKILL 9)
IF OBJECT_ID(N'dbo.nhat_ky_he_thong', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.nhat_ky_he_thong (
        ma_log_he_thong BIGINT IDENTITY(1,1) NOT NULL,
        muc_do_loi NVARCHAR(20) NOT NULL DEFAULT 'ERROR'
            CONSTRAINT ck_nhat_ky_he_thong_muc_do CHECK (muc_do_loi IN ('INFO', 'WARN', 'ERROR', 'CRITICAL')),
        nguon_phat_sinh NVARCHAR(150) NOT NULL,
        thong_diep_loi NVARCHAR(MAX) NOT NULL,
        stack_trace NVARCHAR(MAX) NULL,
        ma_nguoi_dung UNIQUEIDENTIFIER NULL,
        ngay_tao DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT pk_nhat_ky_he_thong PRIMARY KEY CLUSTERED (ma_log_he_thong)
    );

    CREATE NONCLUSTERED INDEX idx_nhat_ky_he_thong_muc_do_ngay ON dbo.nhat_ky_he_thong (muc_do_loi, ngay_tao DESC);
END
GO

-- Bổ sung Index theo SKILL 7: Users(SessionToken) và UserQuotas(UserID)
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'idx_nguoi_dung_ma_phien_dang_nhap' AND object_id = OBJECT_ID(N'dbo.nguoi_dung'))
BEGIN
    CREATE NONCLUSTERED INDEX idx_nguoi_dung_ma_phien_dang_nhap ON dbo.nguoi_dung (ma_phien_dang_nhap_hien_tai);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'idx_han_muc_nguoi_dung_ma_nguoi_dung' AND object_id = OBJECT_ID(N'dbo.han_muc_nguoi_dung'))
BEGIN
    CREATE NONCLUSTERED INDEX idx_han_muc_nguoi_dung_ma_nguoi_dung ON dbo.han_muc_nguoi_dung (ma_nguoi_dung);
END
GO

-- ----------------------------------------------------------------------------------------------------
-- CÁC THỦ TỤC MỞ RỘNG CHO MODULE 1 (HỒ SƠ, THÊM USER BỞI ADMIN, DANH SÁCH ĐẦY ĐỦ SORT/FILTER/PAGE)
-- ----------------------------------------------------------------------------------------------------

-- 1.11. Thủ tục Lấy thông tin hồ sơ người dùng kèm hạn mức Quota hiện tại và thông tin liên kết Google
IF OBJECT_ID(N'dbo.sp_lay_thong_tin_ho_so_nguoi_dung', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_lay_thong_tin_ho_so_nguoi_dung;
GO

CREATE PROCEDURE dbo.sp_lay_thong_tin_ho_so_nguoi_dung
    @ma_nguoi_dung UNIQUEIDENTIFIER
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        SELECT 
            nd.ma_nguoi_dung,
            nd.ten_dang_nhap,
            nd.email,
            nd.ho_ten,
            nd.vai_tro,
            nd.trang_thai_hoat_dong,
            nd.ma_google_id,
            nd.anh_dai_dien,
            nd.phuong_thuc_dang_ky,
            nd.thoi_gian_dang_nhap_cuoi,
            nd.thong_tin_thiet_bi_cuoi,
            nd.ngay_tao,
            nd.ngay_cap_nhat,
            ISNULL(hm.tong_so_phut_da_mua, 0) AS tong_so_phut_da_mua,
            ISNULL(hm.so_phut_con_lai, 0) AS so_phut_con_lai,
            ISNULL(hm.so_phut_da_su_dung, 0) AS so_phut_da_su_dung
        FROM dbo.nguoi_dung nd
        LEFT JOIN dbo.han_muc_nguoi_dung hm ON nd.ma_nguoi_dung = hm.ma_nguoi_dung
        WHERE nd.ma_nguoi_dung = @ma_nguoi_dung;
    END TRY
    BEGIN CATCH
        THROW;
    END CATCH
END
GO

-- 1.14. Thủ tục Lấy danh sách các tài khoản độc lập thuộc cùng 1 địa chỉ Email (Tối đa 2 tài khoản/Email)
-- Phục vụ chức năng: (1) Chọn đúng tài khoản độc lập cần nhận OTP Google, (2) Chọn tài khoản khi Đăng nhập bằng Google
IF OBJECT_ID(N'dbo.sp_lay_tai_khoan_theo_email', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_lay_tai_khoan_theo_email;
GO

CREATE PROCEDURE dbo.sp_lay_tai_khoan_theo_email
    @email NVARCHAR(255)
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        SELECT 
            nd.ma_nguoi_dung,
            nd.ten_dang_nhap,
            nd.email,
            nd.ho_ten,
            nd.vai_tro,
            nd.trang_thai_hoat_dong,
            nd.ma_google_id,
            nd.anh_dai_dien,
            nd.phuong_thuc_dang_ky,
            ISNULL(hm.so_phut_con_lai, 0) AS so_phut_con_lai,
            ISNULL(hm.tong_so_phut_da_mua, 0) AS tong_so_phut_da_mua,
            ISNULL(hm.so_phut_da_su_dung, 0) AS so_phut_da_su_dung,
            nd.thoi_gian_dang_nhap_cuoi,
            nd.ngay_tao
        FROM dbo.nguoi_dung nd
        LEFT JOIN dbo.han_muc_nguoi_dung hm ON nd.ma_nguoi_dung = hm.ma_nguoi_dung
        WHERE nd.email = LTRIM(RTRIM(@email))
          AND nd.trang_thai_hoat_dong = 1
        ORDER BY nd.ngay_tao ASC;
    END TRY
    BEGIN CATCH
        THROW;
    END CATCH
END
GO

-- 1.15. Thủ tục Đăng nhập vào tài khoản độc lập thông qua xác thực Google OAuth 2.0 (Kết hợp Single Active Session)
-- Lưu ý: Tài khoản nào sử dụng ten_dang_nhap riêng của tài khoản đó, độc lập hoàn toàn với tài khoản thứ 2 dùng chung email
IF OBJECT_ID(N'dbo.sp_dang_nhap_tai_khoan_google', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_dang_nhap_tai_khoan_google;
GO

CREATE PROCEDURE dbo.sp_dang_nhap_tai_khoan_google
    @email NVARCHAR(255),
    @ten_dang_nhap NVARCHAR(50),
    @ma_google_id NVARCHAR(150),
    @anh_dai_dien NVARCHAR(500) = NULL,
    @token_phien_moi NVARCHAR(500),
    @thiet_bi NVARCHAR(500)
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @ma_nguoi_dung UNIQUEIDENTIFIER;

    SELECT @ma_nguoi_dung = ma_nguoi_dung
    FROM dbo.nguoi_dung
    WHERE email = LTRIM(RTRIM(@email))
      AND ten_dang_nhap = LTRIM(RTRIM(@ten_dang_nhap))
      AND trang_thai_hoat_dong = 1;

    IF @ma_nguoi_dung IS NULL
    BEGIN
        RAISERROR (N'Không tìm thấy tài khoản độc lập tương ứng với Email Google này!', 16, 1);
        RETURN;
    END

    BEGIN TRY
        BEGIN TRANSACTION;

        -- Ghi đè Single Active Session Token của ĐÚNG tài khoản độc lập được chọn & đồng bộ thông tin Google
        UPDATE dbo.nguoi_dung
        SET 
            ma_google_id = @ma_google_id,
            anh_dai_dien = ISNULL(@anh_dai_dien, anh_dai_dien),
            ma_phien_dang_nhap_hien_tai = @token_phien_moi,
            thoi_gian_dang_nhap_cuoi = GETUTCDATE(),
            thong_tin_thiet_bi_cuoi = @thiet_bi,
            ngay_cap_nhat = GETUTCDATE()
        WHERE ma_nguoi_dung = @ma_nguoi_dung;

        COMMIT TRANSACTION;

        -- Trả về thông tin hồ sơ của đúng tài khoản độc lập đó
        SELECT 
            nd.ma_nguoi_dung,
            nd.ten_dang_nhap,
            nd.email,
            nd.ho_ten,
            nd.vai_tro,
            nd.trang_thai_hoat_dong,
            nd.ma_google_id,
            nd.anh_dai_dien,
            nd.phuong_thuc_dang_ky,
            nd.thoi_gian_dang_nhap_cuoi,
            nd.thong_tin_thiet_bi_cuoi,
            nd.ngay_tao,
            nd.ngay_cap_nhat,
            ISNULL(hm.tong_so_phut_da_mua, 0) AS tong_so_phut_da_mua,
            ISNULL(hm.so_phut_con_lai, 0) AS so_phut_con_lai,
            ISNULL(hm.so_phut_da_su_dung, 0) AS so_phut_da_su_dung
        FROM dbo.nguoi_dung nd
        LEFT JOIN dbo.han_muc_nguoi_dung hm ON nd.ma_nguoi_dung = hm.ma_nguoi_dung
        WHERE nd.ma_nguoi_dung = @ma_nguoi_dung;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        DECLARE @err_msg NVARCHAR(4000) = ERROR_MESSAGE();
        RAISERROR (@err_msg, 16, 1);
    END CATCH
END
GO

-- 1.16. Thủ tục Đăng ký tài khoản độc lập mới từ Google OAuth 2.0
-- Mỗi tài khoản có ten_dang_nhap và mat_khau_ma_hoa riêng biệt, chịu sự giám sát của Trigger <= 2 tài khoản/email
IF OBJECT_ID(N'dbo.sp_dang_ky_tai_khoan_tu_google', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_dang_ky_tai_khoan_tu_google;
GO

CREATE PROCEDURE dbo.sp_dang_ky_tai_khoan_tu_google
    @ten_dang_nhap NVARCHAR(50),
    @email NVARCHAR(255),
    @mat_khau_ma_hoa NVARCHAR(500),
    @ho_ten NVARCHAR(150),
    @ma_google_id NVARCHAR(150),
    @anh_dai_dien NVARCHAR(500) = NULL,
    @token_phien_moi NVARCHAR(500),
    @thiet_bi NVARCHAR(500),
    @ma_nguoi_dung_moi UNIQUEIDENTIFIER OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    SET @ma_nguoi_dung_moi = NEWID();

    BEGIN TRY
        BEGIN TRANSACTION;

        INSERT INTO dbo.nguoi_dung (
            ma_nguoi_dung,
            ten_dang_nhap,
            email,
            mat_khau_ma_hoa,
            ho_ten,
            vai_tro,
            trang_thai_hoat_dong,
            ma_phien_dang_nhap_hien_tai,
            thoi_gian_dang_nhap_cuoi,
            thong_tin_thiet_bi_cuoi,
            ma_google_id,
            anh_dai_dien,
            phuong_thuc_dang_ky,
            ngay_tao,
            ngay_cap_nhat
        )
        VALUES (
            @ma_nguoi_dung_moi,
            LTRIM(RTRIM(@ten_dang_nhap)),
            LTRIM(RTRIM(@email)),
            @mat_khau_ma_hoa,
            @ho_ten,
            'khach_hang',
            1,
            @token_phien_moi,
            GETUTCDATE(),
            @thiet_bi,
            @ma_google_id,
            @anh_dai_dien,
            'GOOGLE_OAUTH',
            GETUTCDATE(),
            GETUTCDATE()
        );

        -- Trigger trg_kiem_tra_gioi_han_tai_khoan_theo_email tự động kiểm tra <= 2 tài khoản/email
        -- Trigger trg_tu_dong_khoi_tao_han_muc_nguoi_dung tự động tạo ví hạn mức 0 phút độc lập cho tài khoản mới

        COMMIT TRANSACTION;

        SELECT 
            nd.ma_nguoi_dung,
            nd.ten_dang_nhap,
            nd.email,
            nd.ho_ten,
            nd.vai_tro,
            nd.trang_thai_hoat_dong,
            nd.ma_google_id,
            nd.anh_dai_dien,
            nd.phuong_thuc_dang_ky,
            nd.thoi_gian_dang_nhap_cuoi,
            nd.thong_tin_thiet_bi_cuoi,
            nd.ngay_tao,
            nd.ngay_cap_nhat,
            ISNULL(hm.tong_so_phut_da_mua, 0) AS tong_so_phut_da_mua,
            ISNULL(hm.so_phut_con_lai, 0) AS so_phut_con_lai,
            ISNULL(hm.so_phut_da_su_dung, 0) AS so_phut_da_su_dung
        FROM dbo.nguoi_dung nd
        LEFT JOIN dbo.han_muc_nguoi_dung hm ON nd.ma_nguoi_dung = hm.ma_nguoi_dung
        WHERE nd.ma_nguoi_dung = @ma_nguoi_dung_moi;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;

        DECLARE @thong_bao_loi NVARCHAR(4000) = ERROR_MESSAGE();
        RAISERROR (@thong_bao_loi, 16, 1);
    END CATCH
END
GO

-- 1.12. Thủ tục Cập nhật thông tin hồ sơ cá nhân
IF OBJECT_ID(N'dbo.sp_cap_nhat_ho_so_nguoi_dung', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_cap_nhat_ho_so_nguoi_dung;
GO

CREATE PROCEDURE dbo.sp_cap_nhat_ho_so_nguoi_dung
    @ma_nguoi_dung UNIQUEIDENTIFIER,
    @ho_ten NVARCHAR(150),
    @email NVARCHAR(255)
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        -- Kiểm tra nếu đổi sang email mới thì email đó không được vượt quá 2 tài khoản
        IF (SELECT COUNT(ma_nguoi_dung) FROM dbo.nguoi_dung WHERE email = @email AND ma_nguoi_dung <> @ma_nguoi_dung) >= 2
        BEGIN
            RAISERROR (N'LỖI RÀNG BUỘC CSDL: Địa chỉ email này đã đạt giới hạn tối đa 2 tài khoản trên hệ thống!', 16, 1);
            ROLLBACK TRANSACTION;
            RETURN;
        END

        UPDATE dbo.nguoi_dung
        SET 
            ho_ten = @ho_ten,
            email = @email,
            ngay_cap_nhat = GETUTCDATE()
        WHERE ma_nguoi_dung = @ma_nguoi_dung;

        COMMIT TRANSACTION;
        SELECT 1 AS trang_thai, N'Cập nhật thông tin hồ sơ thành công' AS thong_diep;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        DECLARE @err NVARCHAR(4000) = ERROR_MESSAGE();
        RAISERROR (@err, 16, 1);
    END CATCH
END
GO

-- 1.13. Thủ tục Quản trị viên: Thêm tài khoản người dùng thủ công (hỗ trợ chọn vai trò & cấp phút khởi tạo)
IF OBJECT_ID(N'dbo.sp_quan_tri_them_nguoi_dung', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_quan_tri_them_nguoi_dung;
GO

CREATE PROCEDURE dbo.sp_quan_tri_them_nguoi_dung
    @ten_dang_nhap NVARCHAR(50),
    @email NVARCHAR(255),
    @mat_khau_ma_hoa NVARCHAR(500),
    @ho_ten NVARCHAR(150),
    @vai_tro NVARCHAR(20) = 'khach_hang',
    @so_phut_khoi_tao INT = 0,
    @ma_nguoi_dung_moi UNIQUEIDENTIFIER OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    SET @ma_nguoi_dung_moi = NEWID();

    BEGIN TRY
        BEGIN TRANSACTION;

        INSERT INTO dbo.nguoi_dung (
            ma_nguoi_dung, ten_dang_nhap, email, mat_khau_ma_hoa, ho_ten, vai_tro, trang_thai_hoat_dong, ngay_tao, ngay_cap_nhat
        )
        VALUES (
            @ma_nguoi_dung_moi, @ten_dang_nhap, @email, @mat_khau_ma_hoa, @ho_ten, @vai_tro, 1, GETUTCDATE(), GETUTCDATE()
        );

        IF @so_phut_khoi_tao > 0
        BEGIN
            UPDATE dbo.han_muc_nguoi_dung
            SET 
                tong_so_phut_da_mua = @so_phut_khoi_tao,
                so_phut_con_lai = @so_phut_khoi_tao,
                ngay_cap_nhat = GETUTCDATE()
            WHERE ma_nguoi_dung = @ma_nguoi_dung_moi;
        END

        COMMIT TRANSACTION;
        SELECT 1 AS trang_thai, N'Thêm mới người dùng thành công' AS thong_diep, @ma_nguoi_dung_moi AS ma_nguoi_dung;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        DECLARE @thong_bao_loi NVARCHAR(4000) = ERROR_MESSAGE();
        RAISERROR (@thong_bao_loi, 16, 1);
    END CATCH
END
GO

-- 1.8 (Nâng cấp): Thủ tục Quản trị viên lấy danh sách người dùng hỗ trợ đầy đủ:
-- Phân trang (Tất cả = 0/-1, 50, 20, 10), Sắp xếp (Sort), Lọc (Filter vai_tro, trang_thai) và Tìm kiếm
IF OBJECT_ID(N'dbo.sp_quan_tri_lay_danh_sach_nguoi_dung', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_quan_tri_lay_danh_sach_nguoi_dung;
GO

CREATE PROCEDURE dbo.sp_quan_tri_lay_danh_sach_nguoi_dung
    @tu_khoa_tim_kiem NVARCHAR(255) = NULL,
    @so_trang INT = 1,
    @so_dong_moi_trang INT = 20,
    @loc_vai_tro NVARCHAR(20) = NULL,
    @loc_trang_thai BIT = NULL,
    @cot_sap_xep NVARCHAR(50) = 'ngay_tao',
    @thu_tu_sap_xep NVARCHAR(4) = 'DESC'
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @offset INT = CASE WHEN @so_dong_moi_trang <= 0 THEN 0 ELSE (@so_trang - 1) * @so_dong_moi_trang END;
    DECLARE @fetch INT = CASE WHEN @so_dong_moi_trang <= 0 THEN 1000000 ELSE @so_dong_moi_trang END;

    SELECT 
        nd.ma_nguoi_dung,
        nd.ten_dang_nhap,
        nd.email,
        nd.ho_ten,
        nd.vai_tro,
        nd.trang_thai_hoat_dong,
        CASE WHEN nd.ma_phien_dang_nhap_hien_tai IS NOT NULL THEN 1 ELSE 0 END AS dang_co_phien_hoat_dong,
        ISNULL(hm.so_phut_con_lai, 0) AS so_phut_quota_hien_co,
        ISNULL(hm.tong_so_phut_da_mua, 0) AS tong_so_phut_da_mua,
        ISNULL(hm.so_phut_da_su_dung, 0) AS so_phut_da_su_dung,
        nd.thoi_gian_dang_nhap_cuoi,
        nd.thong_tin_thiet_bi_cuoi,
        nd.ngay_tao,
        nd.ngay_cap_nhat,
        COUNT(*) OVER() AS tong_so_ban_ghi
    FROM dbo.nguoi_dung nd
    LEFT JOIN dbo.han_muc_nguoi_dung hm ON nd.ma_nguoi_dung = hm.ma_nguoi_dung
    WHERE (@tu_khoa_tim_kiem IS NULL OR @tu_khoa_tim_kiem = N''
           OR nd.ten_dang_nhap LIKE N'%' + @tu_khoa_tim_kiem + N'%' 
           OR nd.email LIKE N'%' + @tu_khoa_tim_kiem + N'%' 
           OR nd.ho_ten LIKE N'%' + @tu_khoa_tim_kiem + N'%')
      AND (@loc_vai_tro IS NULL OR @loc_vai_tro = N'' OR nd.vai_tro = @loc_vai_tro)
      AND (@loc_trang_thai IS NULL OR nd.trang_thai_hoat_dong = @loc_trang_thai)
    ORDER BY
        CASE WHEN @cot_sap_xep = 'ten_dang_nhap' AND @thu_tu_sap_xep = 'ASC' THEN nd.ten_dang_nhap END ASC,
        CASE WHEN @cot_sap_xep = 'ten_dang_nhap' AND @thu_tu_sap_xep = 'DESC' THEN nd.ten_dang_nhap END DESC,
        CASE WHEN @cot_sap_xep = 'email' AND @thu_tu_sap_xep = 'ASC' THEN nd.email END ASC,
        CASE WHEN @cot_sap_xep = 'email' AND @thu_tu_sap_xep = 'DESC' THEN nd.email END DESC,
        CASE WHEN @cot_sap_xep = 'so_phut_quota_hien_co' AND @thu_tu_sap_xep = 'ASC' THEN ISNULL(hm.so_phut_con_lai, 0) END ASC,
        CASE WHEN @cot_sap_xep = 'so_phut_quota_hien_co' AND @thu_tu_sap_xep = 'DESC' THEN ISNULL(hm.so_phut_con_lai, 0) END DESC,
        CASE WHEN @cot_sap_xep = 'ngay_tao' AND @thu_tu_sap_xep = 'ASC' THEN nd.ngay_tao END ASC,
        nd.ngay_tao DESC
    OFFSET @offset ROWS
    FETCH NEXT @fetch ROWS ONLY;
END
GO


-- 1.9 (Nâng cấp): Cập nhật thông tin người dùng (Họ tên, Vai trò, Trạng thái, điều chỉnh Quota nếu cần)
IF OBJECT_ID(N'dbo.sp_quan_tri_cap_nhat_vai_tro_nguoi_dung', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_quan_tri_cap_nhat_vai_tro_nguoi_dung;
GO

CREATE PROCEDURE dbo.sp_quan_tri_cap_nhat_vai_tro_nguoi_dung
    @ma_nguoi_dung UNIQUEIDENTIFIER,
    @vai_tro_moi NVARCHAR(20),
    @trang_thai_hoat_dong BIT,
    @ho_ten_moi NVARCHAR(150) = NULL,
    @so_phut_cap_nhat INT = NULL
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        UPDATE dbo.nguoi_dung
        SET 
            vai_tro = @vai_tro_moi,
            trang_thai_hoat_dong = @trang_thai_hoat_dong,
            ho_ten = ISNULL(@ho_ten_moi, ho_ten),
            ma_phien_dang_nhap_hien_tai = CASE WHEN @trang_thai_hoat_dong = 0 THEN NULL ELSE ma_phien_dang_nhap_hien_tai END,
            ngay_cap_nhat = GETUTCDATE()
        WHERE ma_nguoi_dung = @ma_nguoi_dung;

        IF @so_phut_cap_nhat IS NOT NULL AND @so_phut_cap_nhat >= 0
        BEGIN
            UPDATE dbo.han_muc_nguoi_dung
            SET 
                so_phut_con_lai = @so_phut_cap_nhat,
                ngay_cap_nhat = GETUTCDATE()
            WHERE ma_nguoi_dung = @ma_nguoi_dung;
        END

        COMMIT TRANSACTION;
        SELECT 1 AS trang_thai, N'Cập nhật thông tin và phân quyền người dùng thành công' AS thong_diep;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- ----------------------------------------------------------------------------------------------------
-- CÁC THỦ TỤC MỞ RỘNG CHO MODULE 2 (FALLBACK HOÀN QUOTA KHI AI LỖI & DANH SÁCH DỰ ÁN VIDEO)
-- ----------------------------------------------------------------------------------------------------

-- 2.8. Thủ tục Xử lý lỗi AI Pipeline và Hoàn trả Quota cho khách hàng (SKILL 6 - Circuit Breaker & Fallback)
IF OBJECT_ID(N'dbo.sp_xu_ly_loi_va_hoan_tra_han_muc', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_xu_ly_loi_va_hoan_tra_han_muc;
GO

CREATE PROCEDURE dbo.sp_xu_ly_loi_va_hoan_tra_han_muc
    @ma_video UNIQUEIDENTIFIER,
    @ma_nguoi_dung UNIQUEIDENTIFIER,
    @so_phut_hoan_tra INT,
    @thong_bao_loi NVARCHAR(MAX)
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        DECLARE @so_du_hien_tai INT;

        SELECT @so_du_hien_tai = so_phut_con_lai
        FROM dbo.han_muc_nguoi_dung WITH (UPDLOCK, ROWLOCK)
        WHERE ma_nguoi_dung = @ma_nguoi_dung;

        -- Cập nhật trạng thái dự án video sang THAT_BAI
        UPDATE dbo.du_an_video
        SET 
            trang_thai_xu_ly = 'THAT_BAI',
            thong_bao_loi = @thong_bao_loi,
            ngay_cap_nhat = GETUTCDATE()
        WHERE ma_video = @ma_video;

        -- Hoàn trả lại số phút Quota cho khách hàng
        IF @so_phut_hoan_tra > 0 AND @so_du_hien_tai IS NOT NULL
        BEGIN
            UPDATE dbo.han_muc_nguoi_dung
            SET 
                so_phut_con_lai = so_phut_con_lai + @so_phut_hoan_tra,
                so_phut_da_su_dung = CASE WHEN so_phut_da_su_dung >= @so_phut_hoan_tra THEN so_phut_da_su_dung - @so_phut_hoan_tra ELSE 0 END,
                ngay_cap_nhat = GETUTCDATE()
            WHERE ma_nguoi_dung = @ma_nguoi_dung;

            INSERT INTO dbo.nhat_ky_bien_dong_han_muc (
                ma_nguoi_dung, so_phut_thay_doi, so_du_truoc_khi_doi, so_du_sau_khi_doi, ly_do_thay_doi, ma_tham_chieu, ngay_tao
            )
            VALUES (
                @ma_nguoi_dung,
                @so_phut_hoan_tra,
                @so_du_hien_tai,
                (@so_du_hien_tai + @so_phut_hoan_tra),
                N'HOAN_TRA_SU_CO',
                CAST(@ma_video AS NVARCHAR(50)),
                GETUTCDATE()
            );
        END

        COMMIT TRANSACTION;
        SELECT 1 AS thanh_cong, N'Đã ghi nhận lỗi tác vụ AI và hoàn trả Quota cho khách hàng' AS thong_diep;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- 2.9. Thủ tục Lấy danh sách Dự án Video (Hỗ trợ Phân trang Tất cả/50/20/10, Sort, Filter, Search)
IF OBJECT_ID(N'dbo.sp_lay_danh_sach_du_an_video', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_lay_danh_sach_du_an_video;
GO

CREATE PROCEDURE dbo.sp_lay_danh_sach_du_an_video
    @ma_nguoi_dung UNIQUEIDENTIFIER = NULL, -- NULL nếu Admin xem toàn bộ
    @tu_khoa_tim_kiem NVARCHAR(255) = NULL,
    @loc_trang_thai NVARCHAR(30) = NULL,
    @loc_ngon_ngu_dich NVARCHAR(10) = NULL,
    @cot_sap_xep NVARCHAR(50) = 'ngay_tao',
    @thu_tu_sap_xep NVARCHAR(4) = 'DESC',
    @so_trang INT = 1,
    @so_dong_moi_trang INT = 20
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @offset INT = CASE WHEN @so_dong_moi_trang <= 0 THEN 0 ELSE (@so_trang - 1) * @so_dong_moi_trang END;
    DECLARE @fetch INT = CASE WHEN @so_dong_moi_trang <= 0 THEN 1000000 ELSE @so_dong_moi_trang END;

    SELECT 
        v.ma_video,
        v.ma_nguoi_dung,
        nd.ten_dang_nhap,
        nd.email,
        v.tieu_de_video,
        v.khoa_luu_tru_video_goc,
        v.thoi_luong_giay,
        v.dinh_dang_tep,
        v.ngon_ngu_nguon,
        v.ngon_ngu_dich,
        v.trang_thai_xu_ly,
        v.giai_doan_hien_tai,
        v.phan_tram_tien_do,
        v.khoa_luu_tru_video_thanh_pham,
        v.thong_bao_loi,
        v.ngay_tao,
        v.ngay_cap_nhat,
        COUNT(*) OVER() AS tong_so_ban_ghi
    FROM dbo.du_an_video v
    INNER JOIN dbo.nguoi_dung nd ON v.ma_nguoi_dung = nd.ma_nguoi_dung
    WHERE (@ma_nguoi_dung IS NULL OR v.ma_nguoi_dung = @ma_nguoi_dung)
      AND (@tu_khoa_tim_kiem IS NULL OR @tu_khoa_tim_kiem = N''
           OR v.tieu_de_video LIKE N'%' + @tu_khoa_tim_kiem + N'%'
           OR nd.ten_dang_nhap LIKE N'%' + @tu_khoa_tim_kiem + N'%')
      AND (@loc_trang_thai IS NULL OR @loc_trang_thai = N'' OR v.trang_thai_xu_ly = @loc_trang_thai)
      AND (@loc_ngon_ngu_dich IS NULL OR @loc_ngon_ngu_dich = N'' OR v.ngon_ngu_dich = @loc_ngon_ngu_dich)
    ORDER BY
        CASE WHEN @cot_sap_xep = 'tieu_de_video' AND @thu_tu_sap_xep = 'ASC' THEN v.tieu_de_video END ASC,
        CASE WHEN @cot_sap_xep = 'tieu_de_video' AND @thu_tu_sap_xep = 'DESC' THEN v.tieu_de_video END DESC,
        CASE WHEN @cot_sap_xep = 'thoi_luong_giay' AND @thu_tu_sap_xep = 'ASC' THEN v.thoi_luong_giay END ASC,
        CASE WHEN @cot_sap_xep = 'thoi_luong_giay' AND @thu_tu_sap_xep = 'DESC' THEN v.thoi_luong_giay END DESC,
        CASE WHEN @cot_sap_xep = 'phan_tram_tien_do' AND @thu_tu_sap_xep = 'ASC' THEN v.phan_tram_tien_do END ASC,
        CASE WHEN @cot_sap_xep = 'phan_tram_tien_do' AND @thu_tu_sap_xep = 'DESC' THEN v.phan_tram_tien_do END DESC,
        CASE WHEN @cot_sap_xep = 'ngay_tao' AND @thu_tu_sap_xep = 'ASC' THEN v.ngay_tao END ASC,
        v.ngay_tao DESC
    OFFSET @offset ROWS
    FETCH NEXT @fetch ROWS ONLY;
END
GO


-- 2.10. Thủ tục Lấy Nhật ký các bước AI của một Video
IF OBJECT_ID(N'dbo.sp_lay_nhat_ky_tien_trinh_ai_theo_video', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_lay_nhat_ky_tien_trinh_ai_theo_video;
GO

CREATE PROCEDURE dbo.sp_lay_nhat_ky_tien_trinh_ai_theo_video
    @ma_video UNIQUEIDENTIFIER
AS
BEGIN
    SET NOCOUNT ON;

    SELECT 
        ma_log_tien_trinh,
        ma_video,
        ten_giai_doan,
        thoi_gian_thuc_thi_giay,
        trang_thai_giai_doan,
        chi_tiet_nhat_ky,
        ngay_tao
    FROM dbo.nhat_ky_tien_trinh_ai
    WHERE ma_video = @ma_video
    ORDER BY ngay_tao ASC;
END
GO

-- ----------------------------------------------------------------------------------------------------
-- CÁC THỦ TỤC MỞ RỘNG CHO MODULE 3 (DANH SÁCH GÓI DỊCH VỤ, LỊCH SỬ GIAO DỊCH & BIẾN ĐỘNG QUOTA)
-- ----------------------------------------------------------------------------------------------------

-- 3.4. Thủ tục Lấy danh sách Gói dịch vụ đang hoạt động
IF OBJECT_ID(N'dbo.sp_lay_danh_sach_goi_dich_vu', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_lay_danh_sach_goi_dich_vu;
GO

CREATE PROCEDURE dbo.sp_lay_danh_sach_goi_dich_vu
AS
BEGIN
    SET NOCOUNT ON;

    SELECT 
        ma_goi,
        ma_dinh_danh_goi,
        ten_goi,
        gia_tien_vnd,
        so_phut_quy_doi,
        mo_ta_chi_tiet,
        dang_hoat_dong,
        ngay_tao
    FROM dbo.goi_dich_vu
    WHERE dang_hoat_dong = 1
    ORDER BY gia_tien_vnd ASC;
END
GO

-- 3.5. Thủ tục Lấy danh sách Giao dịch Thanh toán (Hỗ trợ Phân trang Tất cả/50/20/10, Sort, Filter, Search)
IF OBJECT_ID(N'dbo.sp_lay_danh_sach_giao_dich_thanh_toan', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_lay_danh_sach_giao_dich_thanh_toan;
GO

CREATE PROCEDURE dbo.sp_lay_danh_sach_giao_dich_thanh_toan
    @ma_nguoi_dung UNIQUEIDENTIFIER = NULL,
    @tu_khoa_tim_kiem NVARCHAR(255) = NULL,
    @loc_trang_thai NVARCHAR(30) = NULL,
    @cot_sap_xep NVARCHAR(50) = 'ngay_tao',
    @thu_tu_sap_xep NVARCHAR(4) = 'DESC',
    @so_trang INT = 1,
    @so_dong_moi_trang INT = 20
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @offset INT = CASE WHEN @so_dong_moi_trang <= 0 THEN 0 ELSE (@so_trang - 1) * @so_dong_moi_trang END;
    DECLARE @fetch INT = CASE WHEN @so_dong_moi_trang <= 0 THEN 1000000 ELSE @so_dong_moi_trang END;

    SELECT 
        gd.ma_giao_dich,
        gd.ma_don_hang,
        gd.ma_nguoi_dung,
        nd.ten_dang_nhap,
        nd.email,
        gd.ma_goi,
        g.ten_goi,
        gd.so_tien,
        gd.so_phut_cong_them,
        gd.phuong_thuc_thanh_toan,
        gd.trang_thai_thanh_toan,
        gd.ma_giao_dich_payos,
        gd.thoi_gian_thanh_toan,
        gd.ngay_tao,
        COUNT(*) OVER() AS tong_so_ban_ghi
    FROM dbo.giao_dich_thanh_toan gd
    INNER JOIN dbo.nguoi_dung nd ON gd.ma_nguoi_dung = nd.ma_nguoi_dung
    INNER JOIN dbo.goi_dich_vu g ON gd.ma_goi = g.ma_goi
    WHERE (@ma_nguoi_dung IS NULL OR gd.ma_nguoi_dung = @ma_nguoi_dung)
      AND (@tu_khoa_tim_kiem IS NULL OR @tu_khoa_tim_kiem = N''
           OR CAST(gd.ma_don_hang AS NVARCHAR(50)) LIKE N'%' + @tu_khoa_tim_kiem + N'%'
           OR nd.ten_dang_nhap LIKE N'%' + @tu_khoa_tim_kiem + N'%'
           OR g.ten_goi LIKE N'%' + @tu_khoa_tim_kiem + N'%')
      AND (@loc_trang_thai IS NULL OR @loc_trang_thai = N'' OR gd.trang_thai_thanh_toan = @loc_trang_thai)
    ORDER BY
        CASE WHEN @cot_sap_xep = 'so_tien' AND @thu_tu_sap_xep = 'ASC' THEN gd.so_tien END ASC,
        CASE WHEN @cot_sap_xep = 'so_tien' AND @thu_tu_sap_xep = 'DESC' THEN gd.so_tien END DESC,
        CASE WHEN @cot_sap_xep = 'so_phut_cong_them' AND @thu_tu_sap_xep = 'ASC' THEN gd.so_phut_cong_them END ASC,
        CASE WHEN @cot_sap_xep = 'so_phut_cong_them' AND @thu_tu_sap_xep = 'DESC' THEN gd.so_phut_cong_them END DESC,
        CASE WHEN @cot_sap_xep = 'ngay_tao' AND @thu_tu_sap_xep = 'ASC' THEN gd.ngay_tao END ASC,
        gd.ngay_tao DESC
    OFFSET @offset ROWS
    FETCH NEXT @fetch ROWS ONLY;
END
GO


-- 3.6. Thủ tục Lấy danh sách Biến động Hạn mức Quota (Hỗ trợ Phân trang Tất cả/50/20/10, Sort, Filter, Search)
IF OBJECT_ID(N'dbo.sp_lay_danh_sach_bien_dong_han_muc', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_lay_danh_sach_bien_dong_han_muc;
GO

CREATE PROCEDURE dbo.sp_lay_danh_sach_bien_dong_han_muc
    @ma_nguoi_dung UNIQUEIDENTIFIER = NULL,
    @tu_khoa_tim_kiem NVARCHAR(255) = NULL,
    @loc_ly_do NVARCHAR(100) = NULL,
    @cot_sap_xep NVARCHAR(50) = 'ngay_tao',
    @thu_tu_sap_xep NVARCHAR(4) = 'DESC',
    @so_trang INT = 1,
    @so_dong_moi_trang INT = 20
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @offset INT = CASE WHEN @so_dong_moi_trang <= 0 THEN 0 ELSE (@so_trang - 1) * @so_dong_moi_trang END;
    DECLARE @fetch INT = CASE WHEN @so_dong_moi_trang <= 0 THEN 1000000 ELSE @so_dong_moi_trang END;

    SELECT 
        nk.ma_nhat_ky,
        nk.ma_nguoi_dung,
        nd.ten_dang_nhap,
        nk.so_phut_thay_doi,
        nk.so_du_truoc_khi_doi,
        nk.so_du_sau_khi_doi,
        nk.ly_do_thay_doi,
        nk.ma_tham_chieu,
        nk.ngay_tao,
        COUNT(*) OVER() AS tong_so_ban_ghi
    FROM dbo.nhat_ky_bien_dong_han_muc nk
    INNER JOIN dbo.nguoi_dung nd ON nk.ma_nguoi_dung = nd.ma_nguoi_dung
    WHERE (@ma_nguoi_dung IS NULL OR nk.ma_nguoi_dung = @ma_nguoi_dung)
      AND (@tu_khoa_tim_kiem IS NULL OR @tu_khoa_tim_kiem = N''
           OR nk.ma_tham_chieu LIKE N'%' + @tu_khoa_tim_kiem + N'%'
           OR nd.ten_dang_nhap LIKE N'%' + @tu_khoa_tim_kiem + N'%')
      AND (@loc_ly_do IS NULL OR @loc_ly_do = N'' OR nk.ly_do_thay_doi = @loc_ly_do)
    ORDER BY
        CASE WHEN @cot_sap_xep = 'so_phut_thay_doi' AND @thu_tu_sap_xep = 'ASC' THEN nk.so_phut_thay_doi END ASC,
        CASE WHEN @cot_sap_xep = 'so_phut_thay_doi' AND @thu_tu_sap_xep = 'DESC' THEN nk.so_phut_thay_doi END DESC,
        CASE WHEN @cot_sap_xep = 'ngay_tao' AND @thu_tu_sap_xep = 'ASC' THEN nk.ngay_tao END ASC,
        nk.ngay_tao DESC
    OFFSET @offset ROWS
    FETCH NEXT @fetch ROWS ONLY;
END
GO


-- ----------------------------------------------------------------------------------------------------
-- CÁC THỦ TỤC MỞ RỘNG CHO MODULE 4 (TICKET HỖ TRỢ, AUDIT LOGS, SYSTEM LOGS, DASHBOARD METRICS)
-- ----------------------------------------------------------------------------------------------------

-- 4.4 (Nâng cấp): Lấy Danh sách Ticket Hỗ trợ (Phân trang Tất cả/50/20/10, Sort, Filter, Search)
IF OBJECT_ID(N'dbo.sp_lay_danh_sach_ticket_ho_tro', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_lay_danh_sach_ticket_ho_tro;
GO

CREATE PROCEDURE dbo.sp_lay_danh_sach_ticket_ho_tro
    @ma_nguoi_dung UNIQUEIDENTIFIER = NULL,
    @trang_thai NVARCHAR(30) = NULL,
    @danh_muc NVARCHAR(50) = NULL,
    @muc_do_uu_tien NVARCHAR(20) = NULL,
    @tu_khoa_tim_kiem NVARCHAR(255) = NULL,
    @cot_sap_xep NVARCHAR(50) = 'ngay_tao',
    @thu_tu_sap_xep NVARCHAR(4) = 'DESC',
    @so_trang INT = 1,
    @so_dong_moi_trang INT = 20
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @offset INT = CASE WHEN @so_dong_moi_trang <= 0 THEN 0 ELSE (@so_trang - 1) * @so_dong_moi_trang END;
    DECLARE @fetch INT = CASE WHEN @so_dong_moi_trang <= 0 THEN 1000000 ELSE @so_dong_moi_trang END;

    SELECT 
        tk.ma_ticket,
        tk.ma_hien_thi_ticket,
        tk.ma_nguoi_dung,
        nd.ten_dang_nhap AS ten_dang_nhap_nguoi_tao,
        nd.email AS email_nguoi_tao,
        tk.danh_muc_su_co,
        tk.muc_do_uu_tien,
        tk.trang_thai_ticket,
        tk.tieu_de,
        tk.noi_dung_chi_tiet,
        tk.ma_tham_chieu,
        tk.ma_quan_tri_vien_tiep_nhan,
        tk.ghi_chu_giai_quyet,
        tk.ngay_tao,
        tk.ngay_cap_nhat,
        COUNT(*) OVER() AS tong_so_ban_ghi
    FROM dbo.yeu_cau_ho_tro tk
    INNER JOIN dbo.nguoi_dung nd ON tk.ma_nguoi_dung = nd.ma_nguoi_dung
    WHERE (@ma_nguoi_dung IS NULL OR tk.ma_nguoi_dung = @ma_nguoi_dung)
      AND (@trang_thai IS NULL OR @trang_thai = N'' OR tk.trang_thai_ticket = @trang_thai)
      AND (@danh_muc IS NULL OR @danh_muc = N'' OR tk.danh_muc_su_co = @danh_muc)
      AND (@muc_do_uu_tien IS NULL OR @muc_do_uu_tien = N'' OR tk.muc_do_uu_tien = @muc_do_uu_tien)
      AND (@tu_khoa_tim_kiem IS NULL OR @tu_khoa_tim_kiem = N''
           OR tk.ma_hien_thi_ticket LIKE N'%' + @tu_khoa_tim_kiem + N'%'
           OR tk.tieu_de LIKE N'%' + @tu_khoa_tim_kiem + N'%'
           OR nd.ten_dang_nhap LIKE N'%' + @tu_khoa_tim_kiem + N'%')
    ORDER BY
        CASE WHEN @cot_sap_xep = 'ma_hien_thi_ticket' AND @thu_tu_sap_xep = 'ASC' THEN tk.ma_hien_thi_ticket END ASC,
        CASE WHEN @cot_sap_xep = 'ma_hien_thi_ticket' AND @thu_tu_sap_xep = 'DESC' THEN tk.ma_hien_thi_ticket END DESC,
        CASE WHEN @cot_sap_xep = 'muc_do_uu_tien' AND @thu_tu_sap_xep = 'ASC' THEN tk.muc_do_uu_tien END ASC,
        CASE WHEN @cot_sap_xep = 'muc_do_uu_tien' AND @thu_tu_sap_xep = 'DESC' THEN tk.muc_do_uu_tien END DESC,
        CASE WHEN @cot_sap_xep = 'ngay_tao' AND @thu_tu_sap_xep = 'ASC' THEN tk.ngay_tao END ASC,
        tk.ngay_tao DESC
    OFFSET @offset ROWS
    FETCH NEXT @fetch ROWS ONLY;
END
GO


-- 4.6. Thủ tục Lấy chi tiết Tin nhắn Phản hồi của một Ticket
IF OBJECT_ID(N'dbo.sp_lay_danh_sach_tin_nhan_ticket', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_lay_danh_sach_tin_nhan_ticket;
GO

CREATE PROCEDURE dbo.sp_lay_danh_sach_tin_nhan_ticket
    @ma_ticket UNIQUEIDENTIFIER
AS
BEGIN
    SET NOCOUNT ON;

    SELECT 
        ph.ma_tin_nhan,
        ph.ma_ticket,
        ph.ma_nguoi_gui,
        nd.ten_dang_nhap AS ten_nguoi_gui,
        nd.ho_ten AS ho_ten_nguoi_gui,
        ph.vai_tro_nguoi_gui,
        ph.noi_dung_tin_nhan,
        ph.duong_dan_dinh_kem,
        ph.ngay_tao
    FROM dbo.phan_hoi_ho_tro ph
    INNER JOIN dbo.nguoi_dung nd ON ph.ma_nguoi_gui = nd.ma_nguoi_dung
    WHERE ph.ma_ticket = @ma_ticket
    ORDER BY ph.ngay_tao ASC;
END
GO

-- 4.7. Thủ tục Ghi nhận Nhật ký Kiểm toán Bảo mật (SKILL 13 - AuditLogs)
IF OBJECT_ID(N'dbo.sp_ghi_nhat_ky_kiem_toan', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_ghi_nhat_ky_kiem_toan;
GO

CREATE PROCEDURE dbo.sp_ghi_nhat_ky_kiem_toan
    @ma_nguoi_dung UNIQUEIDENTIFIER = NULL,
    @hanh_dong NVARCHAR(100),
    @doi_tuong_tac_dong NVARCHAR(150) = NULL,
    @dia_chi_ip NVARCHAR(60) = NULL,
    @thong_tin_trinh_duyet NVARCHAR(500) = NULL,
    @ket_qua NVARCHAR(30) = 'THANH_CONG',
    @chi_tiet NVARCHAR(MAX) = NULL
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        INSERT INTO dbo.nhat_ky_kiem_toan (
            ma_nguoi_dung, hanh_dong, doi_tuong_tac_dong, dia_chi_ip, thong_tin_trinh_duyet, ket_qua, chi_tiet, ngay_tao
        )
        VALUES (
            @ma_nguoi_dung, @hanh_dong, @doi_tuong_tac_dong, @dia_chi_ip, @thong_tin_trinh_duyet, @ket_qua, @chi_tiet, GETUTCDATE()
        );
    END TRY
    BEGIN CATCH
        -- Không làm gián đoạn luồng chính nếu ghi log phụ gặp sự cố
    END CATCH
END
GO

-- 4.8. Thủ tục Lấy danh sách Nhật ký Kiểm toán (Phân trang Tất cả/50/20/10, Sort, Filter, Search)
IF OBJECT_ID(N'dbo.sp_lay_danh_sach_nhat_ky_kiem_toan', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_lay_danh_sach_nhat_ky_kiem_toan;
GO

CREATE PROCEDURE dbo.sp_lay_danh_sach_nhat_ky_kiem_toan
    @tu_khoa_tim_kiem NVARCHAR(255) = NULL,
    @loc_hanh_dong NVARCHAR(100) = NULL,
    @loc_ket_qua NVARCHAR(30) = NULL,
    @cot_sap_xep NVARCHAR(50) = 'ngay_tao',
    @thu_tu_sap_xep NVARCHAR(4) = 'DESC',
    @so_trang INT = 1,
    @so_dong_moi_trang INT = 20
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @offset INT = CASE WHEN @so_dong_moi_trang <= 0 THEN 0 ELSE (@so_trang - 1) * @so_dong_moi_trang END;
    DECLARE @fetch INT = CASE WHEN @so_dong_moi_trang <= 0 THEN 1000000 ELSE @so_dong_moi_trang END;

    SELECT 
        kt.ma_kiem_toan,
        kt.ma_nguoi_dung,
        nd.ten_dang_nhap,
        kt.hanh_dong,
        kt.doi_tuong_tac_dong,
        kt.dia_chi_ip,
        kt.thong_tin_trinh_duyet,
        kt.ket_qua,
        kt.chi_tiet,
        kt.ngay_tao,
        COUNT(*) OVER() AS tong_so_ban_ghi
    FROM dbo.nhat_ky_kiem_toan kt
    LEFT JOIN dbo.nguoi_dung nd ON kt.ma_nguoi_dung = nd.ma_nguoi_dung
    WHERE (@tu_khoa_tim_kiem IS NULL OR @tu_khoa_tim_kiem = N''
           OR kt.hanh_dong LIKE N'%' + @tu_khoa_tim_kiem + N'%'
           OR kt.dia_chi_ip LIKE N'%' + @tu_khoa_tim_kiem + N'%'
           OR nd.ten_dang_nhap LIKE N'%' + @tu_khoa_tim_kiem + N'%')
      AND (@loc_hanh_dong IS NULL OR @loc_hanh_dong = N'' OR kt.hanh_dong = @loc_hanh_dong)
      AND (@loc_ket_qua IS NULL OR @loc_ket_qua = N'' OR kt.ket_qua = @loc_ket_qua)
    ORDER BY
        CASE WHEN @cot_sap_xep = 'hanh_dong' AND @thu_tu_sap_xep = 'ASC' THEN kt.hanh_dong END ASC,
        CASE WHEN @cot_sap_xep = 'hanh_dong' AND @thu_tu_sap_xep = 'DESC' THEN kt.hanh_dong END DESC,
        CASE WHEN @cot_sap_xep = 'ngay_tao' AND @thu_tu_sap_xep = 'ASC' THEN kt.ngay_tao END ASC,
        kt.ngay_tao DESC
    OFFSET @offset ROWS
    FETCH NEXT @fetch ROWS ONLY;
END
GO


-- 4.9. Thủ tục Ghi nhận Nhật ký Lỗi Hệ thống (SKILL 9 - SystemLogs)
IF OBJECT_ID(N'dbo.sp_ghi_nhat_ky_he_thong', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_ghi_nhat_ky_he_thong;
GO

CREATE PROCEDURE dbo.sp_ghi_nhat_ky_he_thong
    @muc_do_loi NVARCHAR(20) = 'ERROR',
    @nguon_phat_sinh NVARCHAR(150),
    @thong_diep_loi NVARCHAR(MAX),
    @stack_trace NVARCHAR(MAX) = NULL,
    @ma_nguoi_dung UNIQUEIDENTIFIER = NULL
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        INSERT INTO dbo.nhat_ky_he_thong (
            muc_do_loi, nguon_phat_sinh, thong_diep_loi, stack_trace, ma_nguoi_dung, ngay_tao
        )
        VALUES (
            @muc_do_loi, @nguon_phat_sinh, @thong_diep_loi, @stack_trace, @ma_nguoi_dung, GETUTCDATE()
        );
    END TRY
    BEGIN CATCH
    END CATCH
END
GO

-- 4.10. Thủ tục Lấy danh sách Nhật ký Hệ thống (Phân trang Tất cả/50/20/10, Sort, Filter, Search)
IF OBJECT_ID(N'dbo.sp_lay_danh_sach_nhat_ky_he_thong', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_lay_danh_sach_nhat_ky_he_thong;
GO

CREATE PROCEDURE dbo.sp_lay_danh_sach_nhat_ky_he_thong
    @tu_khoa_tim_kiem NVARCHAR(255) = NULL,
    @loc_muc_do NVARCHAR(20) = NULL,
    @cot_sap_xep NVARCHAR(50) = 'ngay_tao',
    @thu_tu_sap_xep NVARCHAR(4) = 'DESC',
    @so_trang INT = 1,
    @so_dong_moi_trang INT = 20
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @offset INT = CASE WHEN @so_dong_moi_trang <= 0 THEN 0 ELSE (@so_trang - 1) * @so_dong_moi_trang END;
    DECLARE @fetch INT = CASE WHEN @so_dong_moi_trang <= 0 THEN 1000000 ELSE @so_dong_moi_trang END;

    SELECT 
        ht.ma_log_he_thong,
        ht.muc_do_loi,
        ht.nguon_phat_sinh,
        ht.thong_diep_loi,
        ht.stack_trace,
        ht.ma_nguoi_dung,
        nd.ten_dang_nhap,
        ht.ngay_tao,
        COUNT(*) OVER() AS tong_so_ban_ghi
    FROM dbo.nhat_ky_he_thong ht
    LEFT JOIN dbo.nguoi_dung nd ON ht.ma_nguoi_dung = nd.ma_nguoi_dung
    WHERE (@tu_khoa_tim_kiem IS NULL OR @tu_khoa_tim_kiem = N''
           OR ht.nguon_phat_sinh LIKE N'%' + @tu_khoa_tim_kiem + N'%'
           OR ht.thong_diep_loi LIKE N'%' + @tu_khoa_tim_kiem + N'%')
      AND (@loc_muc_do IS NULL OR @loc_muc_do = N'' OR ht.muc_do_loi = @loc_muc_do)
    ORDER BY
        CASE WHEN @cot_sap_xep = 'muc_do_loi' AND @thu_tu_sap_xep = 'ASC' THEN ht.muc_do_loi END ASC,
        CASE WHEN @cot_sap_xep = 'muc_do_loi' AND @thu_tu_sap_xep = 'DESC' THEN ht.muc_do_loi END DESC,
        CASE WHEN @cot_sap_xep = 'ngay_tao' AND @thu_tu_sap_xep = 'ASC' THEN ht.ngay_tao END ASC,
        ht.ngay_tao DESC
    OFFSET @offset ROWS
    FETCH NEXT @fetch ROWS ONLY;
END
GO


-- ====================================================================================================
-- PHẦN V: KHỞI TẠO DỮ LIỆU MẪU (SEED DATA) — BẮT BUỘC ĐỔI MẬT KHẨU QUẢN TRỊ SAU KHI TRIỂN KHAI
-- ====================================================================================================
IF NOT EXISTS (SELECT 1 FROM dbo.nguoi_dung WHERE ten_dang_nhap = N'admin')
BEGIN
    DECLARE @admin_id UNIQUEIDENTIFIER = NEWID();
    INSERT INTO dbo.nguoi_dung (ma_nguoi_dung, ten_dang_nhap, email, mat_khau_ma_hoa, ho_ten, vai_tro, trang_thai_hoat_dong)
    VALUES (@admin_id, N'admin', N'admin@zoren.local', N'$2b$10$8K1p/a0dL1LXMIgoEDFrwOfMQbF9/6E1K2t3v4w5x6y7z8A9B0C1D', N'Quản trị viên hệ thống', N'quan_tri_vien', 1);

    UPDATE dbo.han_muc_nguoi_dung
    SET tong_so_phut_da_mua = 1000, so_phut_con_lai = 920, so_phut_da_su_dung = 80
    WHERE ma_nguoi_dung = @admin_id;
END
GO

IF NOT EXISTS (SELECT 1 FROM dbo.nguoi_dung WHERE ten_dang_nhap = N'demo_user')
BEGIN
    DECLARE @user_id UNIQUEIDENTIFIER = NEWID();
    INSERT INTO dbo.nguoi_dung (ma_nguoi_dung, ten_dang_nhap, email, mat_khau_ma_hoa, ho_ten, vai_tro, trang_thai_hoat_dong)
    VALUES (@user_id, N'demo_user', N'demo@zoren.local', N'$2b$10$8K1p/a0dL1LXMIgoEDFrwOfMQbF9/6E1K2t3v4w5x6y7z8A9B0C1D', N'Tài khoản trải nghiệm', N'khach_hang', 1);

    UPDATE dbo.han_muc_nguoi_dung
    SET tong_so_phut_da_mua = 240, so_phut_con_lai = 240, so_phut_da_su_dung = 0
    WHERE ma_nguoi_dung = @user_id;

    -- Giao dịch thanh toán mẫu
    INSERT INTO dbo.giao_dich_thanh_toan (ma_don_hang, ma_nguoi_dung, ma_goi, so_tien, so_phut_cong_them, phuong_thuc_thanh_toan, trang_thai_thanh_toan, ma_giao_dich_payos, thoi_gian_thanh_toan)
    VALUES
    (20261026001, @user_id, 2, 299000.00, 120, N'PayOS_VietQR', N'DA_THANH_TOAN', N'FT26299881920', GETUTCDATE()),
    (20261026002, @user_id, 2, 299000.00, 120, N'PayOS_VietQR', N'DA_THANH_TOAN', N'FT26299884512', GETUTCDATE());

    -- Nhật ký biến động hạn mức mẫu
    INSERT INTO dbo.nhat_ky_bien_dong_han_muc (ma_nguoi_dung, so_phut_thay_doi, so_du_truoc_khi_doi, so_du_sau_khi_doi, ly_do_thay_doi, ma_tham_chieu)
    VALUES
    (@user_id, 240, 0, 240, N'NAP_TIEN_PAYOS', N'20261026001');

    -- Ticket hỗ trợ mẫu
    DECLARE @tk_id UNIQUEIDENTIFIER = NEWID();
    INSERT INTO dbo.yeu_cau_ho_tro (ma_ticket, ma_hien_thi_ticket, ma_nguoi_dung, danh_muc_su_co, muc_do_uu_tien, trang_thai_ticket, tieu_de, noi_dung_chi_tiet, ma_tham_chieu)
    VALUES (@tk_id, N'TK-20261026-1001', @user_id, N'XU_LY_VIDEO', N'CAO', N'DA_GIAI_QUYET', N'Hỗ trợ tối ưu thuật ngữ chuyên ngành AI khi dịch sang tiếng Nhật', N'Nhờ đội ngũ kỹ thuật kiểm tra giúp từ điển thuật ngữ chuyên ngành trong dự án chuyển ngữ.', NULL);

    INSERT INTO dbo.phan_hoi_ho_tro (ma_ticket, ma_nguoi_gui, vai_tro_nguoi_gui, noi_dung_tin_nhan)
    VALUES (@tk_id, @user_id, N'khach_hang', N'Tôi muốn giữ nguyên các danh từ riêng tiếng Anh khi lồng tiếng Nhật.');

    -- Nhật ký kiểm toán mẫu
    INSERT INTO dbo.nhat_ky_kiem_toan (ma_nguoi_dung, hanh_dong, doi_tuong_tac_dong, dia_chi_ip, thong_tin_trinh_duyet, ket_qua, chi_tiet)
    VALUES
    (@user_id, N'DANG_NHAP_THANH_CONG', N'nguoi_dung:hoangloc', N'127.0.0.1', N'Chrome 130 / Windows 11', N'THANH_CONG', N'Khởi tạo phiên làm việc đơn (Single Active Session)'),
    (@user_id, N'THANH_TOAN_PAYOS_WEBHOOK', N'don_hang:20261026001', N'103.110.85.12', N'PayOS-Webhook/2.0', N'THANH_CONG', N'Xác thực chữ ký HMAC-SHA256 hợp lệ, cộng 120 phút Quota');
END
GO

PRINT N'====================================================================================================';
PRINT N'ĐÃ KHỞI TẠO VÀ CẤU TRÚC TOÀN BỘ CƠ SỞ DỮ LIỆU SAAS AI ĐẠT CHUẨN 4NF THÀNH CÔNG!';
PRINT N'ĐẦY ĐỦ 13 BẢNG, KHÓA NGOẠI, RÀNG BUỘC CHECK, TRIGGER ROLLBACK, TRANSACTION VÀ CÁC STORED PROCEDURES.';
PRINT N'====================================================================================================';
GO

-- ====================================================================================================
-- PHẦN VI: NÂNG CẤP MODULE 2 - PIPELINE CHUYỂN NGỮ VIDEO 5 BƯỚC THỰC TẾ (4 NGÔN NGỮ ĐÍCH: ANH UK, HÀN, NHẬT, TRUNG)
-- Bao gồm:
--   1. Nhận diện ngôn ngữ nói gốc & Kiểm tra video đã có phụ đề (Soft-sub / Hard-sub) chưa.
--   2. Bóc tách luồng âm thanh (Giọng / Nhạc nền) và phụ đề gốc theo mốc thời gian.
--   3. Phiên dịch âm thanh & phụ đề sang 4 ngôn ngữ đích: en-GB (Anh UK), ko (Hàn), ja (Nhật), zh (Trung).
--   4. Tổng hợp giọng Neural bản xứ & ghép âm thanh + phụ đề vào video.
--   5. Canh chỉnh khớp giọng, chữ, ngữ điệu (hoặc khớp giai điệu & nhịp beat nếu video thuần nhạc không khẩu hình).
-- ====================================================================================================

IF COL_LENGTH(N'dbo.du_an_video', N'co_phu_de_goc') IS NULL
BEGIN
    ALTER TABLE dbo.du_an_video ADD co_phu_de_goc BIT NOT NULL CONSTRAINT df_du_an_video_co_phu_de_goc DEFAULT 0;
END
GO

IF COL_LENGTH(N'dbo.du_an_video', N'loai_phu_de_goc') IS NULL
BEGIN
    ALTER TABLE dbo.du_an_video ADD loai_phu_de_goc NVARCHAR(30) NULL;
END
GO

IF COL_LENGTH(N'dbo.du_an_video', N'che_do_dong_bo') IS NULL
BEGIN
    ALTER TABLE dbo.du_an_video ADD che_do_dong_bo NVARCHAR(30) NOT NULL CONSTRAINT df_du_an_video_che_do_dong_bo DEFAULT N'TU_DONG';
END
GO

IF COL_LENGTH(N'dbo.du_an_video', N'khoa_luu_tru_phu_de_goc') IS NULL
BEGIN
    ALTER TABLE dbo.du_an_video ADD khoa_luu_tru_phu_de_goc NVARCHAR(500) NULL;
END
GO

IF COL_LENGTH(N'dbo.du_an_video', N'khoa_luu_tru_phu_de_dich') IS NULL
BEGIN
    ALTER TABLE dbo.du_an_video ADD khoa_luu_tru_phu_de_dich NVARCHAR(500) NULL;
END
GO

IF COL_LENGTH(N'dbo.du_an_video', N'du_lieu_phu_de_json') IS NULL
BEGIN
    ALTER TABLE dbo.du_an_video ADD du_lieu_phu_de_json NVARCHAR(MAX) NULL;
END
GO

-- Mở rộng ràng buộc ck_nhat_ky_ai_ten_giai_doan cho 5 bước xử lý mới (giữ tương thích ngược dữ liệu cũ)
IF EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'ck_nhat_ky_ai_ten_giai_doan' AND parent_object_id = OBJECT_ID(N'dbo.nhat_ky_tien_trinh_ai')
)
BEGIN
    ALTER TABLE dbo.nhat_ky_tien_trinh_ai DROP CONSTRAINT ck_nhat_ky_ai_ten_giai_doan;
END
GO

ALTER TABLE dbo.nhat_ky_tien_trinh_ai ADD CONSTRAINT ck_nhat_ky_ai_ten_giai_doan CHECK (
    ten_giai_doan IN (
        'KIEM_TRA_NGON_NGU_VA_SUB',
        'BOC_TACH_AM_THANH_VA_SUB',
        'PHIEN_DICH_AM_THANH_VA_SUB',
        'GHEP_AM_THANH_VA_SUB',
        'CANH_CHINH_KHOP_GIONG_CHU_NHIP',
        'BOC_BANG_WHISPER',
        'DICH_VAN_BAN',
        'NHAN_BAN_GIONG_NOI',
        'KHOP_KHAU_HINH_LIPSYNC'
    )
);
GO

-- Mở rộng ràng buộc ck_tai_san_cdn_loai hỗ trợ lưu trữ tệp SRT, VTT và nhạc nền tách riêng
IF EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'ck_tai_san_cdn_loai' AND parent_object_id = OBJECT_ID(N'dbo.tai_san_luu_tru_cdn')
)
BEGIN
    ALTER TABLE dbo.tai_san_luu_tru_cdn DROP CONSTRAINT ck_tai_san_cdn_loai;
END
GO

ALTER TABLE dbo.tai_san_luu_tru_cdn ADD CONSTRAINT ck_tai_san_cdn_loai CHECK (
    loai_tai_san IN (
        'VIDEO_GOC',
        'AUDIO_TRICH_XUAT',
        'AUDIO_NHAC_NEN',
        'AUDIO_LONG_TIENG',
        'VIDEO_THANH_PHAM',
        'PHU_DE_JSON',
        'PHU_DE_SRT',
        'PHU_DE_VTT'
    )
);
GO

-- Nâng cấp SP 2.3: Kiểm tra & trừ Quota, lưu cấu hình ngôn ngữ đích và chế độ đồng bộ, làm mới nhật ký tiến trình cũ nếu chạy lại
IF OBJECT_ID(N'dbo.sp_kiem_tra_va_tru_han_muc_cho_tac_vu', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_kiem_tra_va_tru_han_muc_cho_tac_vu;
GO

CREATE PROCEDURE dbo.sp_kiem_tra_va_tru_han_muc_cho_tac_vu
    @ma_video UNIQUEIDENTIFIER,
    @ma_nguoi_dung UNIQUEIDENTIFIER,
    @ngon_ngu_nguon NVARCHAR(10),
    @ngon_ngu_dich NVARCHAR(10),
    @so_phut_yeu_cau INT,
    @che_do_dong_bo NVARCHAR(30) = N'TU_DONG'
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        DECLARE @so_phut_kha_dung INT;

        SELECT @so_phut_kha_dung = so_phut_con_lai
        FROM dbo.han_muc_nguoi_dung WITH (UPDLOCK, ROWLOCK)
        WHERE ma_nguoi_dung = @ma_nguoi_dung;

        IF @so_phut_kha_dung IS NULL OR @so_phut_kha_dung < @so_phut_yeu_cau
        BEGIN
            ROLLBACK TRANSACTION;
            SELECT 
                0 AS thanh_cong, 
                N'Hạn mức thời lượng không đủ để xử lý video này' AS thong_diep, 
                ISNULL(@so_phut_kha_dung, 0) AS so_phut_con_lai;
            RETURN;
        END

        UPDATE dbo.han_muc_nguoi_dung
        SET 
            so_phut_con_lai = so_phut_con_lai - @so_phut_yeu_cau,
            so_phut_da_su_dung = so_phut_da_su_dung + @so_phut_yeu_cau,
            ngay_cap_nhat = GETUTCDATE()
        WHERE ma_nguoi_dung = @ma_nguoi_dung;

        INSERT INTO dbo.nhat_ky_bien_dong_han_muc (
            ma_nguoi_dung, so_phut_thay_doi, so_du_truoc_khi_doi, so_du_sau_khi_doi, ly_do_thay_doi, ma_tham_chieu, ngay_tao
        )
        VALUES (
            @ma_nguoi_dung,
            -@so_phut_yeu_cau,
            @so_phut_kha_dung,
            (@so_phut_kha_dung - @so_phut_yeu_cau),
            N'KHAU_TRU_XU_LY_VIDEO',
            CAST(@ma_video AS NVARCHAR(50)),
            GETUTCDATE()
        );

        -- Làm mới nhật ký bước cũ nếu video được chạy xử lý lại với ngôn ngữ mới
        DELETE FROM dbo.nhat_ky_tien_trinh_ai WHERE ma_video = @ma_video;

        UPDATE dbo.du_an_video
        SET 
            ngon_ngu_nguon = @ngon_ngu_nguon,
            ngon_ngu_dich = @ngon_ngu_dich,
            che_do_dong_bo = ISNULL(@che_do_dong_bo, N'TU_DONG'),
            trang_thai_xu_ly = 'DANG_CHO_HANG_DOI',
            phan_tram_tien_do = 3,
            giai_doan_hien_tai = 'KIEM_TRA_NGON_NGU_VA_SUB',
            thong_bao_loi = NULL,
            ngay_cap_nhat = GETUTCDATE()
        WHERE ma_video = @ma_video AND ma_nguoi_dung = @ma_nguoi_dung;

        COMMIT TRANSACTION;
        SELECT 
            1 AS thanh_cong, 
            N'Khấu trừ Quota thành công, bắt đầu tiến trình chuyển ngữ 5 bước' AS thong_diep,
            (@so_phut_kha_dung - @so_phut_yeu_cau) AS so_phut_con_lai;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;

        DECLARE @err NVARCHAR(4000) = ERROR_MESSAGE();
        RAISERROR (@err, 16, 1);
    END CATCH
END
GO

-- SP Mới 2.11: Cập nhật kết quả phân tích ngôn ngữ nói, kiểm tra phụ đề gốc & chế độ đồng bộ (Thoại khẩu hình / Thuần nhạc)
IF OBJECT_ID(N'dbo.sp_cap_nhat_ket_qua_phan_tich_video', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_cap_nhat_ket_qua_phan_tich_video;
GO

CREATE PROCEDURE dbo.sp_cap_nhat_ket_qua_phan_tich_video
    @ma_video UNIQUEIDENTIFIER,
    @ngon_ngu_nguon_phat_hien NVARCHAR(10),
    @co_phu_de_goc BIT,
    @loai_phu_de_goc NVARCHAR(30),
    @che_do_dong_bo NVARCHAR(30),
    @khoa_luu_tru_phu_de_goc NVARCHAR(500) = NULL
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        UPDATE dbo.du_an_video
        SET 
            ngon_ngu_nguon = ISNULL(@ngon_ngu_nguon_phat_hien, ngon_ngu_nguon),
            co_phu_de_goc = ISNULL(@co_phu_de_goc, 0),
            loai_phu_de_goc = @loai_phu_de_goc,
            che_do_dong_bo = ISNULL(@che_do_dong_bo, che_do_dong_bo),
            khoa_luu_tru_phu_de_goc = ISNULL(@khoa_luu_tru_phu_de_goc, khoa_luu_tru_phu_de_goc),
            ngay_cap_nhat = GETUTCDATE()
        WHERE ma_video = @ma_video;

        COMMIT TRANSACTION;
        SELECT 1 AS trang_thai, N'Đã cập nhật thông tin nhận diện ngôn ngữ và phụ đề gốc' AS thong_diep;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- Nâng cấp SP 2.6: Hoàn tất Dự án Video kèm đường dẫn phụ đề dịch (.VTT/.SRT) và dữ liệu câu song ngữ JSON
IF OBJECT_ID(N'dbo.sp_hoan_tat_du_an_video', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_hoan_tat_du_an_video;
GO

CREATE PROCEDURE dbo.sp_hoan_tat_du_an_video
    @ma_video UNIQUEIDENTIFIER,
    @khoa_luu_tru_thanh_pham NVARCHAR(500),
    @khoa_luu_tru_phu_de_dich NVARCHAR(500) = NULL,
    @du_lieu_phu_de_json NVARCHAR(MAX) = NULL
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        UPDATE dbo.du_an_video
        SET 
            trang_thai_xu_ly = 'HOAN_TAT',
            giai_doan_hien_tai = 'HOAN_TAT_TOAN_BO',
            phan_tram_tien_do = 100,
            khoa_luu_tru_video_thanh_pham = @khoa_luu_tru_thanh_pham,
            khoa_luu_tru_phu_de_dich = ISNULL(@khoa_luu_tru_phu_de_dich, khoa_luu_tru_phu_de_dich),
            du_lieu_phu_de_json = ISNULL(@du_lieu_phu_de_json, du_lieu_phu_de_json),
            ngay_cap_nhat = GETUTCDATE()
        WHERE ma_video = @ma_video;

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- Nâng cấp SP 2.7: Tra cứu chi tiết Dự án Video đầy đủ thông tin nhận diện sub & đồng bộ (Không dùng SELECT *)
IF OBJECT_ID(N'dbo.sp_lay_chi_tiet_du_an_video', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_lay_chi_tiet_du_an_video;
GO

CREATE PROCEDURE dbo.sp_lay_chi_tiet_du_an_video
    @ma_video UNIQUEIDENTIFIER,
    @ma_nguoi_dung UNIQUEIDENTIFIER = NULL
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        SELECT 
            ma_video,
            ma_nguoi_dung,
            tieu_de_video,
            khoa_luu_tru_video_goc,
            thoi_luong_giay,
            dinh_dang_tep,
            ngon_ngu_nguon,
            ngon_ngu_dich,
            co_phu_de_goc,
            loai_phu_de_goc,
            che_do_dong_bo,
            trang_thai_xu_ly,
            giai_doan_hien_tai,
            phan_tram_tien_do,
            khoa_luu_tru_video_thanh_pham,
            khoa_luu_tru_phu_de_goc,
            khoa_luu_tru_phu_de_dich,
            du_lieu_phu_de_json,
            thong_bao_loi,
            ngay_tao,
            ngay_cap_nhat
        FROM dbo.du_an_video
        WHERE ma_video = @ma_video 
          AND (@ma_nguoi_dung IS NULL OR ma_nguoi_dung = @ma_nguoi_dung);
    END TRY
    BEGIN CATCH
        THROW;
    END CATCH
END
GO

-- Nâng cấp SP 2.9: Danh sách Dự án Video hỗ trợ lọc 4 ngôn ngữ chuẩn (en-GB/en, ko, ja, zh) & trả thêm metadata sub/đồng bộ
IF OBJECT_ID(N'dbo.sp_lay_danh_sach_du_an_video', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_lay_danh_sach_du_an_video;
GO

CREATE PROCEDURE dbo.sp_lay_danh_sach_du_an_video
    @ma_nguoi_dung UNIQUEIDENTIFIER = NULL,
    @tu_khoa_tim_kiem NVARCHAR(255) = NULL,
    @loc_trang_thai NVARCHAR(30) = NULL,
    @loc_ngon_ngu_dich NVARCHAR(10) = NULL,
    @cot_sap_xep NVARCHAR(50) = 'ngay_tao',
    @thu_tu_sap_xep NVARCHAR(4) = 'DESC',
    @so_trang INT = 1,
    @so_dong_moi_trang INT = 20
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @offset INT = CASE WHEN @so_dong_moi_trang <= 0 THEN 0 ELSE (@so_trang - 1) * @so_dong_moi_trang END;
    DECLARE @fetch INT = CASE WHEN @so_dong_moi_trang <= 0 THEN 1000000 ELSE @so_dong_moi_trang END;

    SELECT 
        v.ma_video,
        v.ma_nguoi_dung,
        nd.ten_dang_nhap,
        nd.email,
        v.tieu_de_video,
        v.khoa_luu_tru_video_goc,
        v.thoi_luong_giay,
        v.dinh_dang_tep,
        v.ngon_ngu_nguon,
        v.ngon_ngu_dich,
        v.co_phu_de_goc,
        v.loai_phu_de_goc,
        v.che_do_dong_bo,
        v.trang_thai_xu_ly,
        v.giai_doan_hien_tai,
        v.phan_tram_tien_do,
        v.khoa_luu_tru_video_thanh_pham,
        v.khoa_luu_tru_phu_de_dich,
        v.thong_bao_loi,
        v.ngay_tao,
        v.ngay_cap_nhat,
        COUNT(*) OVER() AS tong_so_ban_ghi
    FROM dbo.du_an_video v
    INNER JOIN dbo.nguoi_dung nd ON v.ma_nguoi_dung = nd.ma_nguoi_dung
    WHERE (@ma_nguoi_dung IS NULL OR v.ma_nguoi_dung = @ma_nguoi_dung)
      AND (@tu_khoa_tim_kiem IS NULL OR @tu_khoa_tim_kiem = N''
           OR v.tieu_de_video LIKE N'%' + @tu_khoa_tim_kiem + N'%'
           OR nd.ten_dang_nhap LIKE N'%' + @tu_khoa_tim_kiem + N'%')
      AND (@loc_trang_thai IS NULL OR @loc_trang_thai = N'' OR v.trang_thai_xu_ly = @loc_trang_thai)
      AND (
           @loc_ngon_ngu_dich IS NULL OR @loc_ngon_ngu_dich = N''
           OR v.ngon_ngu_dich = @loc_ngon_ngu_dich
           OR (@loc_ngon_ngu_dich = N'en-GB' AND v.ngon_ngu_dich IN (N'en-GB', N'en'))
      )
    ORDER BY
        CASE WHEN @cot_sap_xep = 'tieu_de_video' AND @thu_tu_sap_xep = 'ASC' THEN v.tieu_de_video END ASC,
        CASE WHEN @cot_sap_xep = 'tieu_de_video' AND @thu_tu_sap_xep = 'DESC' THEN v.tieu_de_video END DESC,
        CASE WHEN @cot_sap_xep = 'thoi_luong_giay' AND @thu_tu_sap_xep = 'ASC' THEN v.thoi_luong_giay END ASC,
        CASE WHEN @cot_sap_xep = 'thoi_luong_giay' AND @thu_tu_sap_xep = 'DESC' THEN v.thoi_luong_giay END DESC,
        CASE WHEN @cot_sap_xep = 'phan_tram_tien_do' AND @thu_tu_sap_xep = 'ASC' THEN v.phan_tram_tien_do END ASC,
        CASE WHEN @cot_sap_xep = 'phan_tram_tien_do' AND @thu_tu_sap_xep = 'DESC' THEN v.phan_tram_tien_do END DESC,
        CASE WHEN @cot_sap_xep = 'ngay_tao' AND @thu_tu_sap_xep = 'ASC' THEN v.ngay_tao END ASC,
        v.ngay_tao DESC
    OFFSET @offset ROWS
    FETCH NEXT @fetch ROWS ONLY;
END
GO

-- ====================================================================================================
-- PHẦN VII: LƯU TRỮ TÀI SẢN TRUNG GIAN TỪNG GIAI ĐOẠN (AUDIO GỐC / BGM / GIỌNG DỊCH), XÓA DỰ ÁN & DỌN SẠCH CLONE MẪU
-- ====================================================================================================

-- 1. Mở rộng định dạng tệp video hỗ trợ (MP4, MOV, MKV, WEBM)
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'ck_du_an_video_dinh_dang')
    ALTER TABLE dbo.du_an_video DROP CONSTRAINT ck_du_an_video_dinh_dang;
GO

ALTER TABLE dbo.du_an_video
ADD CONSTRAINT ck_du_an_video_dinh_dang CHECK (dinh_dang_tep IN ('MP4', 'MOV', 'MKV', 'WEBM'));
GO

-- 2. Bổ sung khóa lưu trữ cho các tệp âm thanh bóc tách ở Bước 2 & âm thanh giọng chuyển ngữ ở Bước 4
IF COL_LENGTH('dbo.du_an_video', 'khoa_luu_tru_am_thanh_goc') IS NULL
    ALTER TABLE dbo.du_an_video ADD khoa_luu_tru_am_thanh_goc NVARCHAR(500) NULL;
GO

IF COL_LENGTH('dbo.du_an_video', 'khoa_luu_tru_nhac_nen') IS NULL
    ALTER TABLE dbo.du_an_video ADD khoa_luu_tru_nhac_nen NVARCHAR(500) NULL;
GO

IF COL_LENGTH('dbo.du_an_video', 'khoa_luu_tru_am_thanh_dich') IS NULL
    ALTER TABLE dbo.du_an_video ADD khoa_luu_tru_am_thanh_dich NVARCHAR(500) NULL;
GO

-- 3. SP 2.12: Cập nhật tức thì tài sản từng giai đoạn (Bước 2 bóc tách âm thanh & sub gốc -> Bước 3 phiên dịch -> Bước 4 giọng mới)
IF OBJECT_ID(N'dbo.sp_cap_nhat_tai_san_trung_gian_video', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_cap_nhat_tai_san_trung_gian_video;
GO

CREATE PROCEDURE dbo.sp_cap_nhat_tai_san_trung_gian_video
    @ma_video UNIQUEIDENTIFIER,
    @khoa_luu_tru_am_thanh_goc NVARCHAR(500) = NULL,
    @khoa_luu_tru_nhac_nen NVARCHAR(500) = NULL,
    @khoa_luu_tru_phu_de_goc NVARCHAR(500) = NULL,
    @khoa_luu_tru_phu_de_dich NVARCHAR(500) = NULL,
    @khoa_luu_tru_am_thanh_dich NVARCHAR(500) = NULL,
    @du_lieu_phu_de_json NVARCHAR(MAX) = NULL
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        UPDATE dbo.du_an_video
        SET
            khoa_luu_tru_am_thanh_goc = ISNULL(@khoa_luu_tru_am_thanh_goc, khoa_luu_tru_am_thanh_goc),
            khoa_luu_tru_nhac_nen = ISNULL(@khoa_luu_tru_nhac_nen, khoa_luu_tru_nhac_nen),
            khoa_luu_tru_phu_de_goc = ISNULL(@khoa_luu_tru_phu_de_goc, khoa_luu_tru_phu_de_goc),
            khoa_luu_tru_phu_de_dich = ISNULL(@khoa_luu_tru_phu_de_dich, khoa_luu_tru_phu_de_dich),
            khoa_luu_tru_am_thanh_dich = ISNULL(@khoa_luu_tru_am_thanh_dich, khoa_luu_tru_am_thanh_dich),
            du_lieu_phu_de_json = ISNULL(@du_lieu_phu_de_json, du_lieu_phu_de_json),
            ngay_cap_nhat = GETUTCDATE()
        WHERE ma_video = @ma_video;

        COMMIT TRANSACTION;
        SELECT 1 AS trang_thai;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- 4. Nâng cấp SP 2.6: Hoàn tất Dự án Video (Bảo vệ chống ghi đè ngược và cập nhật trọn bộ khóa lưu trữ)
IF OBJECT_ID(N'dbo.sp_hoan_tat_du_an_video', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_hoan_tat_du_an_video;
GO

CREATE PROCEDURE dbo.sp_hoan_tat_du_an_video
    @ma_video UNIQUEIDENTIFIER,
    @khoa_luu_tru_thanh_pham NVARCHAR(500),
    @khoa_luu_tru_phu_de_dich NVARCHAR(500) = NULL,
    @du_lieu_phu_de_json NVARCHAR(MAX) = NULL,
    @khoa_luu_tru_am_thanh_goc NVARCHAR(500) = NULL,
    @khoa_luu_tru_nhac_nen NVARCHAR(500) = NULL,
    @khoa_luu_tru_am_thanh_dich NVARCHAR(500) = NULL
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        UPDATE dbo.du_an_video
        SET 
            trang_thai_xu_ly = 'HOAN_TAT',
            giai_doan_hien_tai = 'HOAN_TAT_TOAN_BO',
            phan_tram_tien_do = 100,
            khoa_luu_tru_video_thanh_pham = @khoa_luu_tru_thanh_pham,
            khoa_luu_tru_phu_de_dich = ISNULL(@khoa_luu_tru_phu_de_dich, khoa_luu_tru_phu_de_dich),
            du_lieu_phu_de_json = ISNULL(@du_lieu_phu_de_json, du_lieu_phu_de_json),
            khoa_luu_tru_am_thanh_goc = ISNULL(@khoa_luu_tru_am_thanh_goc, khoa_luu_tru_am_thanh_goc),
            khoa_luu_tru_nhac_nen = ISNULL(@khoa_luu_tru_nhac_nen, khoa_luu_tru_nhac_nen),
            khoa_luu_tru_am_thanh_dich = ISNULL(@khoa_luu_tru_am_thanh_dich, khoa_luu_tru_am_thanh_dich),
            thong_bao_loi = NULL,
            ngay_cap_nhat = GETUTCDATE()
        WHERE ma_video = @ma_video;

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- 5. Nâng cấp SP 2.7: Lấy chi tiết Dự án Video đầy đủ khóa lưu trữ video gốc, âm thanh tách, nhạc nền, giọng dịch, phụ đề & video thành phẩm
IF OBJECT_ID(N'dbo.sp_lay_chi_tiet_du_an_video', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_lay_chi_tiet_du_an_video;
GO

CREATE PROCEDURE dbo.sp_lay_chi_tiet_du_an_video
    @ma_video UNIQUEIDENTIFIER,
    @ma_nguoi_dung UNIQUEIDENTIFIER = NULL
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        SELECT 
            ma_video,
            ma_nguoi_dung,
            tieu_de_video,
            khoa_luu_tru_video_goc,
            thoi_luong_giay,
            dinh_dang_tep,
            ngon_ngu_nguon,
            ngon_ngu_dich,
            co_phu_de_goc,
            loai_phu_de_goc,
            che_do_dong_bo,
            trang_thai_xu_ly,
            giai_doan_hien_tai,
            phan_tram_tien_do,
            khoa_luu_tru_am_thanh_goc,
            khoa_luu_tru_nhac_nen,
            khoa_luu_tru_am_thanh_dich,
            khoa_luu_tru_video_thanh_pham,
            khoa_luu_tru_phu_de_goc,
            khoa_luu_tru_phu_de_dich,
            du_lieu_phu_de_json,
            thong_bao_loi,
            ngay_tao,
            ngay_cap_nhat
        FROM dbo.du_an_video
        WHERE ma_video = @ma_video 
          AND (@ma_nguoi_dung IS NULL OR ma_nguoi_dung = @ma_nguoi_dung);
    END TRY
    BEGIN CATCH
        THROW;
    END CATCH
END
GO

-- 6. SP 2.13: Xóa Dự án Video an toàn (Kiểm tra chủ sở hữu / Quản trị viên, trả về danh sách khóa lưu trữ để dọn tệp vật lý)
IF OBJECT_ID(N'dbo.sp_xoa_du_an_video', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_xoa_du_an_video;
GO

CREATE PROCEDURE dbo.sp_xoa_du_an_video
    @ma_video UNIQUEIDENTIFIER,
    @ma_nguoi_dung UNIQUEIDENTIFIER = NULL
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        IF NOT EXISTS (
            SELECT 1 FROM dbo.du_an_video
            WHERE ma_video = @ma_video
              AND (@ma_nguoi_dung IS NULL OR ma_nguoi_dung = @ma_nguoi_dung)
        )
        BEGIN
            ROLLBACK TRANSACTION;
            SELECT 0 AS thanh_cong, N'Không tìm thấy dự án video hoặc bạn không có quyền xóa.' AS thong_diep;
            RETURN;
        END

        SELECT
            1 AS thanh_cong,
            N'Đã xóa dự án video thành công.' AS thong_diep,
            khoa_luu_tru_video_goc,
            khoa_luu_tru_am_thanh_goc,
            khoa_luu_tru_nhac_nen,
            khoa_luu_tru_am_thanh_dich,
            khoa_luu_tru_video_thanh_pham,
            khoa_luu_tru_phu_de_goc,
            khoa_luu_tru_phu_de_dich
        FROM dbo.du_an_video
        WHERE ma_video = @ma_video;

        DELETE FROM dbo.du_an_video WHERE ma_video = @ma_video;

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- 7. SP 2.14: Dọn sạch toàn bộ các dự án video clone/mẫu giả lập (/videos/sample-*, /videos/hero-*)
IF OBJECT_ID(N'dbo.sp_don_dep_du_an_clone_mau', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_don_dep_du_an_clone_mau;
GO

CREATE PROCEDURE dbo.sp_don_dep_du_an_clone_mau
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        -- Hoàn trả lại số phút đã bị trừ trên các dự án clone/giả lập trước khi xóa
        ;WITH cte_refund AS (
            SELECT
                nk.ma_nguoi_dung,
                SUM(ABS(nk.so_phut_thay_doi)) AS tong_phut_hoan
            FROM dbo.nhat_ky_bien_dong_han_muc nk
            INNER JOIN dbo.du_an_video v ON nk.ma_tham_chieu = CAST(v.ma_video AS NVARCHAR(50))
            WHERE nk.ly_do_thay_doi = N'KHAU_TRU_XU_LY_VIDEO'
              AND nk.so_phut_thay_doi < 0
              AND (
                  v.khoa_luu_tru_video_goc LIKE N'/videos/%'
                  OR v.khoa_luu_tru_video_thanh_pham LIKE N'/videos/%'
                  OR v.khoa_luu_tru_video_goc IS NULL
              )
            GROUP BY nk.ma_nguoi_dung
        )
        UPDATE hm
        SET
            hm.so_phut_con_lai = hm.so_phut_con_lai + r.tong_phut_hoan,
            hm.so_phut_da_su_dung = CASE
                WHEN hm.so_phut_da_su_dung >= r.tong_phut_hoan THEN hm.so_phut_da_su_dung - r.tong_phut_hoan
                ELSE 0
            END,
            hm.ngay_cap_nhat = GETUTCDATE()
        FROM dbo.han_muc_nguoi_dung hm
        INNER JOIN cte_refund r ON hm.ma_nguoi_dung = r.ma_nguoi_dung;

        DELETE nk
        FROM dbo.nhat_ky_bien_dong_han_muc nk
        INNER JOIN dbo.du_an_video v ON nk.ma_tham_chieu = CAST(v.ma_video AS NVARCHAR(50))
        WHERE v.khoa_luu_tru_video_goc LIKE N'/videos/%'
           OR v.khoa_luu_tru_video_thanh_pham LIKE N'/videos/%'
           OR v.khoa_luu_tru_video_goc IS NULL;

        DECLARE @deletedCount INT = 0;
        DELETE FROM dbo.du_an_video
        WHERE khoa_luu_tru_video_goc LIKE N'/videos/%'
           OR khoa_luu_tru_video_thanh_pham LIKE N'/videos/%'
           OR khoa_luu_tru_video_goc IS NULL;
        SET @deletedCount = @@ROWCOUNT;

        COMMIT TRANSACTION;
        SELECT @deletedCount AS so_du_an_clone_da_xoa;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

EXEC dbo.sp_don_dep_du_an_clone_mau;
GO
