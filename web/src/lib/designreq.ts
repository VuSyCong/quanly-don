// Gửi yêu cầu làm design sang PinkDesign, nhận design về để fulfill kiểm tra, báo lại kết quả kiểm tra.
import { and, eq, inArray, isNotNull, notInArray } from "drizzle-orm";
import { db, schema } from "./db";
import { logActivity } from "./auth";
import { commentTask, createTask, getTask, PinkError, setTaskStatus, type PinkTask } from "./pink";
import { getPinkSettings, savePinkSettings } from "./settings";
import { fetchDesignFromLink } from "./remote";
import { removeUpload, saveDesignFile } from "./storage";
import { setDesignItemIds } from "./designs";
import { matchOrder } from "./matching";

const { orders, orderItems, designRequests, designs, designFiles } = schema;
const OPEN = ["draft", "new", "todo", "doing", "pink_check", "inreview", "needfix"];
const DESIGN_STAGE = ["NEW", "NO_DESIGN", "DESIGNING"] as const;

function bigImage(url: string | null) {
  return url ? url.replace(/s-l\d+(\.\w+)/, "s-l1600$1") : null;
}

export type SendResult = { orderId: string; ebayOrderId: string; ok: boolean; message: string };

/** Fulfill bấm "Gửi PinkDesign": tạo task cho các sản phẩm còn thiếu design. Cùng Item ID chỉ tạo 1 task. */
export async function sendToPink(orderIds: string[], userId: string): Promise<SendResult[]> {
  const s = await getPinkSettings();
  const results: SendResult[] = [];
  const rows = await db.query.orders.findMany({
    where: inArray(orders.id, orderIds),
    with: { items: { with: { design: { columns: { status: true } }, designRequest: true } } },
  });
  if (!s.token || !s.boardId) {
    return rows.map((o) => ({ orderId: o.id, ebayOrderId: o.ebayOrderId, ok: false, message: "Chưa kết nối PinkDesign hoặc chưa chọn board (Admin → Kết nối PinkDesign)." }));
  }

  for (const o of rows) {
    const base = { orderId: o.id, ebayOrderId: o.ebayOrderId };
    if (!DESIGN_STAGE.includes(o.status as (typeof DESIGN_STAGE)[number])) {
      results.push({ ...base, ok: false, message: "Đơn không ở bước cần design." });
      continue;
    }
    const need = o.items.filter((it) => {
      if (it.designRequest && OPEN.includes(it.designRequest.status ?? "new") && !it.designRequest.error) return false;
      const good = it.designId && (it.design?.status === "ACTIVE" || it.design?.status === "CHECKING");
      return o.personalized ? !(good && it.matchType === "ORDER") : !(good && ["EXACT", "CONFIRMED", "ORDER"].includes(it.matchType));
    });
    if (!need.length) {
      results.push({ ...base, ok: false, message: "Đơn đã có design hoặc đã gửi PinkDesign rồi." });
      continue;
    }
    const sent: string[] = [];
    try {
      for (const it of need) {
        // Cùng Item ID (không cá nhân hoá) đang có task mở → dùng chung, không tạo thêm
        if (!o.personalized) {
          const open = await db.query.designRequests.findFirst({
            where: and(eq(designRequests.itemId, it.itemId), eq(designRequests.personalized, false), inArray(designRequests.status, OPEN)),
          });
          if (open) {
            await db.update(orderItems).set({ designRequestId: open.id }).where(eq(orderItems.id, it.id));
            sent.push(`dùng chung task ${open.refId}`);
            continue;
          }
        }
        const designType = o.personalized ? "RE_DESIGN" : "CLONE";
        const lines = [
          `Item ID: ${it.itemId}`,
          it.variation ? `Biến thể: ${it.variation}` : "",
          it.color ? `Màu áo: ${it.color}` : "",
          o.personalized && o.personalizationText ? `NỘI DUNG KHÁCH YÊU CẦU IN: ${o.personalizationText}` : "",
          o.buyerNote ? `Ghi chú của khách: ${o.buyerNote}` : "",
          `Đơn eBay: ${o.ebayOrderId}`,
        ].filter(Boolean);
        const img = bigImage(it.imageUrl);
        const body = {
          title: (o.personalized ? `${o.ebayOrderId} – ${it.title}` : it.title).slice(0, 250),
          description: lines.join("\n"),
          board_id: s.boardId,
          ...(s.productType ? { product_type: s.productType } : {}),
          design_type: designType,
          qty: 1,
          ...(img ? { images: [img] } : {}),
        };
        const res = await createTask(body);
        const [req] = await db
          .insert(designRequests)
          .values({
            supplier: "PINK",
            refId: res.ref_id,
            status: "new",
            itemId: it.itemId,
            title: it.title,
            designType,
            personalized: o.personalized,
            forOrderId: o.personalized ? o.id : null,
            createdBy: userId,
            raw: { request: body },
          })
          .returning();
        await db.update(orderItems).set({ designRequestId: req.id }).where(eq(orderItems.id, it.id));
        sent.push(`task ${res.ref_id}`);
        await logActivity(userId, "pink_create_task", o.id, { refId: res.ref_id, itemId: it.itemId });
      }
      await db.update(orders).set({ status: "DESIGNING" }).where(eq(orders.id, o.id));
      results.push({ ...base, ok: true, message: `Đã gửi PinkDesign (${sent.join(", ")}).` });
    } catch (e) {
      const msg = e instanceof PinkError ? e.message : `Lỗi kết nối PinkDesign: ${(e as Error).message}`;
      results.push({ ...base, ok: false, message: sent.length ? `Gửi được một phần (${sent.join(", ")}). ${msg}` : msg });
    }
  }
  return results;
}

