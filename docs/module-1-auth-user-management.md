# ĐẶC TẢ THIẾT KẾ HỆ THỐNG - MODULE 1: XÁC THỰC VÀ QUẢN LÝ TÀI KHOẢN
## (AUTH & USER MANAGEMENT MODULE SPECIFICATION)

---

### THÔNG TIN DỰ ÁN VÀ TÀI LIỆU
* **Đề tài tốt nghiệp:** *Phát triển hệ thống SaaS All-in-one tự động hóa dịch thuật, nhân bản giọng nói và khớp khẩu hình miệng bằng AI cho nhà sáng tạo nội dung số toàn cầu*
* **Sinh viên thực hiện:** Bùi Hoàng Lộc
* **Mã sinh viên / Lớp:** 25CT401
* **Đơn vị đào tạo:** Khoa Công nghệ Thông tin – Trường Đại học Lạc Hồng (LHU)
* **Phân hệ phụ trách:** Module 1 – Xác thực và Quản lý Tài khoản (Auth & User Management)
* **Phiên bản tài liệu:** v1.0.0
* **Hệ quản trị CSDL mục tiêu:** Microsoft SQL Server (SSMS) 2019 / 2022 Enterprise

---

## 1. TỔNG QUAN PHÂN HỆ (MODULE OVERVIEW)

Module Xác thực và Quản lý Tài khoản (Auth & User Management Module) là lớp phòng thủ và kiểm soát danh tính đầu tiên của toàn bộ nền tảng SaaS. Phân hệ này chịu trách nhiệm:
1. Đảm nhận toàn bộ nghiệp vụ đăng ký, đăng nhập, bảo mật tài khoản.
2. Thiết lập cơ chế kiểm soát giới hạn tài khoản nghiêm ngặt ngay tại tầng CSDL thông qua T-SQL Trigger.
3. Quản lý phiên đăng nhập đơn (Single Active Session) thông qua cơ sở dữ liệu SQL Server (SSMS) nhằm ngăn chặn hành vi chia sẻ tài khoản trái phép trong mô hình SaaS.
4. Cung cấp giao diện quản trị người dùng cho Quản trị viên (Admin) để kiểm soát danh sách tài khoản, điều chỉnh vai trò và can thiệp trực tiếp vào dữ liệu khi cần thiết.

```
                      +---------------------------------------+
                      |           Client UI Layer             |
                      |  (Customer App / Admin Dashboard)     |
                      +-------------------+-------------------+
                                          |
                                    HTTPS / REST
                                          v
                      +-------------------+-------------------+
                      |         Backend API Gateway           |
                      |   (Bcrypt Hash, JWT/Session Dispatch) |
                      +-------------------+-------------------+
                                          |
                                   T-SQL / ADO.NET
                                          v
                      +-------------------+-------------------+
                      |      Microsoft SQL Server (SSMS)      |
                      |  - Stored Procedures (Auth, Session)  |
                      |  - Trigger AFTER INSERT (Limit <= 2)  |
                      |  - Transactions & Atomicity           |
                      +---------------------------------------+
```

---

## 2. DANH MỤC TÁC NHÂN (ACTORS & PERMISSIONS)

Tuân thủ chính xác các Actor đã được quy hoạch cho phân hệ:

| STT | Actor | Phân loại | Mô tả vai trò & Quyền hạn |
| :---: | :--- | :--- | :--- |
| 1 | **Khách hàng (Customer)** | End-User (Người dùng cuối) | Người dùng bên ngoài đăng ký tài khoản, đăng nhập vào nền tảng để sử dụng dịch vụ dịch thuật, lồng tiếng và khớp khẩu hình AI. Có quyền quản lý mật khẩu cá nhân, yêu cầu khôi phục mật khẩu. |
| 2 | **Quản trị viên (Admin)** | System Operator (Quản trị hệ thống) | Người vận hành hệ thống SaaS, có toàn quyền đăng nhập vào Admin Dashboard để tra cứu danh sách người dùng, cấp phát tài khoản thủ công, phân quyền vai trò (Role: user/admin) và xóa tài khoản. |

---

## 3. ĐẶC TẢ CHI TIẾT CÁC CHỨC NĂNG (FUNCTIONAL REQUIREMENTS - SRS)

### 3.1. Chức năng 1: Đăng ký tài khoản (Sign Up)

#### A. Mô tả chi tiết (Nguyên văn nghiệp vụ)
> Cho phép khách hàng mới tạo tài khoản bằng cách cung cấp Email và Mật khẩu (mật khẩu được mã hóa an toàn trước khi lưu trữ). Hệ thống thực hiện truy vấn trực tiếp vào CSDL SQL Server. Tại tầng CSDL, hệ thống sử dụng Trigger (AFTER INSERT) để tự động kiểm tra quy tắc ràng buộc: 1 địa chỉ email chỉ được phép đăng ký tối đa 2 tài khoản trên hệ thống. Nếu vượt quá giới hạn, hệ thống sẽ kích hoạt lệnh ROLLBACK TRANSACTION để từ chối và hiển thị thông báo lỗi.

#### B. Thông tin định danh & Phân loại
* **Mã chức năng:** `AUTH-UC-01`
* **Tên chức năng:** Đăng ký tài khoản (Sign Up)
* **Actor sử dụng:** Khách hàng (Customer)

#### C. Điều kiện tiên quyết (Pre-conditions)
* Khách hàng truy cập vào trang Đăng ký của hệ thống SaaS qua giao thức HTTPS.
* Khách hàng cung cấp định dạng Email hợp lệ và Mật khẩu đáp ứng tiêu chuẩn an toàn (tối thiểu 8 ký tự, có ký tự in hoa, số và ký tự đặc biệt).

#### D. Luồng sự kiện chính (Main Flow)
1. Khách hàng nhập `Tên đăng nhập (Username)`, `Email`, `Mật khẩu` và `Xác nhận mật khẩu` trên biểu mẫu Đăng ký. (Tên đăng nhập là định danh duy nhất của mỗi tài khoản; một địa chỉ Email được phép liên kết tối đa 2 tài khoản trên hệ thống).
2. Giao diện Client thực hiện kiểm tra tính hợp lệ cơ bản (Client-side validation: Tên đăng nhập không dấu, không khoảng trắng; Email đúng định dạng).
3. Client gửi payload đăng ký tới API Endpoint `POST /api/v1/auth/register`.
4. Tầng Backend tiếp nhận, băm mật khẩu bằng thuật toán an toàn tiêu chuẩn cao (Bcrypt với Salt rounds = 12 hoặc Argon2id).
5. Backend mở một Database Transaction và thực thi lệnh T-SQL `INSERT` thông tin tài khoản mới vào bảng `Users` trên Microsoft SQL Server.
6. Ngay sau khi lệnh INSERT thực thi, **Trigger `trg_CheckMaxAccountsPerEmail` (AFTER INSERT)** được kích hoạt tự động:
   * Trigger đếm tổng số bản ghi trong bảng `Users` có cùng địa chỉ `Email`.
   * Nếu số lượng tài khoản của email này `<= 2`: Giao dịch hợp lệ, Transaction tiếp tục được COMMIT.
