# Phân tích & Báo cáo Tối ưu Hiệu năng, Giao diện Web (PC & Mobile)

Tài liệu này tổng hợp số liệu đo đạc thực tế trước và sau tối ưu, nguyên nhân gốc gây nặng hoặc giật khung hình trên máy tính và điện thoại, cùng chi tiết các cải tiến đã triển khai trên dự án EduPlatform / Azota LMS.

## 1. So sánh kích thước Production Bundle Trước và Sau tối ưu

Đo bằng lệnh build thực tế `vite build` (Vite 6.4.1, target `es2020`, `safari13`, `ios13`):

| Hạng mục đo lường | Trước tối ưu | Sau tối ưu | Mức cải thiện |
|---|---:|---:|---:|
| Gói JS tải lần đầu ở Trang chủ (`assets/index.js`) | `2,335.92 kB` (`654.67 kB` gzip) | `886.23 kB` (`243.24 kB` gzip) | **Giảm 62.8% Gzip** (`-1,449.69 kB` raw / `-411.43 kB` gzip) |
| Chờ Firestore mới vẽ Trang chủ | Có (`<Loading fullScreen />`) | **0 ms** (dựng ngay từ cache cục bộ) | Mở tức thì ở khung hình đầu tiên |
| Re-render danh sách câu hỏi khi đồng hồ thi chạy | **1 lần / giây** trên toàn bộ đề | **0 lần / giây** (cô lập `<ExamCountdownTimer />`) | Khử 100% nhịp khựng mỗi giây |
| Tải lại Firestore khi chuyển tab Học sinh | Mở lại 3 kết nối `onSnapshot` mỗi lần đổi tab | **0 ms** (`StudentDataContext` giữ cache phiên) | Chuyển tab tức thì, không chớp skeleton |
| Request ảnh chết `source.unsplash.com` | 1 request lỗi / mỗi thẻ bài tập thiếu ảnh bìa | **0 request** (thay bằng bề mặt thẻ tối giản) | Không nghẽn băng thông di động |
| Toàn vẹn liên kết & sự kiện UI (`record.js --check`) | Baseline: 30 routes, 53 links, 319 handlers | **Giữ nguyên 100%** (30/30 routes, 53/53 links, 319/319 handlers) | Không mất bất kỳ chức năng nào |

### Chi tiết các gói thư viện nặng đã tách khỏi luồng tải ban đầu của Học sinh

| Chunk tách riêng (Rollup dynamic import) | Dung lượng gốc | Dung lượng Gzip | Thời điểm trình duyệt mới tải |
|---|---:|---:|---|
| `generateCategoricalChart` (`recharts`, `d3-*`) | `381.62 kB` | `105.44 kB` | Chỉ khi Admin mở tab biểu đồ thống kê / tài chính |
| `mammoth` chunk (`mammoth`, `jszip`) | `312.21 kB` | `100.03 kB` | Chỉ khi Giáo viên hoặc Admin bấm chọn tải file `.docx` |
| `Orders` + `framer-motion` | `152.51 kB` | `49.01 kB` | Chỉ khi mở quản lý đơn hàng Admin / hiệu ứng hộp quà |
| `AdminOverview` | `72.74 kB` | `25.20 kB` | Chỉ khi Admin mở trang tổng quan |
| `DataTable` (`@tanstack/react-table`) | `58.75 kB` | `15.90 kB` | Chỉ khi Admin mở bảng danh sách người dùng |
| `zod` | `55.40 kB` | `12.97 kB` | Chỉ khi mở màn hình biểu mẫu quản trị có xác thực schema |
| `ImageCropper` (`react-easy-crop`) | `27.96 kB` | `8.61 kB` | Chỉ khi người dùng chọn cắt ảnh tải lên |
| `SmartAssignmentBuilderPage` | `26.56 kB` | `8.04 kB` | Chỉ khi Giáo viên hoặc Admin mở trình tạo đề |
| `SmartExamPlayer` | `21.99 kB` | `8.14 kB` | Chỉ khi Học sinh mở đề thi thông minh |

---

## 2. Phân tích nguyên nhân gốc và Giải pháp đã thực thi

