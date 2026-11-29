import { desc, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { allowedAccountIds, getCurrentUser } from "@/lib/auth";
import { canEditDesigns } from "@/lib/designs";
import { STATUS_LABEL } from "@/lib/format";

/** Xuất các đơn đã chọn ra file CSV (mở được bằng Excel, giữ dấu tiếng Việt). */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user || !canEditDesigns(user.role)) return new Response("Không có quyền", { status: 403 });
  const form = await req.formData();
  const ids = [...new Set(form.getAll("ids").map(String))].slice(0, 2000);
  const allowed = await allowedAccountIds(user);
  const rows = ids.length
    ? await db.query.orders.findMany({
        where: inArray(schema.orders.id, ids),
        orderBy: [desc(schema.orders.createdAt)],
        with: {
          account: { columns: { name: true } },
          items: { with: { productType: { columns: { name: true } }, design: { columns: { code: true } } } },
          fulfillments: true,
        },
      })
    : [];
  const head = [
    "Mã đơn eBay", "Acc", "Trạng thái", "Hạn ship", "Item ID", "Sản phẩm", "Phôi", "Màu", "Size", "SL", "Design",
    "Người nhận", "Địa chỉ 1", "Địa chỉ 2", "Thành phố", "Bang", "Mã bưu điện", "Nước", "Điện thoại",
    "Doanh thu", "Đơn Printify", "Giá vốn", "Tracking", "Hãng ship", "Nội dung cá nhân hoá",
  ];
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [head.map(esc).join(",")];
  for (const o of rows) {
    if (allowed && !allowed.includes(o.accountId)) continue;
    const f = o.fulfillments.find((x) => x.active && x.externalId && x.kind === "ORIGINAL");
    const cost = f && f.costProduction !== null ? ((f.costProduction ?? 0) + (f.costShipping ?? 0) + (f.costTax ?? 0)) / 100 : "";
    for (const it of o.items) {
      lines.push(
        [
          o.ebayOrderId, o.account.name, STATUS_LABEL[o.status]?.text ?? o.status, o.shipBy, it.itemId, it.title,
          it.productType?.name, it.color, it.size, it.quantity, it.design ? `#${it.design.code}` : "",
          o.shipName, o.address1, o.address2, o.city, o.state, o.postalCode, o.country, o.phone,
          o.earnings, f?.externalId, cost, f?.trackingNumber, f?.carrier, o.personalizationText,
        ]
          .map(esc)
          .join(","),
      );
    }
  }
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
  return new Response("﻿" + lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="don-hang-${stamp}.csv"`,
    },
  });
}
