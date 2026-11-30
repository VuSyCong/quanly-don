import Link from "next/link";
import { originalUrl } from "@/lib/filecache";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { allowedAccountIds, requireUser } from "@/lib/auth";
import { DESIGN_EDITORS, matchScoreLabel, candidateInfo } from "@/lib/designs";
import { PRE_PRODUCTION } from "@/lib/matching";
import { POSITIONS, fileUrl, type DesignChecks } from "@/lib/storage";
import { colorHex } from "@/lib/colors";
import { ReviewDeck, type Card } from "./ReviewDeck";

export default async function ReviewPage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const user = await requireUser(DESIGN_EDITORS);
  const mode = (await searchParams).mode === "design" ? "design" : "match";
  const allowed = await allowedAccountIds(user);
  const { orders, orderItems, designs } = schema;
  const cards: Card[] = [];

  if (mode === "match") {
    // Gom các sản phẩm "có thể khớp" theo Item ID + design gợi ý: xác nhận 1 lần áp dụng cho cả nhóm
    const items = await db
      .select({
        id: orderItems.id,
        itemId: orderItems.itemId,
        title: orderItems.title,
        imageUrl: orderItems.imageUrl,
        color: orderItems.color,
        score: orderItems.matchScore,
        imgScore: orderItems.matchImageScore,
        designId: orderItems.designId,
        candidates: orderItems.matchCandidates,
        ebayOrderId: orders.ebayOrderId,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(
        and(
          eq(orderItems.matchType, "POSSIBLE"),
          inArray(orders.status, PRE_PRODUCTION),
          eq(orders.personalized, false),
          ...(allowed ? [allowed.length ? inArray(orders.accountId, allowed) : sql`false`] : []),
        ),
      )
      .orderBy(asc(orders.shipByAt));
    const groups = new Map<string, typeof items>();
    for (const it of items) {
      const k = `${it.itemId}|${it.designId}`;
      groups.set(k, [...(groups.get(k) ?? []), it]);
    }
    const designIds = [...new Set(items.map((i) => i.designId).filter(Boolean))] as string[];
    const ds = designIds.length
      ? await db.query.designs.findMany({ where: inArray(designs.id, designIds), with: { files: true } })
      : [];
    const cand = await candidateInfo(items.flatMap((i) => i.candidates ?? []));
    for (const g of groups.values()) {
      const it = g[0];
      const d = ds.find((x) => x.id === it.designId);
      if (!d) continue;
      cards.push({
        key: `${it.itemId}|${d.id}`,
        kind: "match",
        orderItemId: it.id,
        itemId: it.itemId,
        designId: d.id,
        title: it.title,
        imageUrl: it.imageUrl,
        subtitle: `Item ${it.itemId} · ${g.length} đơn (${g.map((x) => x.ebayOrderId).slice(0, 3).join(", ")}${g.length > 3 ? "…" : ""}) · ${matchScoreLabel(it.score, it.imgScore)}`,
        designTitle: `#${d.code} ${d.title}`,
        files: d.files.map((f) => ({
          label: POSITIONS[f.position] ?? f.position,
          preview: f.previewPath ? fileUrl(f.previewPath) : null,
          full: originalUrl(f),
          warnings: [],
        })),
        shirtColor: it.color,
        shirtHex: colorHex(it.color),
        candidates: (it.candidates ?? []).map((id) => cand.get(id)).filter((x) => !!x),
        notes: [],
      });
    }
  } else {
    const ds = await db.query.designs.findMany({
      where: eq(designs.status, "CHECKING"),
      orderBy: [asc(designs.createdAt)],
      with: { files: true, creator: { columns: { name: true } } },
    });
    // Design chưa có file (đang chờ tải lại) thì chưa đưa vào duyệt
    for (const d of ds.filter((x) => x.files.length > 0)) {
      const used = await db
        .select({ ebayOrderId: orders.ebayOrderId, text: orders.personalizationText, color: orderItems.color, imageUrl: orderItems.imageUrl, title: orderItems.title })
        .from(orderItems)
        .innerJoin(orders, eq(orders.id, orderItems.orderId))
        .where(eq(orderItems.designId, d.id))
        .limit(10);
      const color = used.find((u) => u.color)?.color ?? null;
      cards.push({
        key: d.id,
        kind: "design",
        designId: d.id,
        title: d.title,
        imageUrl: used[0]?.imageUrl ?? null,
        subtitle: `#${d.code} · tải lên bởi ${d.creator?.name ?? "—"}${used.length ? ` · dùng cho ${used.length} đơn` : ""}`,
        designTitle: `#${d.code} ${d.title}`,
        files: d.files.map((f) => ({
          label: POSITIONS[f.position] ?? f.position,
          preview: f.previewPath ? fileUrl(f.previewPath) : null,
          full: originalUrl(f),
          warnings: (f.checks as DesignChecks | null)?.warnings ?? [],
        })),
        shirtColor: color,
        shirtHex: colorHex(color),
        notes: used.filter((u) => u.text).map((u) => `Đơn ${u.ebayOrderId} yêu cầu in: ${u.text}`),
      });
    }
  }

  return (
    <>
      <header>
        <h1>Duyệt lướt</h1>
        <nav className="tabs" style={{ marginTop: 8 }}>
          <Link href="/review?mode=match" className={mode === "match" ? "on" : ""}>
            Xác nhận design gợi ý
          </Link>
          <Link href="/review?mode=design" className={mode === "design" ? "on" : ""}>
            Kiểm tra design mới
          </Link>
        </nav>
      </header>
      {cards.length === 0 ? (
        <div className="notice good">Không còn gì cần duyệt ở mục này.</div>
      ) : (
        <ReviewDeck cards={cards} mode={mode} />
      )}
    </>
  );
}
