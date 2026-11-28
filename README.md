# Quản lý đơn eBay

Gồm 2 phần:
- `web/` — website quản lý đơn (Next.js + PostgreSQL)
- `extension/` — Chrome extension lấy đơn từ eBay Seller Hub

## Chạy trên server (Lightsail)

Lần đầu:
```
cd ~/quanly-don
./scripts/install.sh
```
Sau đó mở `https://52-220-175-10.sslip.io/setup` để tạo tài khoản admin (chỉ làm được 1 lần).

Cập nhật khi có code mới: `./scripts/update.sh`
Sao lưu database: `./scripts/backup.sh` (file design nằm trong volume `uploads`, được sao lưu theo snapshot tự động của Lightsail)
Xem log khi lỗi: `docker compose logs --tail=100 web`
Khởi động lại: `docker compose restart web`

## Lưu ý bảo mật
- File `.env` chứa mật khẩu database và khoá phiên — không gửi cho ai, không đưa lên GitHub.
- Key của extension chỉ hiện 1 lần khi tạo; mất thì bấm "Tạo key mới" trong trang Seller và acc eBay.

## Cài extension vào Chrome
1. Tải file `quanly-don-extension.zip`, giải nén ra một thư mục (giữ thư mục này, đừng xoá).
2. Mở Chrome, vào `chrome://extensions`, bật **Developer mode** (góc trên bên phải).
3. Bấm **Load unpacked** → chọn thư mục vừa giải nén.
4. Bấm biểu tượng tiện ích → nhập địa chỉ web và key `qld_...` của acc → **Lưu và kiểm tra** → bấm **Cho phép**.
Mỗi acc eBay dùng một profile Chrome riêng, cài tiện ích với key của đúng acc đó.

Cập nhật extension: giải nén bản mới đè lên thư mục cũ, rồi bấm nút tải lại (↻) ở thẻ tiện ích trong `chrome://extensions`.