7. Hệ thống khởi tạo ví hạn mức xử lý mặc định (0 phút Quota hoặc thời lượng dùng thử nếu có khuyến mãi) trong bảng Quota.
8. Backend trả về mã phản hồi `201 Created` kèm thông báo tạo tài khoản thành công.
9. Khách hàng được tự động chuyển hướng đến màn hình Đăng nhập.

#### E. Luồng ngoại lệ & Rẽ nhánh (Alternative / Exception Flows)
* **E1 - Vượt quá hạn mức tài khoản cho phép (Trigger Rollback):**
  * Tại bước 6, nếu Trigger phát hiện tổng số tài khoản có cùng email `> 2`:
  * Trigger lập tức kích hoạt lệnh `RAISERROR` với mã lỗi nghiệp vụ tùy chỉnh và thực thi `ROLLBACK TRANSACTION`.
  * Lệnh INSERT bị hủy bỏ hoàn toàn, không có bất kỳ dòng dữ liệu nào được ghi nhận vào CSDL.
  * Backend bắt lỗi từ SQL Server, đóng gói phản hồi `400 Bad Request` với thông điệp: *"Địa chỉ email này đã đạt giới hạn tối đa 2 tài khoản được phép đăng ký trên hệ thống."*
  * Giao diện hiển thị cảnh báo đỏ trực quan cho khách hàng.
* **E2 - Mật khẩu xác nhận không khớp:**
  * Hệ thống chặn ngay tại giao diện hoặc trả về `422 Unprocessable Entity`, yêu cầu nhập lại.

---

### 3.2. Chức năng 2: Đăng nhập & Kiểm soát phiên đơn (Sign In & Single Active Session)

#### A. Mô tả chi tiết (Nguyên văn nghiệp vụ)
> Xác thực thông tin đăng nhập của người dùng thông qua Stored Procedure đối chiếu trực tiếp với bảng dữ liệu trên SQL Server. Đồng thời áp dụng cơ chế bảo mật phiên làm việc: Khi đăng nhập thành công ở thiết bị mới, Stored Procedure sẽ tạo Session Token mới và ghi đè token này vào bản ghi của user trong CSDL. Nếu thiết bị cũ tiếp tục gửi request với token cũ, hệ thống truy vấn CSDL thấy không khớp sẽ trả về lỗi xác thực (401 Unauthorized) và tự động đăng xuất thiết bị cũ. Phân quyền truy cập dựa trên vai trò (role: user hoặc admin) để điều hướng giao diện phù hợp.

#### B. Thông tin định danh & Phân loại
* **Mã chức năng:** `AUTH-UC-02`
* **Tên chức năng:** Đăng nhập & Kiểm soát phiên đơn (Sign In & Single Active Session)
* **Actor sử dụng:** Khách hàng (Customer), Quản trị viên (Admin)

#### C. Điều kiện tiên quyết (Pre-conditions)
* Tài khoản của Actor đã được tạo trên hệ thống và trạng thái hoạt động là `IsActive = 1`.

#### D. Luồng sự kiện chính (Main Flow)
1. Actor (Khách hàng hoặc Quản trị viên) nhập thông tin `Tên đăng nhập (Username)` và `Mật khẩu` tại giao diện Đăng nhập (thay thế cho Email, vì hệ thống hỗ trợ 1 địa chỉ Email được phép liên kết tối đa 2 tài khoản khác nhau, việc sử dụng Tên đăng nhập giúp định danh chính xác duy nhất tài khoản mà người dùng muốn truy cập).
2. Backend gửi yêu cầu đối chiếu thông tin tài khoản bằng cách gọi Stored Procedure `sp_AuthenticateUser` trên SQL Server truyền vào tham số `@Username`.
3. Stored Procedure truy vấn bảng `Users` theo `Username`, lấy về chuỗi mật khẩu băm (`PasswordHash`), vai trò (`Role`), trạng thái (`IsActive`).
4. Backend so khớp chuỗi mật khẩu thô với `PasswordHash` bằng thư viện mã hóa bảo mật:
   * Nếu không khớp: Tăng số lần thử sai, trả về lỗi `401 Unauthorized`.
5. Nếu mật khẩu trùng khớp chính xác:
   * Backend sinh ra một chuỗi định danh phiên làm việc ngẫu nhiên bảo mật cao (Cryptographic Secure UUIDv4 / Random 64-char Hex Token) đại diện cho `CurrentSessionToken`.
   * Backend gọi Stored Procedure `sp_UpdateSingleActiveSession` trên SQL Server để cập nhật `CurrentSessionToken`, thời gian đăng nhập gần nhất (`LastLoginAt`), và thông tin thiết bị (`LastDeviceAgent`) vào bản ghi của người dùng.
6. Stored Procedure ghi đè giá trị `CurrentSessionToken` mới vào cột `ActiveSessionToken` trong bảng `Users`.
7. Backend đóng gói Session Token này vào cấu trúc JWT hoặc HttpOnly Cookie an toàn kèm Role của tài khoản, gửi về cho Client thiết bị mới.
8. Client tiếp nhận phiên đăng nhập:
   * Nếu `Role = 'admin'`: Điều hướng trực tiếp vào phân hệ quản trị **Admin Dashboard**.
   * Nếu `Role = 'user'`: Điều hướng vào phân hệ làm việc **Customer Studio / AI Pipeline Dashboard**.

#### E. Cơ chế cưỡng chế phiên đơn (Single Active Session Enforcement)
1. Trong quá trình sử dụng hệ thống, mỗi request API từ Client bắt buộc phải đính kèm Token trong Header: `Authorization: Bearer <Token>`.
2. Middleware xác thực của Backend giải mã Token, trích xuất `UserId` và `SessionToken`.
3. Backend truy vấn CSDL SQL Server (hoặc lớp Cache đồng bộ CSDL) để so khớp `SessionToken` của request với cột `ActiveSessionToken` thực tế trong CSDL:
   * **Trường hợp Thiết bị cũ bị đá phiên:** Khi người dùng đã đăng nhập ở thiết bị mới B, giá trị `ActiveSessionToken` trong CSDL đã bị ghi đè bằng Token của máy B. Khi thiết bị cũ A gửi request, giá trị Token của máy A hoàn toàn không khớp với Token hiện tại trong CSDL.
   * Backend lập tức từ chối xử lý, trả về HTTP Status `401 Unauthorized` kèm Error Code `SESSION_TERMINATED_CONCURRENT_LOGIN`.
   * Giao diện thiết bị cũ nhận mã 401 lập tức xóa bộ nhớ tạm, hiển thị thông báo popup: *"Tài khoản của bạn đã được đăng nhập từ một thiết bị khác. Phiên làm việc này đã bị chấm dứt để bảo vệ tài khoản!"* và điều hướng về trang Đăng nhập.

