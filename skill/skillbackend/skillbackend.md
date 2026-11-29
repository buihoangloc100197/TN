SKILL 1: Auth & Single Active Session Frontend Skill (Xác thực & Quản lý phiên)
Phạm vi áp dụng: Các trang /sign-in, /sign-up, /forgot-password, /settings/security.

Yêu cầu kỹ thuật & Nghiệp vụ:

Trang Đăng ký (/sign-up): Form nhập Email và Mật khẩu. Xử lý hiển thị thông báo lỗi trực quan ngay trên giao diện khi Backend/CSDL trả về lỗi vi phạm ràng buộc tối đa 2 tài khoản cho mỗi email.

Cơ chế Single Active Session (Đăng nhập đơn): Khi đăng nhập thành công, lưu token vào kho lưu trữ an toàn. Bắt buộc lập trình một Global Axios Interceptor hoặc Fetch Wrapper để tự động bắt mọi HTTP Response trả về mã lỗi 401 Unauthorized (do token bị ghi đè ở thiết bị mới). Ngay khi dính lỗi 401, tự động xóa token cục bộ, bật thông báo "Tài khoản đã được đăng nhập ở thiết bị khác" và điều hướng (router.push) về trang đăng nhập.

Quên mật khẩu & Đổi mật khẩu: Xây dựng giao diện nhập OTP xác thực qua email (hiệu lực 5 phút) và form đổi mật khẩu trực tiếp tại mục cài đặt sau khi đối chiếu mật khẩu cũ thành công.

SKILL 2: Video Upload & Presigned URL Frontend Skill (Tải lên video thông minh)
Phạm vi áp dụng: Màn hình Dashboard / Trang Tải lên Video nguồn (/upload).

Yêu cầu kỹ thuật & Nghiệp vụ:

Tối ưu hóa băng thông Server: Giao diện tuyệt đối không gửi trực tiếp tệp video dung lượng lớn (MP4, MOV) qua Node.js/Express Backend chính để tránh gây nghẽn mạng (timeout).

Quy trình chuẩn:

Người dùng chọn file 
→ Frontend gọi API xin Presigned URL từ Cloud Storage.

Sử dụng Presigned URL đó để tải trực tiếp tệp video từ trình duyệt lên hệ thống Cloud Storage an toàn.

Hiển thị thanh Progress Bar trực quan tính theo phần trăm (%) tiến trình tải lên file của người dùng theo thời gian thực.

SKILL 3: AI Pipeline Configuration & Real-time Tracking Frontend Skill (Cấu hình & Theo dõi tiến trình AI)
Phạm vi áp dụng: Màn hình cấu hình tác vụ và Trang Theo dõi tiến độ xử lý (/pipeline/progress).

Yêu cầu kỹ thuật & Nghiệp vụ:

Cấu hình Pipeline: Cung cấp các Dropdown cho phép khách hàng lựa chọn ngôn ngữ nguồn (Source Language) và ngôn ngữ đích (Target Language). Trước khi cho phép bấm nút "Bắt đầu xử lý", Frontend phải kiểm tra số dư Quota (phút xử lý) hiện tại; nếu không đủ, tự động bật Modal cảnh báo và chuyển hướng sang trang nạp phút.

Theo dõi tiến trình Real-time: Khi khởi chạy thành công, chuyển giao diện sang màn hình Progress Tracker. Hiển thị tiến trình trực quan qua thanh Progress Bar và danh sách các bước đang chạy ngầm bởi Queue Worker: (1) Bóc băng Whisper 
→ (2) Dịch văn bản 
→ (3) Voice Cloning 
→ (4) Lip-sync AI. Sử dụng Polling định kỳ hoặc WebSocket để cập nhật trạng thái mượt mà mà không cần người dùng tải lại trang (F5).

SKILL 4: Video Preview & Payment Integration Frontend Skill (Xem trước thành phẩm & Thanh toán)
Phạm vi áp dụng: Trang kết quả thành phẩm (/result) và Trang nạp phút / Gói cước (/pricing, /checkout).

Yêu cầu kỹ thuật & Nghiệp vụ:

Trình phát Video & Tải xuống: Tích hợp HTML5 Video Player để người dùng xem trước video hoàn chỉnh ngay trên trình duyệt sau khi AI xử lý xong. Cung cấp nút "Tải xuống" liên kết trực tiếp với tệp thành phẩm trên Cloud Storage.

