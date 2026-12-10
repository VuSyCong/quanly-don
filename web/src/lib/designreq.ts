// Gửi yêu cầu làm design sang PinkDesign, nhận design về để fulfill kiểm tra, báo lại kết quả kiểm tra.
import { and, eq, inArray, isNotNull, isNull, lt, notInArray, or, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { logActivity } from "./auth";
import { publicFileUrl } from "./pubfile";
import { commentTask, createTask, getTask, PinkError, setTaskStatus, type PinkTask } from "./pink";
import { driveFingerprint } from "./drivefolder";
import { getPinkSettings, getSetting, pinkSize, savePinkSettings, setSetting } from "./settings";
import { fetchDesignFromLink } from "./remote";
import { driveFolderId, listDesignFiles, positionFromName } from "./drivefolder";
import sharp from "sharp";
import { removeUpload, resolveUpload, saveDesignFile } from "./storage";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setDesignItemIds } from "./designs";
import { matchOrder } from "./matching";

const { orders, orderItems, designRequests, designs, designFiles } = schema;
// Trạng thái task Pink đã kết thúc. Mọi trạng thái khác (kể cả trạng thái mới Pink thêm sau) coi là đang mở.
export const PINK_CLOSED = ["done", "archived", "cancelled"];
const isOpen = (st: string | null) => !PINK_CLOSED.includes(st ?? "new");
const DESIGN_STAGE = ["NEW", "NO_DESIGN", "DESIGNING"] as const;

function bigImage(url: string | null) {
  return url ? url.replace(/s-l\d+(\.\w+)/, "s-l1600$1") : null;
}

export type SendResult = { orderId: string; ebayOrderId: string; ok: boolean; message: string; skipped?: boolean };

