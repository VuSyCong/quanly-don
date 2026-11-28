import { asc } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { DEFAULT_PLACEMENT, sortColors, typeLabel, type Placement } from "@/lib/products";
import { getMangoSettings, getPrintifySettings } from "@/lib/settings";
import { timeAgo } from "@/lib/format";
import { resyncVariants, savePlacement, setDefault, toggleActive } from "./actions";
import { AddProductType } from "./AddProductType";
import { AddMangoType } from "./AddMangoType";

export default async function ProductTypesPage() {
  await requireUser(["ADMIN", "SUBADMIN"]);
  const s = await getPrintifySettings();
  const mango = await getMangoSettings();
  const types = await db.query.productTypes.findMany({
    orderBy: [asc(schema.productTypes.name)],
    with: { variants: { columns: { color: true, size: true } } },
  });
  return (
    <>
      <header>
        <h1>Loại phôi</h1>
        <p className="muted">
          Mỗi loại phôi là một mẫu áo + nhà in trên Printify. Màu và size lấy thật từ Printify, seller chọn khi Get đơn. Loại có dấu
          ★ được chọn sẵn.
        </p>
      </header>
      <div className="lib">
        <div className="form">
          {types.length === 0 && <p className="muted">Chưa có loại phôi nào.</p>}
          {types.map((t) => {
            const p = { ...DEFAULT_PLACEMENT, ...((t.placement as Placement | null) ?? {}) };
            const colors = sortColors(t.variants.map((v) => v.color));
            const sizes = [...new Set(t.variants.map((v) => v.size))];
            return (
              <section key={t.id} className="card">
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <h2 style={{ margin: 0 }}>
                    {t.isDefault ? "★ " : ""}
                    {typeLabel(t)} {!t.active && <span className="badge">Đang tắt</span>}
                  </h2>
                  <div className="row">
                    {!t.isDefault && (
                      <form action={setDefault}>
                        <input type="hidden" name="id" value={t.id} />
                        <button className="btn small secondary">Đặt mặc định</button>
                      </form>
                    )}
                    <form action={resyncVariants}>
                      <input type="hidden" name="id" value={t.id} />
                      <button className="btn small secondary">Tải lại màu/size</button>
                    </form>
                    <form action={toggleActive}>
                      <input type="hidden" name="id" value={t.id} />
                      <button className="btn small secondary">{t.active ? "Tắt" : "Bật"}</button>
                    </form>
                  </div>
                </div>
                <p className="muted" style={{ margin: "6px 0 10px" }}>
                  {t.supplier === "MANGO"
                    ? `Mango · ${t.blueprintTitle} · ${t.providerTitle} · kho ${t.facility ?? "—"} · ship ${t.shippingMethod ?? "standard"}`
                    : `Printify · Blueprint #${t.blueprintId} ${t.blueprintTitle} · Nhà in #${t.providerId} ${t.providerTitle}`}
                  {t.variantsSyncedAt ? ` · cập nhật ${timeAgo(t.variantsSyncedAt)}` : ""}
                </p>
                <p style={{ margin: "0 0 6px" }}>
                  <strong>{colors.length} màu:</strong> <span className="muted">{colors.slice(0, 30).join(", ")}{colors.length > 30 ? "…" : ""}</span>
                </p>
                <p style={{ margin: "0 0 12px" }}>
                  <strong>Size:</strong> <span className="muted">{sizes.join(", ")}</span>
                </p>
                <form action={savePlacement} className="row">
                  <input type="hidden" name="id" value={t.id} />
                  <label>
                    Tên
                    <input name="name" defaultValue={t.name} style={{ width: 160 }} />
                  </label>
                  {t.supplier === "MANGO" && (
                    <>
                      <label>
                        Kho (facility)
                        <input name="facility" defaultValue={t.facility ?? ""} placeholder="ví dụ AUTO, TX" style={{ width: 120 }} />
                      </label>
                      <label>
                        Cách ship
                        <select name="shippingMethod" defaultValue={t.shippingMethod ?? "standard"}>
                          {["standard", "economy", "priority", "express"].map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                      </label>
                    </>
                  )}
                  {t.supplier !== "MANGO" && (
                    <>
                  <label>
                    Đặt design
                    <select name="mode" defaultValue={p.mode}>
                      <option value="top">Sát mép trên vùng in</option>
                      <option value="center">Giữa vùng in</option>
                    </select>
                  </label>
                  <label>
                    Cỡ (% vùng in)
                    <input name="scale" type="number" defaultValue={p.scale} min={10} max={150} style={{ width: 90 }} />
                  </label>
                  <label>
                    Dịch xuống (%)
                    <input name="offsetY" type="number" defaultValue={p.offsetY} min={-50} max={50} style={{ width: 90 }} />
                  </label>
                    </>
                  )}
                  <button className="btn small secondary" style={{ alignSelf: "flex-end" }}>
                    Lưu
                  </button>
                </form>
              </section>
            );
          })}
        </div>
        <div className="form" style={{ alignSelf: "start" }}>
          <section className="card">
            <h2>Thêm phôi Printify</h2>
            {s.token ? <AddProductType /> : <p className="muted">Kết nối Printify trước (Admin → Kết nối Printify).</p>}
          </section>
          <section className="card">
            <h2>Thêm phôi Mango</h2>
            {mango.token ? <AddMangoType /> : <p className="muted">Kết nối Mango trước (Admin → Kết nối Mango).</p>}
          </section>
        </div>
      </div>
    </>
  );
}