---

### 3.3. Chức năng 3: Đổi mật khẩu trực tiếp (Change Password)

#### A. Mô tả chi tiết (Nguyên văn nghiệp vụ)
> Cho phép khách hàng đã đăng nhập thay đổi mật khẩu cá nhân tại mục Cài đặt. Hệ thống yêu cầu nhập mật khẩu cũ, đối chiếu với dữ liệu mã hóa trong CSDL SQL Server; nếu chính xác sẽ tiến hành mã hóa và cập nhật mật khẩu mới vào hệ thống.

#### B. Thông tin định danh & Phân loại
* **Mã chức năng:** `AUTH-UC-03`
* **Tên chức năng:** Đổi mật khẩu trực tiếp (Change Password)
* **Actor sử dụng:** Khách hàng (Customer)

#### C. Điều kiện tiên quyết (Pre-conditions)
* Khách hàng đã đăng nhập thành công vào hệ thống và đang duy trì phiên hoạt động hợp lệ (`ActiveSessionToken`).

#### D. Luồng sự kiện chính (Main Flow)
1. Khách hàng truy cập vào mục **Cài đặt tài khoản (Account Settings) -> Bảo mật**.
2. Khách hàng nhập các trường: `Mật khẩu hiện tại`, `Mật khẩu mới`, `Xác nhận mật khẩu mới`.
3. Client gửi request `PUT /api/v1/auth/change-password` lên Backend kèm theo Session Token.
4. Backend xác thực người dùng, gọi Stored Procedure `sp_GetUserSecurityInfo` để lấy chuỗi `PasswordHash` hiện tại được lưu trong SQL Server của user tương ứng.
5. Backend thực hiện đối chiếu:
   * So sánh `Mật khẩu hiện tại` với `PasswordHash`. Nếu không chính xác, trả về mã lỗi `400 Bad Request` với thông báo *"Mật khẩu hiện tại không chính xác"*.
   * Kiểm tra mật khẩu mới không được trùng với mật khẩu cũ.
6. Nếu mật khẩu hiện tại chính xác, Backend tiến hành băm mật khẩu mới bằng thuật toán Bcrypt.
7. Backend thực thi Stored Procedure `sp_UpdateUserPassword` để cập nhật `PasswordHash` mới vào bảng `Users` trên SQL Server, đồng thời cập nhật `UpdatedAt = GETUTCDATE()`.
8. Hệ thống trả về thông báo đổi mật khẩu thành công. Khách hàng tiếp tục duy trì phiên làm việc hiện tại hoặc có thể tùy chọn đăng xuất mọi thiết bị khác.

---

### 3.4. Chức năng 4: Khôi phục mật khẩu qua OTP (Forgot Password & OTP Verification)

#### A. Mô tả chi tiết (Nguyên văn nghiệp vụ)
> Hỗ trợ khách hàng lấy lại quyền truy cập khi quên mật khẩu bằng cách nhập email đã đăng ký. Hệ thống sinh mã OTP (có hiệu lực trong 5 phút), lưu tạm thời và gửi qua email. Khi khách hàng nhập đúng mã OTP cùng mật khẩu mới, hệ thống cập nhật lại thông tin đăng nhập mới vào CSDL SQL Server.

#### B. Thông tin định danh & Phân loại
* **Mã chức năng:** `AUTH-UC-04`
* **Tên chức năng:** Khôi phục mật khẩu qua OTP (Forgot Password & OTP Verification)
* **Actor sử dụng:** Khách hàng (Customer)

#### C. Điều kiện tiên quyết (Pre-conditions)
* Khách hàng sở hữu một địa chỉ email đã đăng ký tài khoản hợp lệ trên hệ thống SaaS.

#### D. Luồng sự kiện chính (Main Flow)
1. Tại trang Đăng nhập, khách hàng chọn liên kết *"Quên mật khẩu?"*.
2. Khách hàng nhập địa chỉ `Email` đã đăng ký và nhấn *"Gửi mã xác nhận"*.
3. Client gửi request `POST /api/v1/auth/forgot-password` lên Backend.
4. Backend kiểm tra sự tồn tại của Email trong bảng `Users` trên SQL Server thông qua Stored Procedure `sp_CheckEmailExists`:
   * Nếu email không tồn tại: Trả về thông báo thành công chung để bảo mật chống dò quét tài khoản (Security Best Practice).
   * Nếu email tồn tại:
     - Hệ thống tạo một chuỗi mã OTP ngẫu nhiên gồm 6 chữ số (`SecureRandom`).
     - Thiết lập thời hạn hết hạn chính xác: `ExpiredAt = DATEADD(MINUTE, 5, GETUTCDATE())` (Thời lượng hiệu lực 5 phút).
     - Lưu thông tin mã OTP, thời hạn hết hạn, trạng thái sử dụng `IsUsed = 0` vào bảng `PasswordResetOTPs` trên SQL Server.
5. Hệ thống kích hoạt dịch vụ Email Service (SMTP / SendGrid / AWS SES) gửi mã OTP 6 chữ số đến hộp thư của khách hàng.
6. Khách hàng nhận email, nhập mã OTP 6 chữ số và nhập mật khẩu mới tại giao diện Đặt lại mật khẩu.
7. Client gửi request `POST /api/v1/auth/reset-password-otp` gồm: `Email`, `OtpCode`, `NewPassword`.
8. Backend thực thi Stored Procedure `sp_VerifyOtpAndResetPassword` trên SQL Server:
   * Stored Procedure mở Transaction, đối chiếu bản ghi OTP mới nhất của email này trong bảng `PasswordResetOTPs`.
   * Kiểm tra điều kiện: Mã OTP khớp, `IsUsed = 0` và `GETUTCDATE() <= ExpiredAt`.
   * Nếu hợp lệ: Đánh dấu `IsUsed = 1`, băm mật khẩu mới và cập nhật trực tiếp vào cột `PasswordHash` của user trong bảng `Users`. Đồng thời vô hiệu hóa toàn bộ `ActiveSessionToken` cũ để đảm bảo an toàn.
   * Transaction thực hiện COMMIT.
