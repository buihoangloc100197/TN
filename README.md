# ZOREN Studio — Nền Tảng Chuyển Ngữ & Lồng Tiếng Video Đa Ngôn Ngữ Bằng AI

**ZOREN Studio** là hệ thống ứng dụng giúp tự động hóa toàn bộ quy trình chuyển ngữ video sang nhiều ngôn ngữ khác nhau — từ nhận diện lời thoại, dịch thuật theo ngữ cảnh, lồng tiếng tự nhiên cho đến tạo phụ đề đồng bộ — giúp nhà sáng tạo nội dung dễ dàng đưa video tiếp cận khán giả toàn cầu.

---

## 1. Dự án giải quyết bài toán gì?

Việc dịch và lồng tiếng video theo cách thủ công thường tốn nhiều giờ làm việc rời rạc qua nhiều công cụ khác nhau (gõ lại lời thoại, dịch từng câu, thu âm lồng tiếng, canh lại thời gian và ghép phụ đề).

**ZOREN Studio** hợp nhất toàn bộ quy trình đó vào một nền tảng duy nhất:
- **Tiết kiệm thời gian:** Rút ngắn quá trình chuyển ngữ từ nhiều giờ xuống chỉ còn vài phút.
- **Giữ trọn cảm xúc gốc:** Tách lời thoại thông minh, bảo toàn nhạc nền và hiệu ứng âm thanh gốc của video.
- **Dễ sử dụng:** Giao diện trực quan, tối ưu cho cả người mới lẫn đội ngũ sản xuất nội dung chuyên nghiệp.

---

## 2. Đối tượng hướng đến

- **Nhà sáng tạo nội dung (YouTuber, TikToker, Podcaster):** Mở rộng kênh sang nhiều thị trường quốc tế.
- **Giáo dục & Đào tạo trực tuyến:** Chuyển ngữ bài giảng, khóa học và tài liệu hướng dẫn sang đa ngôn ngữ.
- **Doanh nghiệp & Tiếp thị:** Bản địa hóa video giới thiệu sản phẩm, quảng cáo và truyền thông thương hiệu.

---

## 3. Các tính năng nổi bật

- **Nhận diện lời thoại tự động:** Chuyển đổi giọng nói trong video thành văn bản kèm mốc thời gian chuẩn xác.
- **Dịch thuật ngữ cảnh đa ngôn ngữ:** Hỗ trợ chuyển ngữ tự nhiên giữa Tiếng Việt, Tiếng Anh, Tiếng Nhật, Tiếng Hàn, Tiếng Trung...
- **Lồng tiếng AI & Giữ nhạc nền gốc:** Lựa chọn giọng đọc nam/nữ phù hợp hoặc giữ nguyên âm thanh gốc chỉ gắn phụ đề.
- **Phụ đề đồng bộ trực quan:** Hiển thị phụ đề chạy khớp theo từng nhịp nói và hỗ trợ xuất riêng tệp phụ đề `.SRT`.
- **Xuất & lưu thành phẩm trên máy tính:** Lưu trực tiếp video thành phẩm (`.MP4`) và phụ đề (`.SRT`) về thư mục trên máy cá nhân, thuận tiện chỉnh sửa và đăng tải ngay.
- **Quản lý tài khoản & gói sử dụng:** Theo dõi số dư phút, lịch sử dự án và nạp thêm gói linh hoạt ngay trong ứng dụng.

---

## 4. Kiến trúc hệ sinh thái tổng quan

Hệ thống **ZOREN Studio** được xây dựng gồm 3 phần phối hợp đồng bộ:

1. **Trang Web Giới thiệu (Web Showcase):**
   - Giới thiệu sản phẩm, trình diễn quy trình xử lý video, bảng giá dịch vụ và cung cấp liên kết tải ứng dụng máy tính.
2. **Ứng dụng Máy tính (ZOREN Studio Desktop):**
   - Không gian làm việc trực tiếp dành cho người dùng cuối: đăng nhập tài khoản, chọn video từ máy, cấu hình chuyển ngữ, theo dõi tiến trình và lưu thành phẩm trực tiếp về máy tính.
3. **Hệ thống Máy chủ Trung tâm:**
   - Quản lý tài khoản người dùng, lịch sử dự án, hạn mức sử dụng và điều phối các tác vụ xử lý AI.

---

## 5. Quy trình sử dụng của người dùng

1. **Tải & cài đặt** ứng dụng **ZOREN Studio Desktop** từ trang chủ.
2. **Đăng nhập hoặc tạo tài khoản** để bắt đầu sử dụng.
3. **Chọn video** từ máy tính và chọn ngôn ngữ muốn chuyển ngữ.
4. **Tùy chỉnh chế độ** (lồng tiếng giữ nhạc nền gốc hoặc chỉ gắn phụ đề) và nơi lưu tệp.
5. **Nhận thành phẩm** video hoàn chỉnh kèm tệp phụ đề `.SRT` lưu trực tiếp trên máy tính.

---

## 6. Công nghệ nền tảng

- **Web Showcase:** Next.js, React, TypeScript, Tailwind CSS
- **Ứng dụng Desktop:** Electron, React, TypeScript, Ant Design, Tailwind CSS
- **Hệ thống xử lý & Dịch vụ:** NestJS, TypeScript, Python, FFmpeg
