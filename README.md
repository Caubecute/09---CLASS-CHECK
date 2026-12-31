# Điểm Danh – Ms. Nghi English

Web + app Android điểm danh và đánh giá học sinh. Chạy trên **Cloudflare Workers + D1**.

- Trang web: https://diemdanh.ledangkhoa199.workers.dev
- Tải app Android: https://diemdanh.ledangkhoa199.workers.dev/app

## Quy trình

1. **Trợ giảng** chọn ngày, giờ học → bấm tên học sinh để ghi **có mặt** (hoặc "✓ Cả lớp có mặt").
   Đi trễ / vắng thì đổi trong phiếu của em đó.
2. Cuối buổi mở từng phiếu để **chấm điểm** (bấm số 1–10), chọn nhanh nhận xét mẫu, **⚡ lấy điểm Web Trả Bài**,
   ghi nhận xét và dặn dò (có nút 🎤 nói bằng tiếng Anh/Việt). Mọi thứ **tự lưu**; mất mạng thì giữ trên máy và tự gửi lại.
3. Hết ngày bấm **📨 Gửi giáo viên**. Trợ giảng vẫn sửa được cho tới khi giáo viên xác nhận.
4. **Giáo viên** (đăng nhập bằng mật khẩu riêng, xem phần Mật khẩu):
   - **Duyệt**: xem từng ngày, thống kê theo trợ giảng, sửa, ghi chú, **Xác nhận** (khóa lại).
     Đầu trang có **🔔 em cần chú ý**: nghỉ hoặc không làm bài 2 buổi liền, điểm bài tập tụt, thái độ thấp, hay đi trễ, lâu không có phiếu. Bấm **📋 Chép tin** để lấy sẵn tin nhắn cho phụ huynh; trang không tự gửi.
   - **Nhật ký**: cả tháng, tìm / lọc theo lớp, trạng thái, xác nhận hàng loạt, xuất Excel.
   - **Báo cáo**: tổng hợp theo học sinh theo tháng, ✨ tạo nhận xét tự động, gửi Zalo, in / PDF, Excel.
   - **Học sinh**: thêm học sinh chưa có trên Web Trả Bài, sửa lớp, ghi lưu ý cho trợ giảng, ẩn học sinh nghỉ.
   - **Cài đặt**: tên giáo viên / trung tâm trên phiếu, khung giờ gợi ý, đổi mật khẩu, mã trợ giảng, PIN Web Trả Bài, nhập dữ liệu từ bản Apps Script cũ.

Không có phần lương / học phí.

## Cấu trúc

```
public/index.html   giao diện
public/style.css    kiểu dáng
public/app.js       xử lý trên trình duyệt / app
src/worker.js       API + kết nối D1, Web Trả Bài
schema.sql          cấu trúc dữ liệu (worker tự thêm phần còn thiếu)
wrangler.toml       cấu hình Cloudflare
android/            app Android (WebView, bắt buộc có Internet)
.github/workflows/android.yml   GitHub tự build APK và đăng ở trang Releases
```

## Nguồn dữ liệu

| Biến (wrangler.toml) | Dùng để |
|---|---|
| `TRABAI_URL` | Web Trả Bài (POST `get3DClassroomSync` và `getDiemDanh` kèm PIN giáo viên) → danh sách học sinh, bài học, điểm, từ sai |
| `EDUCHECK_URL` | Apps Script Điểm Danh cũ, chỉ để nhập dữ liệu cũ một lần. Nhập xong thì tắt link đó và bỏ dòng này |

Hai link Apps Script phải được triển khai cho **"Bất kỳ ai" (Anyone)**. Dữ liệu được nhớ 10 phút; bấm **⟳ Đồng bộ** để lấy mới.

## Cập nhật trang web

Sửa file trên GitHub (nhánh `main`) → Cloudflare tự build và cập nhật sau khoảng 1 phút.
Nếu Cloudflare báo lỗi *build token*: vào Worker **diemdanh → Settings → Build → API token**, tạo token mới rồi **Retry build**.

Kiểm tra phần máy chủ: `npm install && npm test` (chạy tại máy, không đụng dữ liệu thật).

## Mật khẩu

Kho mã này công khai nên không có mật khẩu mặc định. Mật khẩu cũ `130213` không còn dùng được.

1. **Mật khẩu giáo viên (bắt buộc):** Cloudflare → Worker **diemdanh → Settings → Variables and Secrets → Add**, tên `TEACHER_PASS`, loại Secret. Sau đó đổi được trong tab **Cài đặt**; mật khẩu đặt ở đó được ưu tiên.
2. **Mã trợ giảng (bắt buộc):** Giáo viên → **Cài đặt → Mã kết nối**. Trợ giảng nhập một lần trên mỗi máy.
3. **PIN Web Trả Bài:** cũng ở **Mã kết nối**, để lấy học sinh mới. Đổi PIN bên Web Trả Bài thì nhập lại ở đây.

## App Android

- Mỗi lần thư mục `android/` thay đổi, GitHub Actions build file `DiemDanh.apk` và đăng ở trang **Releases**.
  Link `…/app` luôn tải bản mới nhất. Muốn build lại: tab **Actions → Build app Android (APK) → Run workflow**.
- Giao diện app chính là trang web, nên sửa web là app cập nhật theo, **không cần cài lại app**.
- App chỉ mở khi có Internet; mất mạng sẽ hiện màn hình "Cần kết nối Internet".
- Trong app: 🎤 dùng nhận giọng nói của Android, 📤 gửi Zalo qua bảng chia sẻ, 🖨 in / lưu PDF, Excel lưu vào thư mục Tải xuống.

### Khóa ký app
App được ký bằng **khóa chính thức** (`android/keys/release.jks`, mật khẩu lưu ở secret `ANDROID_KEYSTORE_PASS`). Nếu xoá secret đó, app sẽ quay về khóa tạm (`android/keys/fallback.jks`). Cách đặt lại secret:
vào **Settings → Secrets and variables → Actions → New repository secret**, tên `ANDROID_KEYSTORE_PASS`, giá trị là mật khẩu khóa.
Sau khi đổi khóa, trên điện thoại cần **gỡ app cũ một lần** rồi cài bản mới.