9. Backend trả về phản hồi `200 OK` với thông báo *"Khôi phục mật khẩu thành công. Vui lòng đăng nhập bằng mật khẩu mới"*.

#### E. Luồng ngoại lệ & Rẽ nhánh
* **1 Email liên kết 2 tài khoản độc lập:** Khi khách hàng nhập Email có 2 tài khoản độc lập (`ten_dang_nhap` khác nhau), hệ thống hiển thị danh sách tài khoản qua Stored Procedure `sp_lay_tai_khoan_theo_email` để khách hàng chọn đúng `ten_dang_nhap` cần lấy mã OTP và chỉ đặt lại mật khẩu cho đúng tài khoản đó.
* **Mã OTP quá hạn (Expired OTP):** Khách hàng nhập OTP sau 5 phút kể từ lúc sinh mã -> Stored Procedure từ chối, trả về lỗi `OTP_EXPIRED`. Hệ thống yêu cầu gửi lại mã mới qua Google Gmail SMTP.
* **Mã OTP sai quá 5 lần:** Stored Procedure `sp_xac_thuc_otp_va_dat_lai_mat_khau` tăng biến đếm `so_lan_thu_sai` và tự động khóa tạm thời khả năng xác thực OTP (`thoi_gian_khoa_den`) của tài khoản đó trong vòng 15 phút để phòng chống Brute Force Attack.

---

### 3.5.B. Chức năng mở rộng: Đăng nhập & Đăng ký từ Google OAuth 2.0 (Độc lập tối đa 2 tài khoản / 1 Email Google)

#### A. Mô tả chi tiết
> Cho phép khách hàng xác thực nhanh bằng tài khoản Google (Google Identity Services OAuth 2.0). Do hệ thống cho phép 1 địa chỉ Email có tối đa 2 tài khoản hoàn toàn độc lập (mỗi tài khoản có `ten_dang_nhap`, `mat_khau_ma_hoa`, ví Quota và dự án riêng), sau khi xác thực token Google với `GOOGLE_CLIENT_ID`, hệ thống truy vấn `sp_lay_tai_khoan_theo_email` trên SSMS để cho phép khách hàng: (1) Chọn đăng nhập vào 1 trong các tài khoản độc lập đã có (`sp_dang_nhap_tai_khoan_google` kết hợp ghi đè `Single Active Session`), hoặc (2) Tạo tài khoản độc lập mới (`sp_dang_ky_tai_khoan_tu_google`) với `ten_dang_nhap` và `mat_khau` riêng nếu email Google đó chưa đạt giới hạn 2 tài khoản.

---

### 3.5. Chức năng 5: Quản lý danh sách người dùng (User Management - Admin)

#### A. Mô tả chi tiết (Nguyên văn nghiệp vụ)
> Cung cấp giao diện Admin Dashboard hiển thị toàn bộ danh sách user truy vấn từ SQL Server. Quản trị viên có thể thực hiện các nghiệp vụ: Thêm mới tài khoản thủ công, Sửa thông tin/phân quyền (Role), hoặc Xóa tài khoản (sau khi xác nhận Confirm) trực tiếp trên cơ sở dữ liệu.

#### B. Thông tin định danh & Phân loại
* **Mã chức năng:** `AUTH-UC-05`
* **Tên chức năng:** Quản lý danh sách người dùng (User Management - Admin)
* **Actor sử dụng:** Quản trị viên (Admin)

#### C. Điều kiện tiên quyết (Pre-conditions)
* Quản trị viên đã đăng nhập thành công với vai trò `Role = 'admin'` và có quyền truy cập vào phân hệ Quản trị.

#### D. Luồng sự kiện chính (Main Flow)

##### Nghiệp vụ 1: Tra cứu và hiển thị danh sách người dùng
1. Quản trị viên điều hướng đến mục **Quản lý người dùng (User Management)** trên Admin Dashboard.
2. Giao diện gửi request `GET /api/v1/admin/users?page=1&limit=20&search=...` kèm Admin Session Token.
3. Backend thực thi Stored Procedure `sp_AdminGetUsersList` trên SQL Server để lấy danh sách tài khoản hỗ trợ phân trang (OFFSET - FETCH NEXT), lọc theo email, role, trạng thái hoạt động và sắp xếp theo ngày tạo.
4. Bảng điều khiển hiển thị trực quan thông tin: ID, Email, Vai trò (User/Admin), Trạng thái (Active/Inactive), Phiên hoạt động (Active Session Status), Ngày đăng ký, Hạn mức Quota phút hiện có.

##### Nghiệp vụ 2: Thêm mới tài khoản thủ công
1. Quản trị viên nhấn nút **"Thêm người dùng mới"**, nhập `Email`, `Mật khẩu khởi tạo`, `Họ tên`, chọn `Role` (User hoặc Admin).
2. Backend kiểm tra và mã hóa mật khẩu, sau đó gọi Stored Procedure `sp_AdminCreateUser`.
3. Lệnh INSERT vào SQL Server vẫn chịu sự giám sát của Trigger ràng buộc `trg_CheckMaxAccountsPerEmail` (tối đa 2 tài khoản/email). Nếu hợp lệ, tài khoản được tạo ngay lập tức.

##### Nghiệp vụ 3: Sửa thông tin và phân quyền vai trò (Role)
1. Quản trị viên nhấp vào nút "Chỉnh sửa" tại dòng người dùng tương ứng.
2. Biểu mẫu chỉnh sửa cho phép cập nhật: Họ tên, Trạng thái hoạt động (`IsActive`), và đặc biệt là phân lại vai trò `Role` (`'user'` hoặc `'admin'`).
3. Quản trị viên nhấn "Lưu thay đổi". Backend gọi Stored Procedure `sp_AdminUpdateUserRole` để cập nhật bản ghi trực tiếp trên bảng `Users`. Nếu quyền của user bị hạ cấp hoặc vô hiệu hóa, hệ thống lập tức xóa trắng `ActiveSessionToken` của user đó để chấm dứt phiên ngay tức khắc.

##### Nghiệp vụ 4: Xóa tài khoản (sau khi xác nhận Confirm)
1. Quản trị viên nhấp vào nút "Xóa tài khoản" tại dòng người dùng muốn loại bỏ.
2. Hệ thống hiển thị hộp thoại cảnh báo xác nhận (Confirm Modal Dialog): *"Bạn có chắc chắn muốn xóa vĩnh viễn tài khoản [Email]? Hành động này sẽ xóa dữ liệu liên quan và không thể hoàn tác!"*.
3. Quản trị viên xác nhận **"Đồng ý xóa"**.
4. Backend gọi Stored Procedure `sp_AdminDeleteUser` trên SQL Server. Stored Procedure kích hoạt Transaction để dọn dẹp các ràng buộc khóa ngoại (hoặc thực hiện Soft Delete tùy chỉnh qua cờ `IsDeleted = 1`), xóa phiên làm việc và loại bỏ bản ghi trên cơ sở dữ liệu.
5. Danh sách người dùng trên Admin Dashboard được tự động làm mới với dữ liệu cập nhật từ SQL Server.

