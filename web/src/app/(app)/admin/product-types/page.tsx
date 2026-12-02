import { asc } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { DEFAULT_PLACEMENT, SUPPLIERS, SUPPLIER_LABEL, sortColors, type Placement } from "@/lib/products";
import { getA2kSettings, getMangoSettings, getMerchizeSettings, getPrintifySettings } from "@/lib/settings";
import { timeAgo } from "@/lib/format";
import { resyncVariants, savePlacement, toggleActive, toggleFavorite } from "./actions";
import { AddProductType } from "./AddProductType";
import { AddMangoType } from "./AddMangoType";
import { AddMerchizeType } from "./AddMerchizeType";
import { AddA2kType } from "./AddA2kType";
import { DeleteTypeButton, ExpandGroup } from "./forms";
import { printSizeOf } from "@/lib/printcanvas";

export default async function ProductTypesPage() {
  const me = await requireUser(["ADMIN", "SUBADMIN"]);
  const [s, mango, merchize, a2k] = await Promise.all([getPrintifySettings(), getMangoSettings(), getMerchizeSettings(), getA2kSettings()]);
  const types = await db.query.productTypes.findMany({
    orderBy: [asc(schema.productTypes.name)],
    with: { variants: { columns: { color: true, size: true } } },
  });
  // Trong mỗi nhóm: ★ yêu thích lên đầu, phôi đang tắt xuống cuối
  const rank = (t: (typeof types)[number]) => (t.active ? (t.favorite ? 0 : 1) : 2);
  const groups = SUPPLIERS.map((sup) => ({ sup, list: types.filter((t) => t.supplier === sup).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)) })).filter(
    (g) => g.list.length,
  );
  const sub = (t: (typeof types)[number]) => {
    if (t.supplier === "MANGO") return `${t.blueprintTitle} · ${t.providerTitle} · kho ${t.facility ?? "—"} · ship ${t.shippingMethod ?? "standard"}`;
    if (t.supplier === "MERCHIZE") return `${t.blueprintTitle} · SKU ${t.externalProductId} · ${t.providerTitle ?? ""}`;
    if (t.supplier === "A2K") return `${t.blueprintTitle} · ${t.externalProductId} · ${(t.config as { printTech?: string } | null)?.printTech ?? "DTG Print"}${t.shippingMethod ? ` · ship ${t.shippingMethod}` : ""}`;
    return `Blueprint #${t.blueprintId} ${t.blueprintTitle} · Nhà in #${t.providerId} ${t.providerTitle}`;
  };

  return (
    <>
      <header>
        <h1>Loại phôi</h1>
        <p className="muted">
          Mỗi loại phôi là một mẫu áo + nơi in. Màu và size lấy thật từ supplier. Phôi ★ yêu thích nằm đầu mọi ô chọn phôi (không được chọn sẵn, người
          làm phải tự chọn).
        </p>
      </header>
      <div className="lib">
        <div className="form">
          {groups.length === 0 && <p className="muted">Chưa có loại phôi nào.</p>}
          {groups.map(({ sup, list }) => (
            <section key={sup} className="card ptgroup">
              <div className="row" style={{ justifyContent: "space-between" }}>
                <h2 style={{ margin: 0 }}>
                  {SUPPLIER_LABEL[sup]} <span className="muted small">· {list.length} phôi</span>
                </h2>
                <ExpandGroup group={sup} />
              </div>
              {list.map((t) => {
                const p = { ...DEFAULT_PLACEMENT, ...((t.placement as Placement | null) ?? {}) };
                const colors = sortColors(t.variants.map((v) => v.color));
                const sizes = [...new Set(t.variants.map((v) => v.size))];
                return (
                  <details key={t.id} className={`ptype${t.active ? "" : " off"}`} data-group={sup}>
                    <summary>
                      <span className="ptname">
                        {t.favorite && <span className="star">★</span>}
                        <strong>{t.name}</strong>
                        <span className="muted small">
                          {t.providerTitle ? ` · ${t.providerTitle}` : ""} · {colors.length} màu / {sizes.length} size
                        </span>
                        {!t.active && <span className="badge">Đã tắt</span>}
                      </span>
                      <span className="row ptactions" style={{ gap: 6 }}>
                        <form action={toggleFavorite}>
                          <input type="hidden" name="id" value={t.id} />
                          <button className={`btn small ${t.favorite ? "secondary fav" : "ghost"}`} title={t.favorite ? "Bỏ yêu thích" : "Đánh dấu yêu thích"}>
                            {t.favorite ? "★ Yêu thích" : "☆ Yêu thích"}
                          </button>
                        </form>
                        <form action={toggleActive}>
                          <input type="hidden" name="id" value={t.id} />
                          <button className="btn small secondary">{t.active ? "Tắt" : "Bật"}</button>
                        </form>
                        {me.role === "ADMIN" && <DeleteTypeButton id={t.id} name={t.name} />}
                      </span>
                    </summary>
                    <div className="ptbody">
                      <p className="muted" style={{ margin: "0 0 8px" }}>
                        {sub(t)}
                        {t.variantsSyncedAt ? ` · cập nhật ${timeAgo(t.variantsSyncedAt)}` : ""}
                      </p>
                      <p style={{ margin: "0 0 6px" }}>
                        <strong>{colors.length} màu:</strong>{" "}
                        <span className="muted">
                          {colors.slice(0, 40).join(", ")}
                          {colors.length > 40 ? "…" : ""}
                        </span>
                      </p>
                      <p style={{ margin: "0 0 12px" }}>
                        <strong>Size:</strong> <span className="muted">{sizes.join(", ")}</span>
                      </p>
                      <div className="row" style={{ alignItems: "flex-end" }}>
                        <form action={savePlacement} className="row" style={{ alignItems: "flex-end" }}>
                          <input type="hidden" name="id" value={t.id} />
                          <label>
                            Tên
                            <input name="name" defaultValue={t.name} style={{ width: 180 }} />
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
                          {t.supplier === "A2K" && (
                            <label>
                              Cách ship
                              <input name="shippingMethod" defaultValue={t.shippingMethod ?? ""} placeholder="mặc định A2K" style={{ width: 140 }} />
                            </label>
                          )}
                          {t.supplier !== "PRINTIFY" && (
                            <label title="Web tự canh design vào khổ này (mặt trước / sau) trước khi gửi nhà in">
                              Khổ in (px)
                              <span className="row" style={{ gap: 4, alignItems: "center", flexWrap: "nowrap" }}>
                                <input name="printW" type="number" min={100} max={20000} defaultValue={printSizeOf(t)?.w ?? ""} placeholder="rộng" style={{ width: 84 }} />
                                ×
                                <input name="printH" type="number" min={100} max={20000} defaultValue={printSizeOf(t)?.h ?? ""} placeholder="cao" style={{ width: 84 }} />
                              </span>
                            </label>
                          )}
                          {(
                            <>
                              <label>
                                Đặt design
                                <select name="mode" defaultValue={p.mode}>
                                  <option value="top">Sát mép trên</option>
                                  <option value="center">Ở giữa</option>
                                </select>
                              </label>
                              <label>
                                Cỡ (% {t.supplier === "PRINTIFY" ? "vùng in" : "khổ in"})
                                <input name="scale" type="number" defaultValue={p.scale} min={10} max={150} style={{ width: 90 }} />
                              </label>
                              <label>
                                Dịch xuống (%)
                                <input name="offsetY" type="number" defaultValue={p.offsetY} min={-50} max={50} style={{ width: 90 }} />
                              </label>
                            </>
                          )}
                          <button className="btn small secondary">Lưu</button>
                        </form>
                        <form action={resyncVariants}>
                          <input type="hidden" name="id" value={t.id} />
                          <button className="btn small secondary">Tải lại màu/size</button>
                        </form>
                      </div>
                    </div>
                  </details>
                );
              })}
            </section>
          ))}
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
          <section className="card">
            <h2>Thêm phôi Merchize</h2>
            {merchize.apiKey ? <AddMerchizeType /> : <p className="muted">Kết nối Merchize trước (Admin → Kết nối Merchize).</p>}
          </section>
          <section className="card">
            <h2>Thêm phôi A2K</h2>
            {a2k.token ? <AddA2kType /> : <p className="muted">Kết nối A2K trước (Admin → Kết nối A2K).</p>}
          </section>
        </div>
      </div>
    </>
  );
}
