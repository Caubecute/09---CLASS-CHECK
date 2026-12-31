# Phát hành 09---CLASS-CHECK

Mỗi phiên bản được nhận diện bằng SHA đầy đủ từ `git rev-parse HEAD`. Ghi SHA đang dùng và SHA dự kiến phát hành vào nhật ký vận hành. Chỉ gắn thẻ `vMAJOR.MINOR.PATCH` sau khi duyệt. Không dùng lại thẻ cũ.

## Kiểm thử

Môi trường dùng Node.js 24 và Python 3.12. Chạy `bash .github/verify.sh` để kiểm tra nhanh và `bash .github/verify.sh --full` trước khi phát hành. Cách cài thư viện nằm trong `.github/workflows/kiem-tra.yml`. GitHub Actions kiểm tra pull request, cập nhật main, nhánh codex/kiem-soat-phat-hanh và lượt chạy thủ công. Quy trình chỉ có quyền đọc mã nguồn. Cài Wrangler bằng `npm install --no-save wrangler@4.177.0` trước khi chạy bộ đầy đủ.

## Điều kiện riêng

Đặt TRABAI_URL trong Worker. Kiểm tra POST get3DClassroomSync với rosterOnly=true trên bản thử. Dùng accountId ổn định. Kiểm tra thủ công các bản ghi lịch sử chỉ có tên khi có học sinh trùng tên. Không đưa PIN vào tệp cấu hình công khai.

## Phát hành và khôi phục

1. Ghi nhận kết quả kiểm thử, nguồn dữ liệu thử và người duyệt. Sao lưu dữ liệu và cấu hình vào nơi có kiểm soát quyền truy cập.
2. Dùng đúng SHA đã kiểm tra trên môi trường thử. Kiểm tra luồng chính và ít nhất một trường hợp bị gián đoạn.
3. Sau khi duyệt, phát hành cùng SHA và kiểm tra lại. Nếu có lỗi ghi dữ liệu hoặc sai kết quả, dừng ghi và giữ bản sao hiện trạng.
4. Quay về SHA đã ghi trước đó. Chỉ khôi phục dữ liệu khi đã đối chiếu các thay đổi sau mốc sao lưu. Ghi lại kết quả xác minh.

## Kiểm tra dữ liệu khi nâng cấp

Sao lưu D1. Worker tự thêm hai cột cho tên chuẩn hóa và mã tài khoản cùng hai chỉ mục duy nhất theo ngày. Cập nhật cả giao diện và Worker, tránh chạy đồng thời Worker cũ. Không gộp hay xóa tự động phiếu cũ chưa có mã. Đối chiếu các phiếu cùng ngày và tên với giáo viên trước khi chỉnh lịch sử. Khi hai thiết bị cùng gửi, thiết bị nhận báo trùng có thể tải phiếu nhập tại máy để đối chiếu. Tệp này có dữ liệu học sinh, cần bảo quản như sổ điểm danh.

## Đối chiếu phiếu điểm danh

Đặt `TEACHER_PASS` bằng secret riêng. Giáo viên đặt mã trợ giảng và PIN Web Trả Bài trong Cài đặt hoặc qua `TA_PIN` và `TRABAI_PIN`. Mã đã lưu trong Cài đặt được ưu tiên. Danh sách cũ thiếu mã tài khoản chỉ dùng được khi tên xác định được duy nhất.

Đăng nhập giáo viên, chọn tháng và kiểm tra cặp phiếu nghi trùng. Đọc cả hai phiếu trước khi chọn phiếu giữ lại và nhập lý do. Hệ thống ghi bản gốc của phiếu được lưu trữ, mã phiếu giữ lại và lý do vào `duplicate_archive` trong cùng giao dịch. Nếu có thay đổi trong lúc xem, tải lại để kiểm tra. Không gộp học sinh trùng tên có mã tài khoản khác nhau.

## Trình duyệt

GitHub Actions chạy `check-ui.py` trên Chromium, Firefox và WebKit ở chiều rộng 390 và 1440 px. Chạy lại bằng Playwright đã cài đúng trình duyệt, chẳng hạn `BROWSER=webkit WIDTH=390 python3 check-ui.py`. Đây là kích thước cửa sổ mô phỏng. Trước khi phát hành, kiểm tra thêm trên thiết bị thật có dữ liệu thử.