/** Fulfill bấm "Gửi PinkDesign": tạo task cho các sản phẩm còn thiếu design. Cùng Item ID chỉ tạo 1 task. */
/** skipSuggested: bỏ qua đơn đang có design gợi ý (chờ xác nhận) — dùng khi gửi hàng loạt để không gửi nhầm. */
export async function sendToPink(orderIds: string[], userId: string, opts?: { skipSuggested?: boolean }): Promise<SendResult[]> {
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
    if (opts?.skipSuggested && o.items.some((it) => it.matchType === "POSSIBLE" || (it.matchCandidates?.length ?? 0) > 0)) {
      results.push({ ...base, ok: false, skipped: true, message: "Bỏ qua: đơn đang có design gợi ý — xác nhận hoặc bấm “Không phải mẫu này” trước." });
      continue;
    }
    const need = o.items.filter((it) => {
      if (it.designRequest && isOpen(it.designRequest.status) && !it.designRequest.error) return false;
      const good = it.designId && (it.design?.status === "ACTIVE" || it.design?.status === "CHECKING");
      return o.personalized || it.split ? !(good && it.matchType === "ORDER") : !(good && ["EXACT", "CONFIRMED", "ORDER"].includes(it.matchType));
    });
    if (!need.length) {
      results.push({ ...base, ok: false, message: "Đơn đã có design hoặc đã gửi PinkDesign rồi." });
      continue;
    }
    const sent: string[] = [];
    try {
      for (const it of need) {
        // Đơn cá nhân hoá hoặc dòng đã tách: design riêng cho đơn
        const per = o.personalized || it.split;
        // Cùng Item ID (không cá nhân hoá) đang có task mở → dùng chung, không tạo thêm
        if (!per) {
          const open = await db.query.designRequests.findFirst({
            where: and(eq(designRequests.itemId, it.itemId), eq(designRequests.personalized, false), or(isNull(designRequests.status), notInArray(designRequests.status, PINK_CLOSED))),
          });
          if (open) {
            await db.update(orderItems).set({ designRequestId: open.id }).where(eq(orderItems.id, it.id));
            sent.push(`dùng chung task ${open.refId}`);
            continue;
          }
        }
        // Mọi loại đơn đều gửi CLONE (làm theo ảnh mẫu eBay)
        const designType = "CLONE";
        // Mô tả chỉ gồm: Item ID, màu áo, ghi chú của khách (đơn thường)
        const lines = [
          `Item ID: ${it.itemId}`,
          it.color ? `Màu áo: ${it.color}` : "",
          !per && o.buyerNote ? `Ghi chú của khách: ${o.buyerNote}` : "",
          `Khổ design: ${pinkSize(s).w} x ${pinkSize(s).h} px`,
        ].filter(Boolean);
        const img = bigImage(it.imageUrl);
        const body = {
          title: (per ? `${o.ebayOrderId} – ${it.title}${it.split ? ` (${it.color ?? ""} ${it.size ?? ""} ×${it.quantity})` : ""}` : it.title).slice(0, 250),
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
            personalized: per,
            forOrderId: per ? o.id : null,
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

/**
 * Tải toàn bộ file design từ các link (link file, hoặc link thư mục Drive → lấy các file ảnh bên trong).
 * Vị trí in đoán theo tên file; file không đoán được lần lượt nhận Mặt trước, Mặt sau, Khác.
 * Lỗi bất kỳ → ném lỗi, chưa ghi gì.
 */
async function downloadAll(designId: string, links: string[]) {
  const jobs: { url: string; name?: string }[] = [];
  for (const link of links) {
    const folder = driveFolderId(link);
    if (folder) for (const e of await listDesignFiles(folder)) jobs.push({ url: `https://drive.google.com/file/d/${e.id}/view`, name: e.name });
    else jobs.push({ url: link });
  }
  const got: { file: File; name: string; width: number }[] = [];
  for (const j of jobs) {
    const file = await fetchDesignFromLink(j.url);
    const meta = await sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: false }).metadata().catch(() => null);
    got.push({ file, name: j.name ?? file.name, width: meta?.width ?? 0 });
  }
  // Có file in thật (≥ 1500px) thì bỏ các ảnh nhỏ (ảnh xem trước)
  const files = got.some((g) => g.width >= 1500) ? got.filter((g) => g.width >= 1500 || !g.width) : got;
  const used = new Set<string>();
  const pos: (string | null)[] = files.map((f) => {
    const p = positionFromName(f.name);
    if (p && !used.has(p)) {
      used.add(p);
      return p;
    }
    return null;
  });
  const free = ["FRONT", "BACK", "SLEEVE_L", "SLEEVE_R"].filter((p) => !used.has(p));
  const rows = [];
  for (let i = 0; i < files.length; i++) rows.push(await saveDesignFile(designId, files[i].file, pos[i] ?? free.shift() ?? "OTHER"));
  return rows;
}

/** Dấu vân tay nội dung một bộ file (để biết bản sửa có thật sự khác bản cũ không). */
async function filesHash(paths: string[]): Promise<string | null> {
  try {
    const h = createHash("sha1");
    for (const p of [...paths].sort()) {
      const abs = resolveUpload(p);
      if (!abs) return null;
      h.update(createHash("sha1").update(await readFile(abs)).digest("hex"));
    }
    return paths.length ? h.digest("hex") : null;
  } catch {
    return null;
  }
}

/** Cập nhật từ PinkDesign (webhook hoặc đồng bộ): lưu trạng thái, phí; có file thì tạo design "Chờ kiểm tra". */
export async function applyPinkTask(t: PinkTask) {
  if (!t?.ref_id) return;
  const req = await db.query.designRequests.findFirst({ where: eq(designRequests.refId, t.ref_id) });
  if (!req) return;
  const reportErr = !!req.error?.startsWith("Báo kết quả kiểm tra");
  const amount = t.amount ?? t.pink;
  await db
    .update(designRequests)
    .set({
      status: t.task_status ?? req.status,
      // Nhận tin từ Pink thành công → lỗi cũ (mạng, báo kết quả, tải file lần trước) không còn ý nghĩa.
      // Nếu lần này tải file lỗi thì bên dưới sẽ ghi lỗi mới.
      // Riêng lỗi "báo kết quả kiểm tra" (Pink chưa nhận được Không đạt) thì giữ tới khi task done, để design không tự bật về Chờ kiểm tra.
      // Pink đã ở needfix = Pink đã nhận "Không đạt" (kể cả khi lần báo trước bị lỗi) → bỏ lỗi đó.
      error: reportErr && t.task_status !== "done" && t.task_status !== "needfix" ? req.error : null,
      taskId: t.task_id ?? req.taskId,
      amount: amount !== undefined && amount !== null && amount !== "" ? Number(amount).toFixed(2) : req.amount,
      lastSyncAt: new Date(),
      raw: { ...((req.raw as object) ?? {}), last: t },
    })
    .where(eq(designRequests.id, req.id));

  const links = fileLinks(t);
  if (!["inreview", "done"].includes(t.task_status ?? "") || !links.length) return;
  const prevLinks = ((req.raw as { files?: string[] } | null)?.files ?? []).join("|");
  const existing = req.designId ? await db.query.designs.findFirst({ where: eq(designs.id, req.designId), with: { files: true } }) : null;

  try {
    if (!existing) {
      // Tải file trước, được hết rồi mới tạo design (tránh design rỗng)
      const newId = crypto.randomUUID();
      const rows = await downloadAll(newId, links);
      const [d] = await db
        .insert(designs)
        .values({
          id: newId,
          title: req.title.slice(0, 300),
          note: `PinkDesign ${req.refId}`,
          status: "CHECKING",
          forOrderId: req.personalized ? req.forOrderId : null,
        })
        .returning();
      for (const row of rows) await db.insert(designFiles).values(row);
      if (!req.personalized && req.itemId) await setDesignItemIds(d.id, [req.itemId]);
      await db
        .update(designRequests)
        .set({ designId: d.id, error: null, raw: { ...((req.raw as object) ?? {}), last: t, files: links, fp: await driveFingerprint(links) } })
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
    } else if (links.join("|") !== prevLinks || existing.files.length === 0 || (existing.status === "REJECTED" && (!req.error || reportErr))) {
      // Bản sửa sau khi trả lại (hoặc lần trước tải lỗi): thay file, chờ kiểm tra lại.
      // Design đang Không đạt mà Pink đã chuyển inreview/done = thợ đã sửa, kể cả khi ghi đè lên đúng link cũ.
      // (Lúc trả lại web đặt task về needfix; báo Pink lỗi thì req.error có giá trị nên không bị bật lại.)
      const d = existing;
      const oldHash = await filesHash(d.files.map((f) => f.storagePath));
      const fresh = await downloadAll(d.id, links);
      const same = oldHash !== null && oldHash === (await filesHash(fresh.map((f) => f.storagePath)));
      // Lần báo "Không đạt" sang Pink bị lỗi và file Pink vẫn y bản cũ: có thể Pink chưa nhận được kết quả
      // → giữ Không đạt, bỏ file vừa tải (không bật design về Chờ kiểm tra với đúng bản đã bị trả lại)
      if (reportErr && same && links.join("|") === prevLinks) {
        for (const f of fresh) {
          await removeUpload(f.storagePath);
          await removeUpload(f.previewPath);
        }
        return;
      }
      for (const f of d.files) {
        await removeUpload(f.storagePath);
        await removeUpload(f.previewPath);
      }
      await db.delete(designFiles).where(eq(designFiles.designId, d.id));
      for (const row of fresh) await db.insert(designFiles).values(row);
      await db.update(designs).set({ status: "CHECKING", rejectReason: null }).where(eq(designs.id, d.id));
      await db
        .update(designRequests)
        .set({ error: null, raw: { ...((req.raw as object) ?? {}), last: t, files: links, fp: await driveFingerprint(links) } })
        .where(eq(designRequests.id, req.id));
      const items = await db.select({ orderId: orderItems.orderId }).from(orderItems).where(eq(orderItems.designId, d.id));
      for (const it of items) await matchOrder(it.orderId);
      await logActivity(null, "pink_design_revised", d.id, { refId: req.refId, ...(same ? { sameFiles: true } : {}) });
      if (same)
        await db
          .update(designs)
          .set({ rejectReason: "PinkDesign gửi lại nhưng file giống hệt bản trước (có thể thợ chưa sửa)." })
          .where(eq(designs.id, d.id));
    }
  } catch (e) {
    await db.update(designRequests).set({ error: `Tải file design lỗi: ${(e as Error).message}` }).where(eq(designRequests.id, req.id));
  }
}

/** Fulfill kiểm tra xong design đến từ PinkDesign → báo lại: Đạt = done, Không đạt = needfix + lý do. */
export async function reportReview(designId: string, approved: boolean, reason?: string, shots: string[] = []): Promise<boolean> {
  const req = await db.query.designRequests.findFirst({ where: and(eq(designRequests.designId, designId), isNotNull(designRequests.refId)) });
  if (!req?.refId) return false;
  try {
    if (approved) {
      await setTaskStatus(req.refId, "done");
    } else {
      await setTaskStatus(req.refId, "needfix");
      // Ảnh chụp chỗ lỗi gửi kèm comment (Pink hiện ảnh ngay dưới dòng lý do)
      const atts = shots.map((p) => publicFileUrl(p, 30));
      if (reason || atts.length) await commentTask(req.refId, `Cần sửa: ${reason ?? ""}`.trim(), atts);
    }
    await db.update(designRequests).set({ status: approved ? "done" : "needfix", error: null }).where(eq(designRequests.id, req.id));
    return true;
  } catch (e) {
    await db
      .update(designRequests)
      .set({ error: `Báo kết quả kiểm tra sang PinkDesign lỗi: ${(e as Error).message}` })
      .where(eq(designRequests.id, req.id));
    return false;
  }
}

/** Đồng bộ dự phòng (nếu lỡ webhook): hỏi trạng thái các task chưa xong. */
export async function syncPink(source: string, opts?: { skipRecentMin?: number }) {
  const since = opts?.skipRecentMin ? new Date(Date.now() - opts.skipRecentMin * 60_000) : null;
  const s = await getPinkSettings();
  if (!s.token) return { ok: 0, fail: 0, result: "Chưa kết nối PinkDesign" };
  const rows = await db
    .select({ refId: designRequests.refId })
    .from(designRequests)
    .where(
      and(
        isNotNull(designRequests.refId),
        notInArray(designRequests.status, ["done", "archived", "cancelled"]),
        // Task vừa cập nhật (webhook / lần làm mới trước) thì bỏ qua, trừ task đang lỗi
        since
          ? or(
              isNull(designRequests.lastSyncAt),
              lt(designRequests.lastSyncAt, since),
              isNotNull(designRequests.error),
              // Design đang Không đạt: luôn hỏi lại để nhận bản sửa ngay
              sql`exists (select 1 from designs d where d.id = ${designRequests.designId} and d.status = 'REJECTED')`,
            )
          : undefined,
      ),
    );
  let ok = 0;
  let fail = 0;
  for (const r of rows) {
    try {
      await applyPinkTask(await getTask(r.refId!));
      ok++;
    } catch (e) {
      if (pinkTaskGone(e)) {
        await markPinkCanceled(r.refId!);
        ok++;
        continue;
      }
      fail++;
      await db.update(designRequests).set({ error: (e as Error).message, lastSyncAt: new Date() }).where(eq(designRequests.refId, r.refId!));
    }
  }
  // Thợ thay file sau khi đã nộp (cùng link): tải bản mới cho design đang Chờ kiểm tra
  const re = await recheckPinkFiles().catch((e) => (console.error("recheckPinkFiles", e), 0));
  const result = `${source}: cập nhật ${ok} task${fail ? `, lỗi ${fail}` : ""}${re ? `, tải bản mới ${re} design` : ""}`;
  await savePinkSettings({ lastSyncAt: new Date().toISOString(), lastSyncResult: result });
  return { ok, fail, result };
}


/** Thử tải lại file cho các yêu cầu Pink đã có link nhưng design chưa có file (lần trước lỗi, link thư mục…). */
export async function retryEmptyPink() {
  const s = await getPinkSettings();
  if (!s.token) return 0;
  // Dọn design rỗng do lỗi cũ tạo ra (không gắn với yêu cầu hay đơn nào)
  await db.execute(sql`
    delete from designs d
    where d.note like 'PinkDesign %'
      and not exists (select 1 from design_files f where f.design_id = d.id)
      and not exists (select 1 from design_requests r where r.design_id = d.id)
      and not exists (select 1 from order_items i where i.design_id = d.id)`);
  const rows = await db.execute<{ ref_id: string }>(sql`
    select r.ref_id from design_requests r
    left join designs d on d.id = r.design_id
    where r.ref_id is not null and r.status in ('inreview', 'done', 'needfix')
      and (r.design_id is null or not exists (select 1 from design_files f where f.design_id = d.id))
      and r.created_at > now() - interval '60 days'`);
  let n = 0;
  for (const r of rows) {
    try {
      await applyPinkTask(await getTask(r.ref_id));
      n++;
    } catch (e) {
      if (pinkTaskGone(e)) {
        await markPinkCanceled(r.ref_id);
        continue;
      }
      await db.update(designRequests).set({ error: (e as Error).message }).where(eq(designRequests.refId, r.ref_id));
    }
  }
  return n;
}


/** Pink trả "task not found" (task đã bị xoá/huỷ bên Pink). */
export function pinkTaskGone(e: unknown) {
  return e instanceof PinkError && (e.status === 404 || /not\s*found/i.test(e.message));
}

/**
 * Task Pink đã bị huỷ/xoá: ghi "Pink đã huỷ task", ngừng đồng bộ.
 * Sản phẩm chưa có design thì bỏ liên kết với task, đơn quay về "Chưa có design" để gửi lại hoặc làm cách khác.
 */
export async function markPinkCanceled(refId: string) {
  const req = await db.query.designRequests.findFirst({ where: eq(designRequests.refId, refId) });
  if (!req) return;
  await db.update(designRequests).set({ status: "cancelled", error: null, lastSyncAt: new Date() }).where(eq(designRequests.id, req.id));
  const items = await db.select().from(orderItems).where(eq(orderItems.designRequestId, req.id));
  for (const it of items) {
    if (it.designId && ["EXACT", "CONFIRMED", "ORDER"].includes(it.matchType)) continue;
    await db.update(orderItems).set({ designRequestId: null }).where(eq(orderItems.id, it.id));
    const o = await db.query.orders.findFirst({ where: eq(orders.id, it.orderId), columns: { status: true } });
    if (o?.status === "DESIGNING") await db.update(orders).set({ status: "NO_DESIGN" }).where(eq(orders.id, it.orderId));
    await matchOrder(it.orderId);
  }
  await logActivity(null, "pink_task_gone", req.id, { refId });
}

/** Chuyển các yêu cầu đang mang lỗi "task not found" sang trạng thái đã huỷ. */
export async function fixGonePinkTasks() {
  const rows = await db
    .select({ refId: designRequests.refId })
    .from(designRequests)
    .where(and(isNotNull(designRequests.refId), sql`${designRequests.error} ilike '%not found%'`));
  for (const r of rows) await markPinkCanceled(r.refId!);
  return rows.length;
}


/**
 * Design đang Không đạt nhưng task Pink đã inreview/done (thợ sửa ghi đè lên file cũ nên trước đây web không nhận ra):
 * hỏi lại Pink và tải bản sửa, chuyển design về Chờ kiểm tra.
 */
export async function fixStuckPinkRevisions() {
  const rows = await db
    .select({ refId: designRequests.refId })
    .from(designRequests)
    .innerJoin(designs, eq(designs.id, designRequests.designId))
    .where(
      and(
        isNotNull(designRequests.refId),
        or(isNull(designRequests.error), sql`${designRequests.error} like 'Báo kết quả kiểm tra%'`),
        inArray(designRequests.status, ["inreview", "done", "needfix"]),
        eq(designs.status, "REJECTED"),
      ),
    );
  let n = 0;
  for (const r of rows) {
    try {
      await applyPinkTask(await getTask(r.refId!));
      n++;
    } catch {}
  }
  return n;
}


/**
 * Sửa 1 lần: đơn có task Pink đã bị "Bỏ ghép" / "Không phải mẫu này" khỏi chính design Pink giao cho nó
 * (do phím N trong khung kiểm tra từng gỡ design đã Không đạt). Gắn lại design, khôi phục liên kết Item ID.
 */
export async function repairPinkUnlinks(): Promise<number> {
  const FLAG = "repair_pink_unlink_v1";
  if (await getSetting(FLAG)) return 0;
  const rows = await db
    .select({ item: orderItems, req: designRequests })
    .from(orderItems)
    .innerJoin(designRequests, eq(designRequests.id, orderItems.designRequestId))
    .innerJoin(designs, eq(designs.id, designRequests.designId))
    .where(and(isNull(orderItems.designId), isNotNull(designRequests.designId), notInArray(designRequests.status, ["cancelled", "archived"])));
  let n = 0;
  const orderIds = new Set<string>();
  for (const { item, req } of rows) {
    const did = req.designId!;
    if (!item.rejectedDesignIds.includes(did)) continue; // chưa từng bị gỡ khỏi design này
    await db
      .update(orderItems)
      .set({
        designId: did,
        matchType: req.personalized ? "ORDER" : "CONFIRMED",
        matchScore: 100,
        rejectedDesignIds: item.rejectedDesignIds.filter((x) => x !== did),
      })
      .where(eq(orderItems.id, item.id));
    if (!req.personalized) {
      const has = await db.query.designItems.findFirst({ where: eq(schema.designItems.itemId, item.itemId) });
      if (!has) await db.insert(schema.designItems).values({ itemId: item.itemId, designId: did, title: item.title });
    }
    orderIds.add(item.orderId);
    n++;
  }
  for (const id of orderIds) await matchOrder(id);
  await setSetting(FLAG, { at: new Date().toISOString(), fixed: n });
  if (n) await logActivity(null, "repair_pink_unlinks", undefined, { fixed: n });
  return n;
}


/** Dọn lỗi cũ kẹt lại: task Pink đã done / inreview và design đã tải về đủ file thì xoá dòng lỗi. */
export async function clearStalePinkErrors(): Promise<number> {
  const rows = await db
    .select({ id: designRequests.id })
    .from(designRequests)
    .innerJoin(designs, eq(designs.id, designRequests.designId))
    .where(
      and(
        isNotNull(designRequests.error),
        or(eq(designRequests.status, "done"), and(eq(designRequests.status, "inreview"), sql`${designRequests.error} not like 'Báo kết quả kiểm tra%'`)),
        sql`exists (select 1 from design_files f where f.design_id = ${designs.id})`,
      ),
    );
  if (!rows.length) return 0;
  await db.update(designRequests).set({ error: null }).where(inArray(designRequests.id, rows.map((r) => r.id)));
  return rows.length;
}


/**
 * Sửa 1 lần: design Pink chỉ có 1 file bị gán "Tay trái" vì tên file có chữ "Sleeve" (vd "Short Sleeve T-Shirt.png")
 * → chuyển về Mặt trước.
 */
export async function repairSleevePositions(): Promise<number> {
  const FLAG = "repair_sleeve_position_v1";
  if (await getSetting(FLAG)) return 0;
  const rows = await db.execute<{ id: string }>(sql`
    select f.id from design_files f
    join design_requests r on r.design_id = f.design_id
    where f.position = 'SLEEVE_L'
      and f.file_name ~* '(short|long|half|cap|raglan)[ _-]?sleeve|sleeveless'
      and (select count(*) from design_files x where x.design_id = f.design_id) = 1`);
  for (const r of rows) await db.update(designFiles).set({ position: "FRONT" }).where(eq(designFiles.id, r.id));
  await setSetting(FLAG, { at: new Date().toISOString(), n: rows.length });
  return rows.length;
}


/**
 * Tải lại file design hiện có trong link Pink (thợ thay file sau khi đã chuyển In review).
 * File giống hệt bản đang có thì không đổi gì. Trả về câu báo cho người bấm.
 */
export async function reloadFromPink(designId: string, by: string | null): Promise<{ ok: boolean; message: string }> {
  const req = await db.query.designRequests.findFirst({ where: and(eq(designRequests.designId, designId), isNotNull(designRequests.refId)) });
  if (!req?.refId) return { ok: false, message: "Design này không đến từ PinkDesign." };
  const t = await getTask(req.refId);
  const links = fileLinks(t);
  await db
    .update(designRequests)
    .set({ status: t.task_status ?? req.status, lastSyncAt: new Date(), raw: { ...((req.raw as object) ?? {}), last: t } })
    .where(eq(designRequests.id, req.id));
  if (!links.length) return { ok: false, message: "Task Pink chưa đính kèm file design nào." };
  const d = await db.query.designs.findFirst({ where: eq(designs.id, designId), with: { files: true } });
  if (!d) return { ok: false, message: "Không tìm thấy design." };
  const oldHash = await filesHash(d.files.map((f) => f.storagePath));
  const fresh = await downloadAll(d.id, links);
  const same = oldHash !== null && oldHash === (await filesHash(fresh.map((f) => f.storagePath)));
  const fp = await driveFingerprint(links);
  if (same) {
    for (const f of fresh) {
      await removeUpload(f.storagePath);
      await removeUpload(f.previewPath);
    }
    await db.update(designRequests).set({ raw: { ...((req.raw as object) ?? {}), last: t, files: links, fp } }).where(eq(designRequests.id, req.id));
    return { ok: true, message: "File trên Pink giống hệt bản đang có — thợ chưa thay file." };
  }
  for (const f of d.files) {
    await removeUpload(f.storagePath);
    await removeUpload(f.previewPath);
  }
  await db.delete(designFiles).where(eq(designFiles.designId, d.id));
  for (const row of fresh) await db.insert(designFiles).values(row);
  // Design đã duyệt rồi mà file đổi: cần kiểm tra lại
  await db.update(designs).set({ status: "CHECKING", rejectReason: null }).where(eq(designs.id, d.id));
  await db.update(designRequests).set({ error: null, raw: { ...((req.raw as object) ?? {}), last: t, files: links, fp } }).where(eq(designRequests.id, req.id));
  const items = await db.select({ orderId: orderItems.orderId }).from(orderItems).where(eq(orderItems.designId, d.id));
  for (const it of items) await matchOrder(it.orderId);
  await logActivity(by, "pink_design_reloaded", d.id, { refId: req.refId, auto: !by });
  return { ok: true, message: `Đã tải bản mới từ Pink (${fresh.length} file), design về Chờ kiểm tra.` };
}

/**
 * Tự kiểm tra: design Pink đang Chờ kiểm tra mà file trong link Drive đã đổi (thợ thay file sau khi nộp) → tải bản mới.
 * Chỉ hỏi Google thông tin file, không tải nếu không đổi. Cần Google Drive API key.
 */
export async function recheckPinkFiles(limit = 40) {
  const rows = await db
    .select({ designId: designRequests.designId, raw: designRequests.raw, id: designRequests.id })
    .from(designRequests)
    .innerJoin(designs, eq(designs.id, designRequests.designId))
    .where(and(isNotNull(designRequests.refId), eq(designs.status, "CHECKING"), inArray(designRequests.status, ["inreview", "done"])))
    .limit(limit);
  let changed = 0;
  for (const r of rows) {
    const raw = (r.raw ?? {}) as { files?: string[]; fp?: string | null };
    if (!raw.files?.length) continue;
    const fp = await driveFingerprint(raw.files);
    if (!fp) continue;
    if (!raw.fp) {
      // Design tải từ trước khi có kiểm tra này: lưu mốc để lần sau so
      await db.update(designRequests).set({ raw: { ...raw, fp } }).where(eq(designRequests.id, r.id));
      continue;
    }
    if (fp === raw.fp) continue;
    try {
      const res = await reloadFromPink(r.designId!, null);
      if (res.ok && !res.message.startsWith("File trên Pink giống")) changed++;
    } catch (e) {
      console.error("recheckPinkFiles", (e as Error).message);
    }
  }
  return changed;
}