### 2.1. Tối ưu tốc độ tải trang lần đầu và chống trắng trang trên iOS Safari / Zalo WebView
- **Nguyên nhân cũ**: `src/App.tsx` import tĩnh toàn bộ 28 trang để tránh lỗi lệch mã hash chunk sau mỗi lần deploy mới trên Safari, nhưng vô tình ép điện thoại 4G tải cục JS nặng 2.34 MB. Ngoài ra `src/lib/azotaParser.ts` import tĩnh `mammoth` ở dòng 1 khiến học sinh làm bài thi cũng phải tải bộ đọc file Word.
- **Giải pháp đã áp dụng**:
  1. Xây dựng `src/lib/lazyWithRetry.ts` bọc `React.lazy`: tự động thử lại sau 350ms khi mạng 4G chập chờn và tự reload trang an toàn tối đa 1 lần trong chu kỳ 15 giây nếu phát hiện chunk cũ sau khi deploy phiên bản mới.
  2. Tách code theo nhóm quyền trong `src/App.tsx` kết hợp cơ chế chia đồ thị `dynamic import()` tự nhiên của Rollup trong `vite.config.ts` (tránh ép `manualChunks` thủ công gây lỗi vòng phụ thuộc TDZ trên `recharts`). Giữ `LandingPage` tải sẵn để trang chủ lên hình ngay lập tức.
  3. Chuyển `mammoth` trong `src/lib/azotaParser.ts` sang `await import('mammoth')` bên trong `extractAzotaTextFromDocx()`.
  4. Chuyển font `Be Vietnam Pro` từ `@import` trong `src/styles/globals.css` sang thẻ `<link rel="stylesheet">` kèm `preconnect` trực tiếp trong `index.html`, xóa bỏ thác tải CSS chặn hiển thị.
  5. Lưu bản chụp cấu hình giao diện vào `localStorage` trong `src/services/appSettings.service.ts` (loại trừ khóa bí mật PayOS) và danh sách 4 khóa học đầu trang trong `MenuSection.tsx` (kèm khung xương cố định tỉ lệ `16:10` ở lần truy cập đầu), đồng thời bỏ lời gọi thừa `orderService.getOrders()` trên trang công khai.

### 2.2. Khử giật lag Runtime khi làm bài thi, gõ phím và cuộn danh sách dài
- **Nguyên nhân cũ**:
  - `SmartExamPlayer.tsx` đặt `secondsLeft` ở component gốc nên mỗi nhịp đồng hồ 1 giây làm dựng lại toàn bộ 40 đến 60 câu hỏi.
  - `SmartExamBuilder.tsx` chạy bộ phân tích Regex toàn văn bản đề thi trên từng phím gõ.
  - `DashboardLayout.tsx` gọi `setSearchParams` đồng bộ trên từng ký tự gõ tìm kiếm.
  - Chuyển tab trong cổng Học sinh làm hủy và đăng ký lại từ đầu 3 luồng `onSnapshot` Firestore.
- **Giải pháp đã áp dụng**:
  1. Tách component độc lập `<ExamCountdownTimer />` và bọc từng thẻ câu hỏi vào `React.memo(ExamQuestionCard)` với callback ổn định (`useCallback`) trong `src/components/student/SmartExamPlayer.tsx`. Khi đồng hồ đếm giây, danh sách câu hỏi có **0 lần re-render**.
  2. Thêm debounce `160ms` kết hợp `startTransition` (và xả ngay ở sự kiện `onBlur`) cho khung nhập văn bản đề thi trong `src/components/assignments/SmartExamBuilder.tsx`.
  3. Thêm debounce `200ms` kết hợp `startTransition` cho thanh tìm kiếm trên `DashboardLayout.tsx`, và dùng `useDeferredValue` cho bộ lọc tìm kiếm tại `StudentAssignments.tsx` và `StudentCourses.tsx`.
  4. Bổ sung `src/contexts/StudentDataContext.tsx` gắn ở `StudentLayout.tsx` để giữ ấm dữ liệu `courses`, `orders`, `assignments` xuyên suốt phiên học tập.
  5. Bổ sung lớp CSS `.content-auto` (`content-visibility: auto`) cho thẻ bài tập, câu hỏi đề thi, thẻ khóa học và dòng bảng dữ liệu `DataTable.tsx` để trình duyệt bỏ qua việc tính toán bố cục các phần tử nằm ngoài vùng nhìn.

