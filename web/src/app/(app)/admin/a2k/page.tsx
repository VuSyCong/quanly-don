import { requireUser } from "@/lib/auth";
import { A2K_DEFAULT_BASE, getA2kSettings } from "@/lib/settings";
import { SyncNowButton } from "../printify/forms";
import { A2kForm } from "./forms";
import { ConnError, ConnTabs } from "@/components/ConnTabs";

export default async function A2kPage() {
  await requireUser(["ADMIN"]);
  const s = await getA2kSettings();
  return (
    <>
      <ConnTabs active="a2k" />
      <header>
        <h1>Kết nối A2K</h1>
        <p className="muted">
          Dùng cho <strong>đơn US</strong>. Nhập token A2K (không hết hạn), key được mã hoá trước khi lưu. Sau đó vào{" "}
          <strong>Loại phôi → Thêm phôi A2K</strong>.
        </p>
      </header>
      <ConnError active="a2k" />
      <div className="notice">
        Đi đơn A2K: web tạo đơn ở trạng thái <strong>New</strong> (chưa trừ tiền), hết thời gian chờ thì tự <strong>place</strong> (A2K xác nhận, trừ số
        dư, sản xuất). Trong lúc chờ có thể sửa địa chỉ, huỷ, hoặc bấm “Place ngay”. Đơn đang tạm giữ trên web sẽ không tự place. Đã place thì phải
        liên hệ A2K để huỷ.
      </div>
      <div className="grid2">
        <section className="card">
          <h2>Thông tin kết nối</h2>
          <A2kForm baseUrl={s.baseUrl ?? A2K_DEFAULT_BASE} last4={s.tokenLast4} holdMinutes={s.holdMinutes ?? 60} />
        </section>
        <section className="card">
          <h2>Đồng bộ</h2>
          <p className="muted" style={{ marginTop: 0 }}>
            Trạng thái, giá vốn và tracking A2K được làm mới cùng lúc với Printify theo các giờ đặt ở trang Kết nối Printify.
          </p>
          <SyncNowButton />
        </section>
      </div>
    </>
  );
}