Cổng thanh toán PayOS: Hiển thị bảng giá các gói cước và số phút xử lý. Tích hợp nút thanh toán chuyển hướng sang cổng thanh toán trực tuyến PayOS hoặc hiển thị mã QR động. Xử lý giao diện chờ kết quả xác thực từ Webhook cộng Quota tự động vào tài khoản.

SKILL 5: Admin Dashboard Frontend Skill (Quản trị hệ thống)
Phạm vi áp dụng: Trang Quản trị viên (/admin/users).

Yêu cầu kỹ thuật & Nghiệp vụ:

Bảo vệ Route (Route Protection): Kiểm tra phân quyền (role: admin), chặn tuyệt đối người dùng thông thường truy cập vào khu vực này.

CRUD Người dùng: Hiển thị bảng danh sách toàn bộ User truy vấn từ cơ sở dữ liệu SQL Server. Cung cấp giao diện trực quan cho các chức năng: Thêm mới tài khoản thủ công, Sửa thông tin/phân quyền (Role), và Xóa tài khoản đi kèm hộp thoại Modal xác nhận (Confirm) thao tác nguy hiểm.
SKILL 5: Idempotency & Webhook Security Skill (Bảo mật & Chống trùng lặp Webhook thanh toán)
Mục tiêu: Đảm bảo an toàn tài chính tuyệt đối khi tích hợp cổng thanh toán PayOS.

Quy tắc cốt lõi cho AI Agent:

Xác thực chữ ký số (Signature Verification): Mọi HTTP Request gọi đến endpoint Webhook từ PayOS bắt buộc phải được kiểm tra chữ ký (checksum/signature) để ngăn chặn các request giả mạo (spoofing).

Tính bất biến (Idempotency): Khi nhận được thông tin thanh toán thành công, hệ thống phải kiểm tra mã giao dịch (transactionCode) trong CSDL SQL Server. Nếu mã này đã tồn tại, tuyệt đối không cộng quota lần hai, tránh tình trạng kẻ xấu spam webhook để trục lợi phút xử lý.

SKILL 6: Circuit Breaker & Fallback Strategy Skill (Xử lý lỗi hệ thống AI bên thứ ba)
Mục tiêu: Đảm bảo hệ thống không bị treo (freeze) hoặc sập dây chuyền khi các dịch vụ AI bên ngoài (OpenAI Whisper, Voice Cloning API, Lip-sync API) gặp sự cố quá tải hoặc mất kết nối.

Quy tắc cốt lõi cho AI Agent:

Cơ chế Retry thông minh: Tại tầng Queue Worker (BullMQ), cấu hình số lần thử lại (attempts: 3) kèm độ trễ tăng dần (exponential backoff) nếu một tác vụ AI gọi API thất bại tạm thời.

Fallback & Trạng thái lỗi rõ ràng: Nếu các dịch vụ AI sập hoàn toàn, Queue Worker phải cập nhật trạng thái job thành FAILED, ghi log lỗi chi tiết vào CSDL để Admin dễ dàng giám sát, đồng thời hoàn trả lại số phút Quota cho khách hàng nhằm bảo vệ quyền lợi người dùng.

SKILL 7: Database Indexing & Performance Optimization Skill (Tối ưu hóa hiệu năng SQL Server)
Mục tiêu: Giảm thiểu độ trễ truy vấn (Query latency) khi hệ thống có lượng lớn user truy cập hoặc nhiều job chạy đồng thời.

Quy tắc cốt lõi cho AI Agent:

Đánh chỉ mục (Indexing): Bắt buộc thiết lập INDEX trên các cột thường xuyên dùng để tìm kiếm và join dữ liệu trong SQL Server: Users(Email), Users(SessionToken), UserQuotas(UserID), và VideoTasks(UserID, Status).

*Nói không với SELECT : Yêu cầu khi viết các truy vấn hoặc Stored Procedure trong SSMS phải chỉ rõ tên cột cần lấy (SELECT Col1, Col2 FROM ...), giúp tối ưu hóa bộ nhớ đệm (Buffer Pool) của SQL Server.
SKILL 8: Presigned URL Security & Expiration Skill (Bảo mật đường dẫn tải tệp đám mây)
Mục tiêu: Kiểm soát chặt chẽ quyền truy cập vào các tệp video nguồn và video thành phẩm trên Cloud Storage, ngăn chặn tình trạng rò rỉ link.