/** Lấy danh sách link file design từ task (ưu tiên design_files, sau đó link trong ô "Design Urls"). */
function fileLinks(t: PinkTask) {
  const list = [...(t.design_files ?? [])];
  if (!list.length && t.designs) list.push(...(t.designs.match(/https?:\/\/[^\s,;"']+/g) ?? []));
  return [...new Set(list.filter(Boolean))];
}

function positionFor(name: string, i: number) {
  if (/back|sau|mat-?sau/i.test(name)) return "BACK";
  if (/sleeve|tay/i.test(name)) return "OTHER";
  return i === 0 ? "FRONT" : i === 1 ? "BACK" : "OTHER";
}

async function downloadAll(designId: string, links: string[]) {
  const rows = [];
  for (let i = 0; i < links.length; i++) {
    const f = await fetchDesignFromLink(links[i]);
    rows.push(await saveDesignFile(designId, f, positionFor(f.name, i)));
  }
  return rows;
}

/** Cập nhật từ PinkDesign (webhook hoặc đồng bộ): lưu trạng thái, phí; có file thì tạo design "Chờ kiểm tra". */
export async function applyPinkTask(t: PinkTask) {
  if (!t?.ref_id) return;
  const req = await db.query.designRequests.findFirst({ where: eq(designRequests.refId, t.ref_id) });
  if (!req) return;
  const amount = t.amount ?? t.pink;
  await db
    .update(designRequests)
    .set({
      status: t.task_status ?? req.status,
      taskId: t.task_id ?? req.taskId,
      amount: amount !== undefined && amount !== null && amount !== "" ? Number(amount).toFixed(2) : req.amount,
      lastSyncAt: new Date(),
      raw: { ...((req.raw as object) ?? {}), last: t },
    })
    .where(eq(designRequests.id, req.id));

  const links = fileLinks(t);
  if (!["inreview", "done"].includes(t.task_status ?? "") || !links.length) return;
  const prevLinks = ((req.raw as { files?: string[] } | null)?.files ?? []).join("|");

  try {
    if (!req.designId) {
      const [d] = await db
        .insert(designs)
        .values({
          title: req.title.slice(0, 300),
          note: `PinkDesign ${req.refId}`,
          status: "CHECKING",
          forOrderId: req.personalized ? req.forOrderId : null,
        })
        .returning();
      for (const row of await downloadAll(d.id, links)) await db.insert(designFiles).values(row);
      if (!req.personalized && req.itemId) await setDesignItemIds(d.id, [req.itemId]);
      await db
        .update(designRequests)
        .set({ designId: d.id, error: null, raw: { ...((req.raw as object) ?? {}), last: t, files: links } })
        .where(eq(designRequests.id, req.id));
      // Gắn design vào mọi sản phẩm đang chờ yêu cầu này
      const items = await db.select().from(orderItems).where(eq(orderItems.designRequestId, req.id));
      for (const it of items) {
        await db
          .update(orderItems)
          .set({ designId: d.id, matchType: req.personalized ? "ORDER" : "CONFIRMED", matchScore: 100 })
          .where(eq(orderItems.id, it.id));
        await matchOrder(it.orderId);
      }
      await logActivity(null, "pink_design_received", d.id, { refId: req.refId });
    } else if (links.join("|") !== prevLinks) {
      // Bản sửa sau khi trả lại: thay file, chờ kiểm tra lại
      const d = await db.query.designs.findFirst({ where: eq(designs.id, req.designId), with: { files: true } });
      if (!d) return;
      const fresh = await downloadAll(d.id, links);
      for (const f of d.files) {
        await removeUpload(f.storagePath);
        await removeUpload(f.previewPath);
      }
      await db.delete(designFiles).where(eq(designFiles.designId, d.id));
      for (const row of fresh) await db.insert(designFiles).values(row);
      await db.update(designs).set({ status: "CHECKING", rejectReason: null }).where(eq(designs.id, d.id));
      await db
        .update(designRequests)
        .set({ error: null, raw: { ...((req.raw as object) ?? {}), last: t, files: links } })
        .where(eq(designRequests.id, req.id));
      const items = await db.select({ orderId: orderItems.orderId }).from(orderItems).where(eq(orderItems.designId, d.id));
      for (const it of items) await matchOrder(it.orderId);
      await logActivity(null, "pink_design_revised", d.id, { refId: req.refId });
    }
  } catch (e) {
    await db.update(designRequests).set({ error: `Tải file design lỗi: ${(e as Error).message}` }).where(eq(designRequests.id, req.id));
  }
}

/** Fulfill kiểm tra xong design đến từ PinkDesign → báo lại: Đạt = done, Không đạt = needfix + lý do. */
export async function reportReview(designId: string, approved: boolean, reason?: string) {
  const req = await db.query.designRequests.findFirst({ where: and(eq(designRequests.designId, designId), isNotNull(designRequests.refId)) });
  if (!req?.refId) return;
  try {
    if (approved) {
      await setTaskStatus(req.refId, "done");
    } else {
      await setTaskStatus(req.refId, "needfix");
      if (reason) await commentTask(req.refId, `Cần sửa: ${reason}`);
    }
    await db.update(designRequests).set({ status: approved ? "done" : "needfix", error: null }).where(eq(designRequests.id, req.id));
  } catch (e) {
    await db
      .update(designRequests)
      .set({ error: `Báo kết quả kiểm tra sang PinkDesign lỗi: ${(e as Error).message}` })
      .where(eq(designRequests.id, req.id));
  }
}

/** Đồng bộ dự phòng (nếu lỡ webhook): hỏi trạng thái các task chưa xong. */
export async function syncPink(source: string) {
  const s = await getPinkSettings();
  if (!s.token) return { ok: 0, fail: 0, result: "Chưa kết nối PinkDesign" };
  const rows = await db
    .select({ refId: designRequests.refId })
    .from(designRequests)
    .where(and(isNotNull(designRequests.refId), notInArray(designRequests.status, ["done", "archived"])));
  let ok = 0;
  let fail = 0;
  for (const r of rows) {
    try {
      await applyPinkTask(await getTask(r.refId!));
      ok++;
    } catch (e) {
      fail++;
      await db.update(designRequests).set({ error: (e as Error).message, lastSyncAt: new Date() }).where(eq(designRequests.refId, r.refId!));
    }
  }
  const result = `${source}: cập nhật ${ok} task${fail ? `, lỗi ${fail}` : ""}`;
  await savePinkSettings({ lastSyncAt: new Date().toISOString(), lastSyncResult: result });
  return { ok, fail, result };
}
