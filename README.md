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
Sao lưu database: `./scripts/backup.sh`
Xem log khi lỗi: `docker compose logs --tail=100 web`
Khởi động lại: `docker compose restart web`

## Lưu ý bảo mật
- File `.env` chứa mật khẩu database và khoá phiên — không gửi cho ai, không đưa lên GitHub.
- Key của extension chỉ hiện 1 lần khi tạo; mất thì bấm "Tạo key mới" trong trang Seller và acc eBay.