Quy tắc cốt lõi cho AI Agent:

Cơ chế thời gian hết hạn (Expiration TTL): Mọi Presigned URL được cấp cho Frontend để upload hoặc download video bắt buộc phải được cấu hình thời gian sống ngắn hạn (ví dụ: tối đa từ 10 đến 15 phút).

Kiểm tra quyền sở hữu (Authorization Check): Trước khi Backend sinh Presigned URL trả về cho client, hệ thống phải truy vấn CSDL SQL Server để xác thực chắc chắn rằng user đó chính là chủ sở hữu của video hoặc có quyền admin.

SKILL 9: Error Logging & Centralized Monitoring Skill (Giám sát lỗi và Quản lý hệ thống tập trung)
Mục tiêu: Giúp dễ dàng debug lỗi phát sinh trong quá trình Queue Worker xử lý AI ngầm hoặc khi hệ thống gặp sự cố truy vấn CSDL.

Quy tắc cốt lõi cho AI Agent:

Log tập trung: Xây dựng tầng ghi log hệ thống (sử dụng Winston hoặc Morgan trên Node.js), ghi nhận mọi ngoại lệ (Exception) kèm theo Stack Trace, UserID, và Timestamp.

Lưu vết CSDL: Đối với các lỗi nghiêm trọng liên quan đến Stored Procedure hoặc Transaction (như lỗi timeout, deadlock trên SQL Server), hệ thống phải ghi nhận vào bảng SystemLogs để quản trị viên có thể tra cứu trực tiếp trên Admin Dashboard.
SKILL 10: API Security & Environment Isolation Skill (Bảo mật API & Chống lộ thông tin nhạy cảm khi F12)
Mục tiêu: Ngăn chặn việc người dùng nhấn F12 (Developer Tools) để soi endpoint, đánh cắp API keys bí mật hoặc gọi trực tiếp API trái phép.

Quy tắc cốt lõi cho AI Agent:

Phân tách biến môi trường rõ ràng: Trong Next.js, tuyệt đối không đặt các khóa bí mật (như Secret Key của cổng thanh toán PayOS, OpenAI API Key, chuỗi kết nối Database) với tiền tố NEXT_PUBLIC_. Các biến có tiền tố NEXT_PUBLIC_ sẽ bị đóng gói thẳng vào mã nguồn JavaScript phía client và hiển thị rõ ràng khi người dùng ấn F12. Mọi secret key chỉ được phép lưu ở file .env phía Backend (Node.js/Express).

Authentication Middleware & Authorization: Mọi API Route ở Backend (Express) đều phải được bảo vệ bằng Middleware kiểm tra Session Token/Cookie hợp lệ trước khi cho phép thực thi logic. Không tin tưởng bất kỳ request nào đến từ client nếu chưa qua tầng xác thực.

SKILL 11: Strict Separation of Concerns & Zero-Frontend SQL Skill (Tuyệt đối không viết câu lệnh truy vấn CSDL ở Frontend)
Mục tiêu: Đảm bảo tính phân tầng kiến trúc phần mềm (Layered Architecture), không để lộ cấu trúc bảng, câu lệnh SQL hoặc logic dữ liệu ra ngoài giao diện trình duyệt.

Quy tắc cốt lõi cho AI Agent:

Cấm tuyệt đối truy vấn CSDL từ Client: Giao diện Next.js (Frontend) chỉ được phép giao tiếp với hệ thống thông qua các HTTP API endpoints (RESTful APIs) do Backend (Node.js/Express) cung cấp. Tuyệt đối không được kết nối trực tiếp từ Next.js Client Component tới Microsoft SQL Server hoặc viết câu lệnh truy vấn (SQL queries) trong code Frontend.

Đóng gói logic tại Backend & Stored Procedure: Toàn bộ các thao tác dữ liệu phức tạp (như gọi Stored Procedure, Trigger, xử lý Transaction) phải được che giấu hoàn toàn ở tầng Backend. Phía Frontend chỉ nhận dữ liệu dạng JSON đã được lọc sạch và định dạng sẵn sàng hiển thị (DTO - Data Transfer Object).
SKILL 12: Rate Limiting & DDoS Protection Skill (Giới hạn tần suất request & Chống tấn công từ chối dịch vụ)
Mục tiêu: Ngăn chặn tình trạng kẻ xấu hoặc script tự động gửi hàng loạt request liên tục (brute-force API, spam đăng ký, spam yêu cầu đổi mật khẩu OTP, hoặc spam nút khởi chạy AI Pipeline) làm sập server hoặc cạn kiệt tài nguyên AI.

