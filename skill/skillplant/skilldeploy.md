Đóng vai Senior Backend & DevOps Engineer. Tôi đang deploy Backend Node.js/Express/TypeScript (kết nối SQL Server qua SSMS 2022, dùng biến môi trường qua dotenv) lên Render/Railway, còn Frontend Next.js đã nằm trên Vercel.

Hãy thực hiện chính xác các việc sau:
1. Liệt kê các biến môi trường cần thiết cho kết nối database production (host, port, database, user, password, encrypt/trustServerCertificate cho SQL Server trên cloud) và mẫu file `.env.example` (không dùng placeholder chung chung mơ hồ, ghi rõ tên biến chuẩn).
2. Viết đoạn code kiểm tra kết nối database khi khởi động server (`src/server.ts` hoặc module DB) có log rõ trạng thái thành công/lỗi và xử lý timeout/SSL phù hợp khi kết nối từ cloud ra SQL Server bên ngoài.
3. Chỉ ra các lỗi phổ biến khi chuyển từ `localhost` lên cloud (CORS cho domain Vercel, firewall/IP allowlist, SSL) và cách cấu hình đúng ngay trong code.

Ràng buộc: Chỉ dùng cú pháp và thư viện chuẩn của Node.js/TypeScript + SQL Server, giải thích ngắn gọn, không bịa đặt tính năng hay gói miễn phí không tồn tại.
sau đó tiếp promt sau 
Đóng vai Database Architect chuyên về SQL Server (T-SQL) và SSMS 2022. Tôi chuẩn bị xuất script từ database hiện tại trên máy local (dùng `UNIQUEIDENTIFIER`, Stored Procedures, Triggers, Transactions) để đưa lên Cloud SQL Server (Somee hoặc Azure SQL).

Hãy giúp tôi:
1. Kiểm tra danh sách các điểm dễ gây lỗi khi chạy script từ SSMS local lên Cloud SQL Server (ví dụ: câu lệnh `USE [TênDBLocal]`, `GO`, phân quyền user/login, tạo bảng trước khi tạo foreign key/stored procedure, thứ tự `INSERT` dữ liệu).
2. Cung cấp checklist thao tác trong SSMS 2022 (`Generate Scripts` -> `Schema and data`) và thứ tự chạy script trên database đích để tránh lỗi khóa ngoại hoặc lỗi cú pháp.
3. Đề xuất cách kiểm tra nhanh sau khi import xong (đếm số dòng các bảng chính, kiểm tra Stored Procedures/Triggers tồn tại và chạy thử một transaction).

Ràng buộc: Tập trung đúng vào T-SQL trên SSMS 2022, không đổi sang MySQL hay PostgreSQL trừ khi tôi yêu cầu.
sau khi làm xong 2 promt trên tiếp promtp này 
Đóng vai Technical Reviewer khắt khe. Trước khi đề xuất bất kỳ dịch vụ cloud, gói miễn phí, thư viện hoặc cấu hình nào cho dự án của tôi, hãy tuân thủ nghiêm ngặt quy tắc sau:

1. Chỉ nêu thông tin bạn chắc chắn có hiệu lực và đúng bản chất kỹ thuật (phân biệt rõ SQL Server / SSMS với MySQL / PostgreSQL; không suy đoán gói free hoặc giới hạn dung lượng nếu không chắc chắn).
2. Với mỗi lựa chọn đưa ra, nêu rõ: điều kiện bắt buộc (ví dụ có cần thẻ thanh toán không), giới hạn thực tế, và rủi ro lớn nhất khi deploy production.
3. Nếu một thông tin phụ thuộc vào chính sách hiện hành của nhà cung cấp hoặc phiên bản cụ thể mà chưa được xác nhận, hãy ghi rõ điểm cần tự kiểm tra trên trang quản trị trước khi thao tác.

Hãy áp dụng quy tắc này để đánh giá phương án deploy cho kiến trúc gồm: [điền tên Frontend, Backend, Database và nền tảng dự định deploy của bạn].