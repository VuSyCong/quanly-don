import Link from "next/link";
import { and, count, desc, eq, exists, ilike, isNull, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { DESIGN_STATUS_LABEL, DESIGN_UPLOADERS, canEditDesigns } from "@/lib/designs";
import { fileUrl, positionsLabel } from "@/lib/storage";
import { DesignUpload } from "@/components/DesignUpload";
import { LiveSearch } from "@/components/LiveSearch";
import { getMatchSettings } from "@/lib/settings";
import { saveMatchSettings } from "./actions";

const PAGE_SIZE = 48;

export default async function DesignsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; tab?: string; scope?: string; page?: string; new?: string }>;
}) {
  const user = await requireUser(DESIGN_UPLOADERS);
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const { designs, designItems } = schema;

  const TABS = [
    ["ACTIVE", "Đang dùng"],
    ["CHECKING", "Chờ kiểm tra"],
    ["REJECTED", "Không đạt"],
    ["ARCHIVED", "Ngừng dùng"],
  ] as const;
  const tab = TABS.some(([k]) => k === sp.tab) ? sp.tab! : "ACTIVE";
  const conds: SQL[] = [sql`${designs.status} = ${tab}`];
  // Tab Đang dùng: mặc định thư viện chung; "order" = design riêng của đơn cá nhân hoá
  if (tab === "ACTIVE") conds.push(sp.scope === "order" ? sql`${designs.forOrderId} is not null` : isNull(designs.forOrderId));
  const tabCounts = await db.select({ status: designs.status, n: count() }).from(designs).groupBy(designs.status);
  const tabCount = new Map(tabCounts.map((t) => [t.status, t.n]));
  const matchCfg = await getMatchSettings();
  const q = sp.q?.trim();
  if (q) {
    const code = /^#?\d{1,7}$/.test(q) ? Number(q.replace("#", "")) : null;
    conds.push(
      or(
        ilike(designs.title, `%${q}%`),
        code ? eq(designs.code, code) : sql`false`,
        exists(
          db
            .select({ one: sql`1` })
            .from(designItems)
            .where(and(eq(designItems.designId, designs.id), or(eq(designItems.itemId, q), ilike(designItems.title, `%${q}%`)))),
        ),
      )!,
    );
  }
  const where = and(...conds);
  const [rows, [{ total }]] = await Promise.all([
    db.query.designs.findMany({
      where,
      orderBy: [desc(designs.createdAt)],
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
      with: { files: true, items: { columns: { itemId: true } } },
    }),
    db.select({ total: count() }).from(designs).where(where),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const { new: _newId, ...spKeep } = sp;
  const link = (p: number) => `/designs?${new URLSearchParams({ ...spKeep, page: String(p) } as Record<string, string>)}`;

  return (
    <>
      <header>
        <h1>Thư viện design</h1>
        <p className="muted">
          {total} design. Đơn mới tự ghép theo Item ID (chắc chắn) hoặc theo tiêu đề giống trên 30% (cần xác nhận).
        </p>
      </header>

      <nav className="tabs">
        {TABS.map(([k, t]) => (
          <Link key={k} href={`/designs?tab=${k}`} className={`${tab === k ? "on" : ""} ${k === "CHECKING" && tabCount.get(k) ? "alert" : ""}`}>
            {t} <b>{tabCount.get(k) ?? 0}</b>
          </Link>
        ))}
      </nav>
      {canEditDesigns(user.role) && (
        <div className="row" style={{ justifyContent: "flex-end", marginTop: -8 }}>
          <Link className="btn small secondary" href="/designs/import">
            Nhập từ Excel
          </Link>
        </div>
      )}
      {tab === "CHECKING" && canEditDesigns(user.role) && (tabCount.get("CHECKING") ?? 0) > 0 && (
        <div className="row">
          <Link className="btn" href="/review?mode=design">
            Duyệt lướt {tabCount.get("CHECKING")} design (phím Y / N)
          </Link>
        </div>
      )}

      <form className="row" method="get">
        <input type="hidden" name="tab" value={tab} />
        <LiveSearch placeholder="Gõ tên, mã #, Item ID…" width={300} />
        {tab === "ACTIVE" && (
          <select name="scope" defaultValue={sp.scope ?? ""}>
            <option value="">Thư viện chung</option>
            <option value="order">Design riêng đơn cá nhân hoá</option>
          </select>
        )}
        <button className="btn secondary">Lọc</button>
      </form>

      <div className="lib">
        <div className="designgrid">
          {rows.length === 0 && <p className="muted">Chưa có design nào.</p>}
          {rows.map((d) => {
            const f = d.files.find((x) => x.position === "FRONT") ?? d.files[0];
            const st = DESIGN_STATUS_LABEL[d.status];
            return (
              <Link key={d.id} href={`/designs/${d.id}`} className={`dcard${d.id === sp.new ? " justnew" : ""}`}>
                <div className="dprev">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {f?.previewPath ? <img src={fileUrl(f.previewPath)} alt="" loading="lazy" /> : <span className="muted">Không có ảnh</span>}
                </div>
                <div className="dbody">
                  <strong>
                    #{d.code} {d.title}
                  </strong>
                  <div className="row" style={{ gap: 6 }}>
                    {d.files.length > 0 && <span className="pospill">{positionsLabel(d.files)}</span>}
                    <span className="muted small">{d.items.length} Item ID</span>
                  </div>
                  {d.status !== "ACTIVE" && <span className={`badge ${st.tone}`}>{st.text}</span>}
                  {d.files.some((f) => ((f.checks as { warnings?: string[] } | null)?.warnings ?? []).length > 0) && (
                    <span className="badge warn">Có cảnh báo file</span>
                  )}
                </div>
              </Link>
            );
          })}
        </div>

        <div className="form" style={{ alignSelf: "start" }}>
        <section className="card">
          <h2>Thêm design</h2>
          {!canEditDesigns(user.role) && (
            <p className="muted" style={{ marginTop: 0 }}>
              Design bạn tải lên sẽ nằm ở tab “Chờ kiểm tra” cho tới khi fulfill duyệt.
            </p>
          )}
          <DesignUpload mode="new" stayLibrary />
        </section>
        {(user.role === "ADMIN" || user.role === "SUBADMIN") && (
          <section className="card">
            <h2>Cài đặt ghép design</h2>
            <form action={saveMatchSettings} className="form">
              <p className="muted" style={{ margin: 0 }}>
                Đơn mới: trùng Item ID là khớp chắc chắn. Còn lại web gợi ý (cần xác nhận) khi đạt một trong các mốc sau.
              </p>
              <label>
                Tiêu đề giống từ (%)
                <input name="titleStrong" type="number" min={1} max={100} defaultValue={matchCfg.titleStrong} />
              </label>
              <label>
                Hoặc tiêu đề giống từ (%) và ảnh eBay giống
                <input name="titleWeak" type="number" min={1} max={100} defaultValue={matchCfg.titleWeak} />
              </label>
              <label>
                Ảnh eBay giống từ (%) (so với đơn đã có design)
                <input name="image" type="number" min={1} max={100} defaultValue={matchCfg.image} />
              </label>
              <button className="btn secondary">Lưu và ghép lại đơn đang chờ</button>
            </form>
          </section>
        )}
        </div>
      </div>

      {pages > 1 && (
        <div className="row">
          {page > 1 && (
            <Link className="btn small secondary" href={link(page - 1)}>
              Trước
            </Link>
          )}
          <span className="muted">
            Trang {page}/{pages}
          </span>
          {page < pages && (
            <Link className="btn small secondary" href={link(page + 1)}>
              Sau
            </Link>
          )}
        </div>
      )}
    </>
  );
}