---

## 4. THIẾT KẾ CƠ SỞ DỮ LIỆU MICROSOFT SQL SERVER (T-SQL DDL & STORED PROCEDURES)

Toàn bộ cấu trúc lưu trữ và quy tắc nghiệp vụ tầng dữ liệu của Module 1 được xây dựng và triển khai trực tiếp trên Microsoft SQL Server Management Studio (SSMS).

### 4.1. Thiết kế Bảng dữ liệu (Table Schemas)

```sql
-- ============================================================================
-- HỆ THỐNG SAAS AI DỊCH THUẬT & KHỚP KHẨU HÌNH - MODULE 1: AUTH & USER MANAGEMENT
-- CƠ SỞ DỮ LIỆU: SaaS_AI_Localization_DB
-- ============================================================================

USE [master];
GO
IF NOT EXISTS (SELECT name FROM sys.databases WHERE name = N'SaaS_AI_Localization_DB')
BEGIN
    CREATE DATABASE [SaaS_AI_Localization_DB];
END
GO
USE [SaaS_AI_Localization_DB];
GO

-- 1. BẢNG NGƯỜI DÙNG (Users)
IF OBJECT_ID(N'dbo.Users', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.Users (
        UserId UNIQUEIDENTIFIER NOT NULL DEFAULT NEWID(),
        Username NVARCHAR(50) NOT NULL CONSTRAINT UQ_Users_Username UNIQUE, -- Tên đăng nhập duy nhất để đăng nhập
        Email NVARCHAR(255) NOT NULL, -- Email cho phép đăng ký tối đa 2 tài khoản (kiểm soát qua Trigger)
        PasswordHash NVARCHAR(500) NOT NULL,
        FullName NVARCHAR(150) NULL,
        Role NVARCHAR(20) NOT NULL DEFAULT 'user' CONSTRAINT CK_Users_Role CHECK (Role IN ('user', 'admin')),
        IsActive BIT NOT NULL DEFAULT 1,
        ActiveSessionToken NVARCHAR(500) NULL, -- Lưu Token phiên làm việc đơn (Single Active Session)
        LastLoginAt DATETIME2(3) NULL,
        LastDeviceAgent NVARCHAR(500) NULL,
        CreatedAt DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        UpdatedAt DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT PK_Users PRIMARY KEY CLUSTERED (UserId)
    );
    
    -- Chỉ mục tối ưu hóa tìm kiếm theo Username và Email
    CREATE NONCLUSTERED INDEX IX_Users_Username ON dbo.Users (Username);
    CREATE NONCLUSTERED INDEX IX_Users_Email ON dbo.Users (Email);
END
GO

-- 2. BẢNG MÃ OTP KHÔI PHỤC MẬT KHẨU (PasswordResetOTPs)
IF OBJECT_ID(N'dbo.PasswordResetOTPs', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.PasswordResetOTPs (
        OtpId UNIQUEIDENTIFIER NOT NULL DEFAULT NEWID(),
        UserId UNIQUEIDENTIFIER NOT NULL,
        Email NVARCHAR(255) NOT NULL,
        OtpCode NVARCHAR(10) NOT NULL,
        ExpiredAt DATETIME2(3) NOT NULL,
        IsUsed BIT NOT NULL DEFAULT 0,
        CreatedAt DATETIME2(3) NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT PK_PasswordResetOTPs PRIMARY KEY CLUSTERED (OtpId),
        CONSTRAINT FK_PasswordResetOTPs_Users FOREIGN KEY (UserId) REFERENCES dbo.Users(UserId) ON DELETE CASCADE
    );

    CREATE NONCLUSTERED INDEX IX_PasswordResetOTPs_Email_Code ON dbo.PasswordResetOTPs (Email, OtpCode, IsUsed);
END
GO
```

---

### 4.2. T-SQL Trigger: Ràng buộc tối đa 2 tài khoản trên 1 địa chỉ Email

Trigger này đảm bảo quy tắc nghiệp vụ cốt lõi: **"1 địa chỉ email chỉ được phép đăng ký tối đa 2 tài khoản trên hệ thống. Nếu vượt quá giới hạn, hệ thống sẽ kích hoạt lệnh ROLLBACK TRANSACTION để từ chối và hiển thị thông báo lỗi"**.

```sql
-- ============================================================================
-- TRIGGER: trg_CheckMaxAccountsPerEmail
-- MỤC ĐÍCH: Giới hạn 1 địa chỉ email chỉ được đăng ký tối đa 2 tài khoản.
-- NẾU VƯỢT QUÁ: Kích hoạt ROLLBACK TRANSACTION và gửi thông báo lỗi.
-- ============================================================================
IF OBJECT_ID(N'dbo.trg_CheckMaxAccountsPerEmail', N'TR') IS NOT NULL
    DROP TRIGGER dbo.trg_CheckMaxAccountsPerEmail;
GO

CREATE TRIGGER dbo.trg_CheckMaxAccountsPerEmail
ON dbo.Users
AFTER INSERT
AS
BEGIN
    SET NOCOUNT ON;

    -- Kiểm tra xem có bất kỳ email nào trong bảng inserted vượt quá 2 tài khoản
    IF EXISTS (
        SELECT u.Email
        FROM dbo.Users u
        INNER JOIN inserted i ON u.Email = i.Email
        GROUP BY u.Email
        HAVING COUNT(u.UserId) > 2
    )
    BEGIN
        -- Kích hoạt lỗi và ROLLBACK hủy bỏ toàn bộ giao dịch
        RAISERROR (N'LỖI NGHIỆP VỤ CSDL: Địa chỉ email này đã đạt giới hạn tối đa 2 tài khoản trên hệ thống! Giao dịch đã bị ROLLBACK.', 16, 1);
        ROLLBACK TRANSACTION;
        RETURN;
    END
END
GO
```

---

### 4.3. T-SQL Stored Procedures: Nghiệp vụ Xác thực, Phiên đơn và Quản trị