### 2.3. Chuẩn hóa thao tác Điện thoại (Mobile Native Fit) và Đồ họa 60fps
- **Điều hướng ngón cái (Mobile Bottom Tab Bar)**: Thêm thanh điều hướng đáy 4 tab chính trên màn hình `< 1024px` cho Học sinh và Giáo viên trong `src/layouts/DashboardLayout.tsx` (có hỗ trợ đệm `env(safe-area-inset-bottom)` cho iPhone tai thỏ/Dynamic Island). Thanh đáy tự động ẩn đi khi học sinh mở bài tập hoặc đề thi (`?assignmentId=...`) để nhường trọn màn hình cho bài làm. Cổng Admin (9 mục) giữ nguyên menu trượt cạnh trái.
- **Hỗ trợ nút Back tự nhiên trên điện thoại**: Đồng bộ hai chiều giữa trạng thái mở bài tập và tham số URL `?assignmentId=...` tại `src/pages/student/Assignments.tsx`. Khi học sinh vuốt cạnh màn hình hoặc bấm nút Back trên Android/iOS, ứng dụng quay về danh sách bài tập thay vì thoát khỏi trang.
- **Chống iOS Safari tự động phóng to khung hình**: Nâng cấp component gốc `src/components/ui/input.tsx` và toàn bộ ô tìm kiếm, `<select>`, `<textarea>` lên cỡ chữ `text-base md:text-sm` (`16px` trên mobile, `14px` trên PC) cùng chiều cao chạm tối thiểu `40px` đến `44px`.
- **Giảm tải GPU Mobile & Tinh chỉnh thẩm mỹ `DESIGN.md`**:
  - Chỉ bật `backdrop-blur-md` trên màn hình lớn (`md:` / `lg:`), dùng nền đặc độ tương phản cao trên điện thoại để cuộn trang mượt 60fps trên cả máy Android cấu hình thấp.
  - Đưa mục **"Bài tập làm ngay"** lên vị trí đầu tiên ngay dưới tiêu đề tại `src/pages/student/Home.tsx` để học sinh mở app trên điện thoại thấy ngay đề mới nhất trong tầm ngón cái.
  - Thay fallback ảnh chết `source.unsplash.com` bằng header môn học tối giản; thêm `width`, `height`, `loading="lazy"`, `decoding="async"` cho ảnh khóa học và avatar; khôi phục vòng focus bàn phím `:focus-visible`; sửa bố cục tab `Giỏ hàng & Đơn hàng` dạng lưới 3 cột gọn không tràn ngang trên màn hình `375px`.


---

## 3. Kết quả Kiểm chứng Thực tế (Production Build & Live Browser)

1. **Kiểm tra Build & Tách Chunk (`vite build`)**: Thành công 100%, không còn cảnh báo vòng phụ thuộc biến khởi tạo giữa các chunk. Gói JS tải ban đầu giảm từ `2,335.92 kB` (`654.67 kB` gzip) xuống `886.23 kB` (`243.24 kB` gzip).
2. **Kiểm tra Toàn vẹn Hệ thống (`record.js --check`)**: Giữ nguyên `53/53 links`, `19/19 fields`, `319/319 handlers`, `11/11 ids`, `30/30 routes` trên `125/125 files`.
3. **Kiểm chứng Trình duyệt Khung PC (`1280x800`)**:
   - Trang chủ (`/`), Danh mục khóa học (`/courses`) và Đăng nhập (`/login`) hiển thị ngay lập tức ở khung hình đầu tiên, không bị kẹt màn hình chờ, không có bất kỳ lỗi JavaScript hay lỗi tải chunk nào trên Console.
   - Chuyển đổi chế độ Sáng / Tối (`light` / `dark`) mượt và giữ độ tương phản chuẩn theo `DESIGN.md`.
   - Không tràn ngang trên mọi trang (`scrollWidth <= innerWidth`).
4. **Kiểm chứng Trình duyệt Khung Điện thoại (`375x812`)**:
   - Không tràn ngang hoặc cắt chữ trên `/`, `/courses`, `/login` ở bề rộng `375px`.
   - Menu di động đóng mở mượt, các nút điều hướng đạt chiều cao chạm `40px+`.
   - Các ô nhập liệu `<input>` áp dụng đúng chiều cao `40px` (`h-10`) và cỡ chữ `16px` (`text-base` trên mobile), triệt tiêu lỗi Safari trên iPhone tự động zoom giật khung hình khi chạm gõ.
5. **Cập nhật Đồ thị Kiến trúc (`graphify update .`)**: Đã đồng bộ 981 nodes, 2,274 edges và 76 communities vào `graphify-out/`.
