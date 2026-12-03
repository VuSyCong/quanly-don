import Link from "next/link";
import { CONNS, getConnHealth, refreshConnHealth, type ConnKey } from "@/lib/connhealth";

const LABEL = { ok: "Đã kết nối", none: "Chưa nhập key", error: "Đang lỗi" } as const;

/** Hàng tab đầu các trang kết nối, kèm chấm trạng thái (xanh / xám / đỏ). */
export async function ConnTabs({ active }: { active: ConnKey }) {
  let h = await getConnHealth();
  const age = (k: ConnKey) => (h[k] ? Date.now() - new Date(h[k]!.at).getTime() : Infinity);
  // Chưa có số liệu thì chờ kiểm tra; tab đang mở bị lỗi thì kiểm tra lại ngay (vừa sửa key là thấy xanh);
  // còn lại nếu cũ hơn 10 phút thì kiểm tra ở nền, lần tải sau sẽ thấy số mới.
  if (!Object.keys(h).length || (h[active]?.state === "error" && age(active) > 15_000)) h = await refreshConnHealth().catch(() => h);
  else if (CONNS.some((c) => age(c.key) > 10 * 60_000)) void refreshConnHealth().catch(() => null);
  return (
    <nav className="conntabs" aria-label="Kết nối">
      {CONNS.map((c) => {
        const st = h[c.key];
        const state = st?.state ?? "none";
        return (
          <Link key={c.key} href={c.href} className={c.key === active ? "on" : ""} title={st?.error ? `${LABEL[state]}: ${st.error}` : LABEL[state]}>
            <span className={`cdot ${state}`} aria-hidden="true" />
            {c.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Dòng báo lỗi kết nối của tab đang mở (nếu có). */
export async function ConnError({ active }: { active: ConnKey }) {
  const st = (await getConnHealth())[active];
  if (st?.state !== "error") return null;
  return <div className="notice bad">Kết nối đang lỗi: {st.error}. Kiểm tra lại key rồi bấm lưu.</div>;
}
