# Phát hành 09---CLASS-CHECK

Mỗi phiên bản được nhận diện bằng SHA đầy đủ từ `git rev-parse HEAD`. Ghi SHA đang dùng và SHA dự kiến phát hành vào nhật ký vận hành. Chỉ gắn thẻ `vMAJOR.MINOR.PATCH` sau khi duyệt. Không dùng lại thẻ cũ.

## Kiểm thử

Môi trường dùng Node.js 24 và Python 3.12. Chạy `bash .github/verify.sh` để kiểm tra nhanh và `bash .github/verify.sh --full` trước khi phát hành. Cách cài thư viện nằm trong `.github/workflows/kiem-tra.yml`. GitHub Actions kiểm tra pull request, cập nhật main và lượt chạy thủ công. Quy trình chỉ có quyền đọc mã nguồn.

## Điều kiện riêng

Đặt TRABAI_URL và secret TRABAI_PIN trong Worker. Kiểm tra POST get3DClassroomSync với rosterOnly=true trên bản thử. Dùng accountId ổn định. Kiểm tra thủ công các bản ghi lịch sử chỉ có tên khi có học sinh trùng tên. Không đưa PIN vào tệp cấu hình công khai.

## Phát hành và khôi phục

1. Ghi nhận kết quả kiểm thử, nguồn dữ liệu thử và người duyệt. Sao lưu dữ liệu và cấu hình vào nơi có kiểm soát quyền truy cập.
2. Dùng đúng SHA đã kiểm tra trên môi trường thử. Kiểm tra luồng chính và ít nhất một trường hợp bị gián đoạn.
3. Sau khi duyệt, phát hành cùng SHA và kiểm tra lại. Nếu có lỗi ghi dữ liệu hoặc sai kết quả, dừng ghi và giữ bản sao hiện trạng.
4. Quay về SHA đã ghi trước đó. Chỉ khôi phục dữ liệu khi đã đối chiếu các thay đổi sau mốc sao lưu. Ghi lại kết quả xác minh.