#### 1. Stored Procedure xác thực đăng nhập và lấy thông tin
```sql
-- ============================================================================
-- STORED PROCEDURE: sp_AuthenticateUser
-- MỤC ĐÍCH: Đối chiếu trực tiếp thông tin người dùng từ CSDL theo Username
-- ============================================================================
IF OBJECT_ID(N'dbo.sp_AuthenticateUser', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_AuthenticateUser;
GO

CREATE PROCEDURE dbo.sp_AuthenticateUser
    @Username NVARCHAR(50)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT 
        UserId,
        Username,
        Email,
        PasswordHash,
        FullName,
        Role,
        IsActive,
        ActiveSessionToken
    FROM dbo.Users
    WHERE Username = @Username AND IsActive = 1;
END
GO
```

#### 2. Stored Procedure ghi đè Token phiên đơn (Single Active Session)
```sql
-- ============================================================================
-- STORED PROCEDURE: sp_UpdateSingleActiveSession
-- MỤC ĐÍCH: Khi đăng nhập thành công ở thiết bị mới, ghi đè Session Token mới vào
-- CSDL. Làm vô hiệu hóa Token cũ ở thiết bị trước đó (Single Active Session).
-- ============================================================================
IF OBJECT_ID(N'dbo.sp_UpdateSingleActiveSession', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_UpdateSingleActiveSession;
GO

CREATE PROCEDURE dbo.sp_UpdateSingleActiveSession
    @UserId UNIQUEIDENTIFIER,
    @NewSessionToken NVARCHAR(500),
    @DeviceAgent NVARCHAR(500)
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        UPDATE dbo.Users
        SET 
            ActiveSessionToken = @NewSessionToken,
            LastLoginAt = GETUTCDATE(),
            LastDeviceAgent = @DeviceAgent,
            UpdatedAt = GETUTCDATE()
        WHERE UserId = @UserId;

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;

        DECLARE @ErrorMessage NVARCHAR(4000) = ERROR_MESSAGE();
        RAISERROR (@ErrorMessage, 16, 1);
    END CATCH
END
GO
```

#### 3. Stored Procedure kiểm tra tính hợp lệ của phiên đăng nhập (Session Verification)
```sql
-- ============================================================================
-- STORED PROCEDURE: sp_ValidateSessionToken
-- MỤC ĐÍCH: Đối chiếu Token gửi từ request với Token trong CSDL.
-- Trả về 0 nếu Token không khớp (bị đăng xuất vì thiết bị khác đăng nhập).
-- ============================================================================
IF OBJECT_ID(N'dbo.sp_ValidateSessionToken', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_ValidateSessionToken;
GO

CREATE PROCEDURE dbo.sp_ValidateSessionToken
    @UserId UNIQUEIDENTIFIER,
    @RequestSessionToken NVARCHAR(500)
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @CurrentActiveToken NVARCHAR(500);
    DECLARE @Role NVARCHAR(20);
    DECLARE @IsActive BIT;

    SELECT 
        @CurrentActiveToken = ActiveSessionToken,
        @Role = Role,
        @IsActive = IsActive
    FROM dbo.Users
    WHERE UserId = @UserId;

    -- Kiểm tra khớp Token và tài khoản đang Active
    IF (@CurrentActiveToken IS NOT NULL 
        AND @CurrentActiveToken = @RequestSessionToken 
        AND @IsActive = 1)
    BEGIN
        SELECT 1 AS IsValid, @Role AS [Role];
    END
    ELSE
    BEGIN
        -- Không khớp -> Thiết bị cũ bị kích hoạt 401 Unauthorized
        SELECT 0 AS IsValid, NULL AS [Role];
    END
END
GO
```

#### 4. Stored Procedure đổi mật khẩu trực tiếp
```sql
-- ============================================================================
-- STORED PROCEDURE: sp_ChangeUserPassword
-- MỤC ĐÍCH: Cập nhật mật khẩu mới và làm mới trạng thái phiên
-- ============================================================================
IF OBJECT_ID(N'dbo.sp_ChangeUserPassword', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_ChangeUserPassword;
GO

CREATE PROCEDURE dbo.sp_ChangeUserPassword
    @UserId UNIQUEIDENTIFIER,
    @NewPasswordHash NVARCHAR(500)
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        UPDATE dbo.Users
        SET 
            PasswordHash = @NewPasswordHash,
            UpdatedAt = GETUTCDATE()
        WHERE UserId = @UserId;

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;

        THROW;
    END CATCH
END
GO
```

#### 5. Stored Procedure tạo OTP và Lưu tạm thời (Hiệu lực 5 phút)
```sql
-- ============================================================================
-- STORED PROCEDURE: sp_CreatePasswordResetOTP
-- MỤC ĐÍCH: Tạo mã OTP có thời hạn chính xác 5 phút để khôi phục mật khẩu
-- ============================================================================
IF OBJECT_ID(N'dbo.sp_CreatePasswordResetOTP', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_CreatePasswordResetOTP;
GO

CREATE PROCEDURE dbo.sp_CreatePasswordResetOTP
    @Email NVARCHAR(255),
    @OtpCode NVARCHAR(10)
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @TargetUserId UNIQUEIDENTIFIER;
    SELECT @TargetUserId = UserId FROM dbo.Users WHERE Email = @Email AND IsActive = 1;

    IF @TargetUserId IS NOT NULL
    BEGIN
        -- Hủy bỏ các OTP chưa sử dụng trước đó của Email này
        UPDATE dbo.PasswordResetOTPs
        SET IsUsed = 1
        WHERE Email = @Email AND IsUsed = 0;

        -- Thêm mới bản ghi OTP với hạn sử dụng đúng 5 phút
        INSERT INTO dbo.PasswordResetOTPs (UserId, Email, OtpCode, ExpiredAt, IsUsed)
        VALUES (
            @TargetUserId,
            @Email,
            @OtpCode,
            DATEADD(MINUTE, 5, GETUTCDATE()),
            0
        );

        SELECT 1 AS ResultStatus, N'Đã khởi tạo OTP thành công' AS Message;
    END
    ELSE
    BEGIN
        SELECT 0 AS ResultStatus, N'Email không tồn tại trong hệ thống' AS Message;
    END
END
GO
```

