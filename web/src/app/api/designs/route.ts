import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getCurrentUser, logActivity } from "@/lib/auth";
import { canEditDesigns, canUploadDesigns, orderItemForUser, parseItemIds, setDesignItemIds } from "@/lib/designs";
import { checkFile, saveDesignFile } from "@/lib/storage";
import { LinkError, collectFiles } from "@/lib/remote";
import { matchOrder, rematchOpenOrders } from "@/lib/matching";

const { designs, designFiles, orderItems } = schema;

/**
 * Tải design mới lên thư viện.
 * Form: title, note, itemIds, orderItemId (khi tải từ trang đơn), files[] + positions[].
 * Đơn cá nhân hoá: design gắn riêng cho đơn đó, không vào thư viện chung.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user || !canUploadDesigns(user.role)) return Response.json({ error: "Không có quyền." }, { status: 403 });
  const form = await req.formData().catch(() => null);
  if (!form) return Response.json({ error: "Dữ liệu tải lên không hợp lệ." }, { status: 400 });
  // Fulfill/admin tải lên là dùng ngay; designer tải lên phải chờ kiểm tra
  const needsCheck = !canEditDesigns(user.role) || String(form.get("needsCheck") ?? "") === "1";

  let files: File[];
  let positions: string[];
  try {
    ({ files, positions } = await collectFiles(form!));
  } catch (e) {
    return Response.json({ error: e instanceof LinkError ? e.message : "Không đọc được file." }, { status: 400 });
  }
  if (!files.length) return Response.json({ error: "Chọn ít nhất 1 file design hoặc dán link." }, { status: 400 });
  for (const f of files) {
    const err = checkFile(f);
    if (err) return Response.json({ error: err }, { status: 400 });
  }

  const orderItemId = String(form.get("orderItemId") ?? "");
  const item = orderItemId ? await orderItemForUser(user, orderItemId) : null;
  if (orderItemId && !item) return Response.json({ error: "Không tìm thấy sản phẩm trong đơn." }, { status: 404 });
  const forOrder = !!item && (item.order.personalized || item.split);

  const title = String(form.get("title") ?? "").trim() || item?.title || "";
  if (!title) return Response.json({ error: "Nhập tên design." }, { status: 400 });
  const itemIds = parseItemIds(String(form.get("itemIds") ?? ""));
  if (item && !forOrder && !itemIds.includes(item.itemId)) itemIds.push(item.itemId);

  const [design] = await db
    .insert(designs)
    .values({
      title: title.slice(0, 300),
      note: String(form.get("note") ?? "").trim() || null,
      status: needsCheck ? "CHECKING" : "ACTIVE",
      forOrderId: forOrder ? item!.orderId : null,
      createdBy: user.id,
      checkedBy: needsCheck ? null : user.id,
      checkedAt: needsCheck ? null : new Date(),
    })
    .returning();

  for (let i = 0; i < files.length; i++) {
    const saved = await saveDesignFile(design.id, files[i], positions[i] ?? (i === 0 ? "FRONT" : "BACK"));
    await db.insert(designFiles).values(saved);
  }
  if (!forOrder) await setDesignItemIds(design.id, itemIds);

  if (item) {
    await db
      .update(orderItems)
      .set({ designId: design.id, matchType: forOrder ? "ORDER" : "CONFIRMED", matchScore: 100 })
      .where(eq(orderItems.id, item.id));
    await matchOrder(item.orderId);
  }
  if (!forOrder && !needsCheck) await rematchOpenOrders();
  await logActivity(user.id, "design_create", design.id, { title, files: files.length, itemIds, orderItemId });
  return Response.json({ ok: true, id: design.id, code: design.code, checking: needsCheck });
}