Quy tắc cốt lõi cho AI Agent:

Cấu hình Rate Limiter tại Backend: Bắt buộc áp dụng middleware giới hạn số lượng request theo IP hoặc theo UserID trong một khoảng thời gian nhất định (ví dụ: tối đa 5 lần thử đăng nhập/phút, tối đa 3 request gửi OTP/giờ).

Bảo vệ tài nguyên AI: Giới hạn tần suất gọi các API nặng liên quan đến Whisper, Voice Cloning và Lip-sync AI để tránh việc bị đội chi phí API (API cost) ngoài ý muốn từ các dịch vụ bên thứ ba.

SKILL 13: Audit Logging & Security Event Tracing Skill (Ghi log kiểm toán & Truy vết sự cố bảo mật)
Mục tiêu: Lưu vết toàn bộ các hành động quan trọng hoặc nhạy cảm của người dùng và quản trị viên trong hệ thống để phục vụ cho việc kiểm tra, tra soát khi xảy ra tranh chấp hoặc sự cố an ninh.

Quy tắc cốt lõi cho AI Agent:

Bảng Audit Logs chuyên biệt: Xây dựng bảng AuditLogs trong CSDL SQL Server để ghi nhận lại các sự kiện như: Đăng nhập thành công/thất bại, thay đổi mật khẩu, đổi phân quyền user (role), xóa tài khoản bởi Admin, hoặc các giao dịch thanh toán thành công qua Webhook.

Thông tin ghi nhận: Mỗi dòng log bắt buộc lưu trữ: UserID (người thực hiện), Action (hành động), IP Address (địa chỉ IP), UserAgent (thiết bị/trình duyệt), và Timestamp (thời điểm xảy ra).
SKILL 14: Graceful Shutdown & Connection Pooling Resiliency Skill (Đóng kết nối mượt mà & Quản lý bộ đệm CSDL)
Mục tiêu: Đảm bảo hệ thống Backend (Node.js/Express) không bị mất mát dữ liệu hoặc lỗi kết nối ngắt quãng giữa chừng khi máy chủ thực hiện bảo trì, cập nhật (deploy) phiên bản mới hoặc khi gặp sự cố sập nguồn đột ngột.

Quy tắc cốt lõi cho AI Agent:

Graceful Shutdown: Lập trình bắt các tín hiệu hệ thống (SIGTERM, SIGINT). Khi nhận lệnh tắt server, Backend phải tạm ngưng nhận các request mới, chờ cho các Queue Worker hoàn thành nốt các job AI đang chạy dang dở, sau đó mới đóng kết nối tới Redis và đóng pool kết nối SQL Server một cách an toàn.

Connection Pooling Optimization: Cấu hình rõ ràng giới hạn tối thiểu và tối đa số lượng kết nối đồng thời (pool.max, pool.min) trong cấu hình kết nối SQL Server để tránh tình trạng tràn bộ nhớ hoặc cạn kiệt kết nối (Connection Leak) khi lượng người dùng đồng thời tăng vọt.

SKILL 15: Idempotent API Design & Request Deduplication Skill (Thiết kế API bất biến & Chống gửi trùng request)
Mục tiêu: Ngăn chặn việc người dùng vô tình bấm nhiều lần nút "Bắt đầu xử lý AI" hoặc nút "Thanh toán" do lag mạng, dẫn đến việc hệ thống tạo ra các Job trùng lặp hoặc trừ quota nhiều lần oan uổng.

Quy tắc cốt lõi cho AI Agent:

Idempotency Key: Bắt buộc áp dụng cơ chế truyền mã khóa duy nhất (Idempotency-Key dạng UUID) từ phía Frontend lên Header của các API quan trọng (như khởi chạy tác vụ AI hoặc xác nhận giao dịch).

Kiểm tra tại Redis/Database: Khi Backend nhận request, hệ thống kiểm tra ngay xem Idempotency-Key này đã được xử lý gần đây hay chưa (lưu tạm trong Redis). Nếu đã tồn tại, hệ thống trả về ngay kết quả của request trước đó mà không thực thi lại logic tốn kém tài nguyên.