#### 6. Stored Procedure xác thực OTP và Cập nhật mật khẩu mới (Transaction Atomicity)
```sql
-- ============================================================================
-- STORED PROCEDURE: sp_VerifyOtpAndResetPassword
-- MỤC ĐÍCH: Đối chiếu OTP còn hiệu lực trong 5 phút và cập nhật mật khẩu mới
-- ============================================================================
IF OBJECT_ID(N'dbo.sp_VerifyOtpAndResetPassword', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_VerifyOtpAndResetPassword;
GO

CREATE PROCEDURE dbo.sp_VerifyOtpAndResetPassword
    @Email NVARCHAR(255),
    @OtpCode NVARCHAR(10),
    @NewPasswordHash NVARCHAR(500)
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        DECLARE @OtpId UNIQUEIDENTIFIER;
        DECLARE @UserId UNIQUEIDENTIFIER;

        -- Tìm kiếm OTP hợp lệ chưa sử dụng và chưa hết hạn
        SELECT TOP 1 
            @OtpId = OtpId,
            @UserId = UserId
        FROM dbo.PasswordResetOTPs
        WHERE Email = @Email 
          AND OtpCode = @OtpCode 
          AND IsUsed = 0 
          AND ExpiredAt >= GETUTCDATE()
        ORDER BY CreatedAt DESC;

        IF @OtpId IS NOT NULL
        BEGIN
            -- 1. Đánh dấu OTP đã được sử dụng
            UPDATE dbo.PasswordResetOTPs
            SET IsUsed = 1
            WHERE OtpId = @OtpId;

            -- 2. Cập nhật mật khẩu mới và hủy mọi phiên đăng nhập cũ
            UPDATE dbo.Users
            SET 
                PasswordHash = @NewPasswordHash,
                ActiveSessionToken = NULL, -- Bắt buộc đăng nhập lại
                UpdatedAt = GETUTCDATE()
            WHERE UserId = @UserId;

            COMMIT TRANSACTION;
            SELECT 1 AS IsSuccess, N'Cập nhật mật khẩu thành công' AS Message;
        END
        ELSE
        BEGIN
            ROLLBACK TRANSACTION;
            SELECT 0 AS IsSuccess, N'Mã OTP không chính xác hoặc đã hết thời hạn 5 phút!' AS Message;
        END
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

#### 7. Stored Procedure dành cho Quản trị viên (Admin User Management)
```sql
-- ============================================================================
-- STORED PROCEDURES QUẢN TRỊ VIÊN: Danh sách, Thêm, Sửa quyền, Xóa người dùng
-- ============================================================================

