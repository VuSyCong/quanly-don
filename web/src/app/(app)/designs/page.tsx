import Link from "next/link";
import { and, count, desc, eq, exists, ilike, isNull, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { DESIGN_EDITORS, DESIGN_STATUS_LABEL } from "@/lib/designs";
import { fileUrl } from "@/lib/storage";
import { DesignUpload } from "@/components/DesignUpload";

const PAGE_SIZE = 48;

export default async function DesignsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; scope?: string; page?: string }>;
}) {
  await requireUser(DESIGN_EDITORS);
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const { designs, designItems } = schema;

  const conds: SQL[] = [];
  // Mặc định chỉ xem thư viện chung; "order" = design riêng của đơn cá nhân hoá
  conds.push(sp.scope === "order" ? sql`${designs.forOrderId} is not null` : isNull(designs.forOrderId));
  if (sp.status && sp.status in DESIGN_STATUS_LABEL) conds.push(sql`${designs.status} = ${sp.status}`);
  else conds.push(sql`${designs.status} <> 'ARCHIVED'`);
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
  const link = (p: number) => `/designs?${new URLSearchParams({ ...sp, page: String(p) } as Record<string, string>)}`;

  return (
    <>
      <header>
        <h1>Thư viện design</h1>
        <p className="muted">
          {total} design. Đơn mới tự ghép theo Item ID (chắc chắn) hoặc theo tiêu đề giống trên 30% (cần xác nhận).
        </p>
      </header>

      <form className="row" method="get">
        <input name="q" defaultValue={sp.q} placeholder="Tên, mã #, Item ID…" style={{ width: 260 }} />
        <select name="scope" defaultValue={sp.scope ?? ""}>
          <option value="">Thư viện chung</option>
          <option value="order">Design riêng đơn cá nhân hoá</option>
        </select>
        <select name="status" defaultValue={sp.status ?? ""}>
          <option value="">Đang dùng + chờ kiểm tra</option>
          {Object.entries(DESIGN_STATUS_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v.text}
            </option>
          ))}
        </select>
        <button className="btn secondary">Lọc</button>
      </form>

      <div className="lib">
        <div className="designgrid">
          {rows.length === 0 && <p className="muted">Chưa có design nào.</p>}
          {rows.map((d) => {
            const f = d.files.find((x) => x.position === "FRONT") ?? d.files[0];
            const st = DESIGN_STATUS_LABEL[d.status];
            return (
              <Link key={d.id} href={`/designs/${d.id}`} className="dcard">
                <div className="dprev">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {f?.previewPath ? <img src={fileUrl(f.previewPath)} alt="" loading="lazy" /> : <span className="muted">Không có ảnh</span>}
                </div>
                <div className="dbody">
                  <strong>
                    #{d.code} {d.title}
                  </strong>
                  <div className="muted">
                    {d.files.length} file · {d.items.length} Item ID
                  </div>
                  {d.status !== "ACTIVE" && <span className={`badge ${st.tone}`}>{st.text}</span>}
                </div>
              </Link>
            );
          })}
        </div>

        <section className="card" style={{ alignSelf: "start" }}>
          <h2>Thêm design</h2>
          <DesignUpload mode="new" openAfter />
        </section>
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