-- A. Lấy danh sách người dùng có phân trang
IF OBJECT_ID(N'dbo.sp_AdminGetUsersList', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_AdminGetUsersList;
GO

CREATE PROCEDURE dbo.sp_AdminGetUsersList
    @SearchKeyword NVARCHAR(255) = NULL,
    @PageNumber INT = 1,
    @PageSize INT = 20
AS
BEGIN
    SET NOCOUNT ON;

    SELECT 
        UserId,
        Username,
        Email,
        FullName,
        Role,
        IsActive,
        CASE WHEN ActiveSessionToken IS NOT NULL THEN 1 ELSE 0 END AS HasActiveSession,
        LastLoginAt,
        LastDeviceAgent,
        CreatedAt,
        UpdatedAt,
        COUNT(*) OVER() AS TotalRecords
    FROM dbo.Users
    WHERE (@SearchKeyword IS NULL 
           OR Username LIKE '%' + @SearchKeyword + '%' 
           OR Email LIKE '%' + @SearchKeyword + '%' 
           OR FullName LIKE '%' + @SearchKeyword + '%')
    ORDER BY CreatedAt DESC
    OFFSET (@PageNumber - 1) * @PageSize ROWS
    FETCH NEXT @PageSize ROWS ONLY;
END
GO

-- B. Sửa phân quyền Role / Trạng thái
IF OBJECT_ID(N'dbo.sp_AdminUpdateUserRole', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_AdminUpdateUserRole;
GO

CREATE PROCEDURE dbo.sp_AdminUpdateUserRole
    @UserId UNIQUEIDENTIFIER,
    @NewRole NVARCHAR(20),
    @IsActive BIT
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        UPDATE dbo.Users
        SET 
            Role = @NewRole,
            IsActive = @IsActive,
            -- Nếu bị vô hiệu hóa hoặc đổi vai trò, xóa luôn session hiện tại để ép đăng nhập lại
            ActiveSessionToken = CASE WHEN @IsActive = 0 THEN NULL ELSE ActiveSessionToken END,
            UpdatedAt = GETUTCDATE()
        WHERE UserId = @UserId;

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- C. Xóa tài khoản người dùng trực tiếp trên CSDL
IF OBJECT_ID(N'dbo.sp_AdminDeleteUser', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_AdminDeleteUser;
GO

CREATE PROCEDURE dbo.sp_AdminDeleteUser
    @UserId UNIQUEIDENTIFIER
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        -- Xóa dữ liệu liên kết OTP
        DELETE FROM dbo.PasswordResetOTPs WHERE UserId = @UserId;

        -- Xóa bản ghi người dùng trên bảng Users
        DELETE FROM dbo.Users WHERE UserId = @UserId;

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO
```

---

## 5. BIỂU ĐỒ TUẦN TỰ VÀ QUY TRÌNH HỆ THỐNG (MERMAID SEQUENCE DIAGRAMS)

### 5.1. Quy trình Đăng ký tài khoản & Kích hoạt Trigger kiểm tra giới hạn (<= 2 tài khoản / email)

```mermaid
sequenceDiagram
    autonumber
    actor Customer as Khách hàng (Customer)
    participant Client as Web Frontend / Client UI
    participant Backend as Backend API Service
    participant DB as Microsoft SQL Server (SSMS)
    participant Trigger as Trigger: trg_CheckMaxAccountsPerEmail

    Customer->>Client: Nhập Username, Email, Password & Bấm "Đăng ký"
    Client->>Backend: POST /api/v1/auth/register (Username, Email, Password)
    Backend->>Backend: Mã hóa mật khẩu an toàn (Bcrypt hash)
    Backend->>DB: BEGIN TRANSACTION -> INSERT INTO dbo.Users
    DB->>Trigger: AFTER INSERT kích hoạt kiểm tra
    alt Số tài khoản của Email <= 2
        Trigger-->>DB: Ràng buộc hợp lệ
        DB-->>Backend: Ghi dữ liệu thành công -> COMMIT TRANSACTION
        Backend-->>Client: 201 Created (Đăng ký tài khoản thành công)
        Client-->>Customer: Hiển thị thông báo thành công & chuyển tới Đăng nhập
    else Số tài khoản của Email > 2
        Trigger->>DB: Kích hoạt ROLLBACK TRANSACTION & RAISERROR
        DB-->>Backend: Lỗi CSDL (Vượt quá tối đa 2 tài khoản/email)
        Backend-->>Client: 400 Bad Request (Email này đã đạt giới hạn 2 tài khoản)
        Client-->>Customer: Cảnh báo lỗi: Không thể đăng ký thêm tài khoản với email này
    end
```

### 5.2. Quy trình Đăng nhập, Ghi đè Token và Cơ chế Kiểm soát phiên đơn (Single Active Session)

```mermaid
sequenceDiagram
    autonumber
    actor Customer as Khách hàng (Thiết bị mới)
    participant ClientNew as Client UI (Thiết bị mới)
    participant ClientOld as Client UI (Thiết bị cũ)
    participant Backend as Backend API Gateway
    participant DB as Microsoft SQL Server (SSMS)

    Note over Customer, ClientNew: ĐĂNG NHẬP THÀNH CÔNG BẰNG USERNAME Ở THIẾT BỊ MỚI
    Customer->>ClientNew: Nhập Username, Password & Đăng nhập
    ClientNew->>Backend: POST /api/v1/auth/login
    Backend->>DB: EXEC sp_AuthenticateUser @Username
    DB-->>Backend: Trả về PasswordHash, Role, IsActive
    Backend->>Backend: Kiểm tra Bcrypt.Verify(Password, Hash) == TRUE
    Backend->>Backend: Sinh Session Token mới (Token_B)
    Backend->>DB: EXEC sp_UpdateSingleActiveSession @UserId, @Token_B
    DB-->>Backend: Ghi đè ActiveSessionToken = Token_B thành công
    Backend-->>ClientNew: 200 OK (Trả về Token_B + Phân quyền Role)
    ClientNew-->>Customer: Điều hướng vào giao diện Studio

    Note over ClientOld, DB: THIẾT BỊ CŨ TIẾP TỤC GỬI REQUEST VỚI TOKEN CŨ
    ClientOld->>Backend: GET /api/v1/projects (Header: Bearer Token_A)
    Backend->>DB: EXEC sp_ValidateSessionToken @UserId, @Token_A
    DB-->>Backend: Kết quả: Token_A != Token_B (Không khớp!)
    Backend-->>ClientOld: 401 Unauthorized (SESSION_TERMINATED)
    ClientOld->>ClientOld: Tự động xóa Token & Đăng xuất khỏi thiết bị cũ
    ClientOld-->>Customer: Thông báo: "Phiên đăng nhập đã bị đăng xuất do đăng nhập ở nơi khác!"
```

---

## 6. ĐẶC TẢ GIAO DIỆN LẬP TRÌNH ỨNG DỤNG (API SPECIFICATIONS)

### 6.1. `POST /api/v1/auth/register`
* **Mục đích:** Đăng ký tài khoản khách hàng mới.
* **Quyền truy cập:** Công khai (Public).
* **Request Body:**
```json
{
  "username": "hoangloc2026",
  "email": "creator@example.com",
  "password": "SecurePassword@2026",
  "fullName": "Bùi Hoàng Lộc"
}
```
* **Phản hồi thành công (`201 Created`):**
```json
{
  "success": true,
  "message": "Đăng ký tài khoản thành công",
  "data": {
    "userId": "e81d7f02-a511-40be-bd7a-9a99f1fa2c30",
    "username": "hoangloc2026",
    "email": "creator@example.com",
    "role": "user"
  }
}
```
* **Phản hồi lỗi Trigger Rollback (`400 Bad Request`):**
```json
{
  "success": false,
  "errorCode": "MAX_ACCOUNTS_EXCEEDED",
  "message": "Địa chỉ email này đã đạt giới hạn tối đa 2 tài khoản được phép đăng ký trên hệ thống."
}
```

### 6.2. `POST /api/v1/auth/login`
* **Mục đích:** Xác thực người dùng bằng Username, khởi tạo và ghi đè phiên đơn.
* **Quyền truy cập:** Công khai (Public).
* **Request Body:**
```json
{
  "username": "hoangloc2026",
  "password": "SecurePassword@2026",
  "deviceInfo": "Chrome 130 / Windows 11"
}
```
* **Phản hồi thành công (`200 OK`):**
```json
{
  "success": true,
  "message": "Đăng nhập thành công",
  "data": {
    "sessionToken": "sess_89f4b7a1e0b548cd8463a50bc78d8f92",
    "user": {
      "userId": "e81d7f02-a511-40be-bd7a-9a99f1fa2c30",
      "username": "hoangloc2026",
      "email": "creator@example.com",
      "role": "user"
    },
    "redirectTo": "/studio/dashboard"
  }
}
```

### 6.3. `GET /api/v1/admin/users`
* **Mục đích:** Quản trị viên lấy danh sách toàn bộ người dùng từ SQL Server.
* **Quyền truy cập:** Yêu cầu quyền `Admin` (`Role = 'admin'`).
* **Headers:** `Authorization: Bearer <Admin_Session_Token>`
* **Query Parameters:** `page=1`, `limit=20`, `search=creator`
* **Phản hồi thành công (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "totalRecords": 150,
    "page": 1,
    "limit": 20,
    "items": [
      {
        "userId": "e81d7f02-a511-40be-bd7a-9a99f1fa2c30",
        "email": "creator@example.com",
        "fullName": "Bùi Hoàng Lộc",
        "role": "user",
        "isActive": true,
        "hasActiveSession": true,
        "lastLoginAt": "2026-10-26T18:30:00Z",
        "createdAt": "2026-10-25T10:00:00Z"
      }
    ]
  }
}
```

---

## 7. YÊU CẦU PHI CHỨC NĂNG VÀ BẢO MẬT (NON-FUNCTIONAL & SECURITY)

1. **Chuẩn bảo mật mật khẩu:** Tuyệt đối không lưu mật khẩu dạng văn bản rõ (Plain-text). Bắt buộc sử dụng thuật toán băm chậm Bcrypt (Salt factor >= 12) hoặc Argon2id.
2. **Bảo mật phiên làm việc (Single Session Security):** 
   * Token phiên được sinh ngẫu nhiên với độ hỗn loạn cao (Cryptographically Secure Pseudo-Random Number Generator - CSPRNG).
   * Cơ chế ghi đè đảm bảo ngăn ngừa triệt để tình trạng một tài khoản trả phí bị chia sẻ cho nhiều người dùng đồng thời.
3. **Phòng chống tấn công:**
   * Triển khai Rate Limiting tại API Gateway (tối đa 5 lần thử đăng nhập sai / 15 phút cho mỗi địa chỉ IP).
   * Mã OTP được tạo có tính ngẫu nhiên, chỉ có giá trị sử dụng một lần (One-Time) và có hạn đúng 5 phút.
4. **Toàn vẹn CSDL (Database Integrity):**
   * Sử dụng Transaction phân tán với mức cô lập phù hợp (Read Committed / Serializable) để đảm bảo không xảy ra hiện tượng Dirty Read khi kiểm tra giới hạn tài khoản trong Trigger.
   * Tất cả các Stored Procedure đều được bọc trong khối `TRY...CATCH` và tự động thực hiện `ROLLBACK TRANSACTION` khi có bất kỳ sự cố nào phát sinh.
