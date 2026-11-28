// Nhập design hàng loạt từ Excel/CSV: cột Title, Design (link Drive), Vị trí, (Item ID).
// Các dòng cùng Title gộp thành 1 design nhiều vị trí in. Chạy nền, khởi động lại vẫn chạy tiếp.
import { rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { LinkError, directLink } from "./remote";
import { makeLinkPreview } from "./filecache";

const { importJobs, importRows, designs, designFiles, designItems } = schema;

const strip = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");

export const titleKey = (t: string) => t.trim().replace(/\s+/g, " ").toLowerCase();

/** "Mặt trước" / "front" / trống → FRONT … Không hiểu → null. */
export function parsePosition(raw: string): string | null {
  const s = strip(raw).replace(/[_-]/g, " ");
  if (!s || ["mat truoc", "truoc", "front", "f", "ngực", "nguc"].includes(s)) return "FRONT";
  if (["mat sau", "sau", "back", "b", "lung"].includes(s)) return "BACK";
  if (["tay trai", "left", "left sleeve", "sleeve left", "sleeve l"].includes(s)) return "SLEEVE_L";
  if (["tay phai", "right", "right sleeve", "sleeve right", "sleeve r"].includes(s)) return "SLEEVE_R";
  return null;
}

type Col = "title" | "link" | "pos" | "item";
function headerCol(h: string): Col | null {
  const s = strip(h);
  if (["title", "tieu de", "ten", "ten design", "name"].includes(s)) return "title";
  if (["design", "link", "link design", "url", "file", "drive", "link drive"].includes(s)) return "link";
  if (["vi tri", "position", "vi tri in", "mat", "placement"].includes(s)) return "pos";
  if (["item id", "itemid", "item", "item ids", "ebay item id", "item id ebay"].includes(s)) return "item";
  return null;
}

function cellText(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number") return String(v);
  if (typeof v === "object") {
    const o = v as { text?: unknown; hyperlink?: string; richText?: { text: string }[]; result?: unknown };
    if (o.hyperlink) return o.hyperlink;
    if (typeof o.text === "string") return o.text;
    if (o.richText) return o.richText.map((r) => r.text).join("");
    if (o.result != null) return String(o.result);
  }
  return String(v);
}

/** Đọc các dòng (mảng ô dạng chữ) từ file .xlsx hoặc .csv. Đọc kiểu luồng để file lớn không tốn RAM. */
async function* readRows(buf: Buffer, name: string): AsyncGenerator<string[]> {
  if (/\.csv$/i.test(name) || /\.txt$/i.test(name)) {
    const text = buf.toString("utf8").replace(/^﻿/, "");
    const delim = (text.split("\n")[0].match(/;/g)?.length ?? 0) > (text.split("\n")[0].match(/,/g)?.length ?? 0) ? ";" : ",";
    let row: string[] = [];
    let cur = "";
    let q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (c === '"') q = false;
        else cur += c;
      } else if (c === '"') q = true;
      else if (c === delim || c === "\t") {
        row.push(cur);
        cur = "";
      } else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(cur);
        yield row;
        row = [];
        cur = "";
      } else cur += c;
    }
    if (cur || row.length) {
      row.push(cur);
      yield row;
    }
    return;
  }
  // Ghi ra file tạm rồi đọc kiểu luồng
  const tmp = path.join(os.tmpdir(), `import-${crypto.randomUUID()}.xlsx`);
  await writeFile(tmp, buf);
  try {
    yield* readXlsx(tmp);
  } finally {
    await rm(tmp, { force: true });
  }
}

async function* readXlsx(file: string): AsyncGenerator<string[]> {
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(file, {
    sharedStrings: "cache",
    hyperlinks: "cache",
    worksheets: "emit",
    styles: "ignore",
  });
  for await (const ws of reader) {
    for await (const r of ws) {
      const vals = (r.values as unknown[]) ?? [];
      // ExcelJS đánh số cột từ 1; giữ đúng vị trí theo số dòng
      const out: string[] = [];
      for (let i = 1; i < vals.length; i++) out.push(cellText(vals[i]));
      yield Object.assign(out, { rowNum: r.number });
    }
    break; // chỉ đọc sheet đầu
  }
}

export type ParseResult = {
  totalRows: number;
  groups: { title: string; files: { url: string; position: string }[]; itemIds: string[]; rowNums: number[] }[];
  errors: { row: number; title: string; error: string }[];
};

/** Đọc file, kiểm tra từng dòng, gộp theo Title. */
export async function parseImportFile(buf: Buffer, name: string): Promise<ParseResult> {
  const groups = new Map<string, ParseResult["groups"][number]>();
  const errors: ParseResult["errors"] = [];
  let cols: Record<Col, number> | null = null;
  let totalRows = 0;
  let n = 0;
  for await (const raw of readRows(buf, name)) {
    n++;
    const rowNum = (raw as string[] & { rowNum?: number }).rowNum ?? n;
    const cells = raw.map((c) => (c ?? "").toString().trim());
    if (!cells.some(Boolean)) continue;
    if (!cols) {
      const found: Partial<Record<Col, number>> = {};
      cells.forEach((c, i) => {
        const k = headerCol(c);
        if (k && found[k] === undefined) found[k] = i;
      });
      if (found.title !== undefined && found.link !== undefined) {
        cols = { title: found.title, link: found.link, pos: found.pos ?? -1, item: found.item ?? -1 };
        continue; // dòng tiêu đề cột
      }
      cols = { title: 0, link: 1, pos: 2, item: 3 }; // không có dòng tiêu đề: A Title, B Link, C Vị trí, D Item ID
    }
    totalRows++;
    const title = (cells[cols.title] ?? "").replace(/\s+/g, " ").slice(0, 300);
    const link = cells[cols.link] ?? "";
    const posRaw = cols.pos >= 0 ? (cells[cols.pos] ?? "") : "";
    const items = cols.item >= 0 ? (cells[cols.item] ?? "").split(/[\s,;]+/).filter((x) => /^\d{9,15}$/.test(x)) : [];
    const err = (error: string) => errors.length < 20000 && errors.push({ row: rowNum, title, error });
    if (!title) {
      err("Thiếu Title.");
      continue;
    }
    if (!link) {
      err("Thiếu link design.");
      continue;
    }
    try {
      directLink(link);
    } catch (e) {
      err(e instanceof LinkError ? e.message : "Link không hợp lệ.");
      continue;
    }
    const position = parsePosition(posRaw);
    if (!position) {
      err(`Không hiểu vị trí "${posRaw}" (dùng Mặt trước, Mặt sau, Tay trái, Tay phải).`);
      continue;
    }
    const key = titleKey(title);
    let g = groups.get(key);
    if (!g) {
      g = { title, files: [], itemIds: [], rowNums: [] };
      groups.set(key, g);
    }
    if (g.files.some((f) => f.position === position)) {
      err(`Trùng vị trí: design "${title}" đã có ${posRaw || "Mặt trước"} ở dòng trên, bỏ dòng này.`);
      continue;
    }
    g.files.push({ url: link.trim(), position });
    g.rowNums.push(rowNum);
    for (const it of items) if (!g.itemIds.includes(it)) g.itemIds.push(it);
  }
  return { totalRows, groups: [...groups.values()], errors };
}

/** Tạo phiên nhập ở trạng thái xem trước (chưa tạo design). */
export async function createImportJob(userId: string, fileName: string, parsed: ParseResult) {
  // Tên đã có trong thư viện (không tính design bị trả lại / riêng của đơn)
  const existing = await db
    .select({ title: designs.title })
    .from(designs)
    .where(and(isNull(designs.forOrderId), sql`${designs.status} in ('ACTIVE','CHECKING','ARCHIVED')`));
  const have = new Set(existing.map((d) => titleKey(d.title)));
  const [job] = await db
    .insert(importJobs)
    .values({ createdBy: userId, fileName: fileName.slice(0, 200), totalRows: parsed.totalRows, total: parsed.groups.length, parseErrors: parsed.errors })
    .returning();
  let dup = 0;
  const rows = parsed.groups.map((g, idx) => {
    const isDup = have.has(titleKey(g.title));
    if (isDup) dup++;
    return { jobId: job.id, idx, title: g.title, files: g.files, itemIds: g.itemIds, rowNums: g.rowNums, dup: isDup };
  });
  for (let i = 0; i < rows.length; i += 1000) await db.insert(importRows).values(rows.slice(i, i + 1000));
  await db.update(importJobs).set({ dupCount: dup }).where(eq(importJobs.id, job.id));
  return job.id;
}

// ---------- Chạy nền ----------
const g = globalThis as unknown as { __qldImport?: boolean };
const CONCURRENCY = 6;

/** Bắt đầu (hoặc tiếp tục) xử lý các phiên nhập đang chạy. Gọi nhiều lần cũng chỉ chạy 1 luồng. */
export function kickImportWorker() {
  if (g.__qldImport) return;
  g.__qldImport = true;
  void (async () => {
    try {
      for (;;) {
        const job = await db.query.importJobs.findFirst({ where: eq(importJobs.status, "RUNNING"), orderBy: [asc(importJobs.startedAt)] });
        if (!job) break;
        await runJob(job.id);
      }
    } catch (e) {
      console.error("Nhập design lỗi:", e);
    } finally {
      g.__qldImport = false;
    }
  })();
}

async function runJob(jobId: string) {
  for (;;) {
    const job = await db.query.importJobs.findFirst({ where: eq(importJobs.id, jobId) });
    if (!job || job.status !== "RUNNING") return;
    const batch = await db
      .select()
      .from(importRows)
      .where(and(eq(importRows.jobId, jobId), eq(importRows.status, "PENDING")))
      .orderBy(asc(importRows.idx))
      .limit(CONCURRENCY * 5);
    if (!batch.length) {
      await db.update(importJobs).set({ status: "DONE", finishedAt: new Date() }).where(eq(importJobs.id, jobId));
      const { invalidateTitleIndex, rematchOpenOrders } = await import("./matching");
      invalidateTitleIndex();
      const n = await rematchOpenOrders().catch(() => 0);
      console.log(`Nhập design xong, đã ghép lại ${n} đơn`);
      return;
    }
    let i = 0;
    await Promise.all(
      Array.from({ length: CONCURRENCY }, async () => {
        while (i < batch.length) {
          const row = batch[i++];
          const r = await processRow(row, job.dupMode, job.createdBy).catch((e) => ({ status: "FAILED", error: (e as Error).message }) as Outcome);
          await db
            .update(importRows)
            .set({ status: r.status, error: r.error ?? null, warning: r.warning ?? null, designId: r.designId ?? null })
            .where(and(eq(importRows.jobId, jobId), eq(importRows.idx, row.idx)));
          await db
            .update(importJobs)
            .set({
              processed: sql`${importJobs.processed} + 1`,
              okCount: sql`${importJobs.okCount} + ${r.status === "OK" ? 1 : 0}`,
              failCount: sql`${importJobs.failCount} + ${r.status === "FAILED" ? 1 : 0}`,
              skipCount: sql`${importJobs.skipCount} + ${r.status === "SKIPPED" ? 1 : 0}`,
            })
            .where(eq(importJobs.id, jobId));
        }
      }),
    );
  }
}

type Outcome = { status: "OK" | "FAILED" | "SKIPPED"; error?: string; warning?: string; designId?: string };

async function processRow(row: typeof importRows.$inferSelect, dupMode: string, userId: string | null): Promise<Outcome> {
  if (row.dup && dupMode === "skip") return { status: "SKIPPED", warning: "Trùng tên design có sẵn trong thư viện." };
  const designId = crypto.randomUUID();
  // Tạo ảnh xem trước trước khi ghi design: link hỏng thì không tạo design rác
  const prepared: (typeof designFiles.$inferInsert)[] = [];
  const problems: string[] = [];
  for (const f of row.files) {
    const fileId = crypto.randomUUID();
    try {
      const p = await makeLinkPreview(designId, fileId, f.url);
      prepared.push({
        id: fileId,
        designId,
        position: f.position,
        fileName: p.original?.fileName ?? `${f.position.toLowerCase()}.png`,
        storagePath: p.original?.storagePath ?? "",
        previewPath: p.previewPath,
        mime: p.original?.mime ?? null,
        sizeBytes: p.original?.sizeBytes ?? null,
        width: p.original?.width ?? null,
        height: p.original?.height ?? null,
        sourceUrl: f.url,
        lastUsedAt: p.original ? new Date() : null,
      });
    } catch (e) {
      problems.push(`${f.position === "FRONT" ? "Mặt trước" : f.position === "BACK" ? "Mặt sau" : f.position}: ${(e as Error).message}`);
    }
  }
  if (!prepared.length) return { status: "FAILED", error: problems.join(" · ") };
  await db.insert(designs).values({ id: designId, title: row.title, status: "ACTIVE", createdBy: userId, note: "Nhập từ Excel" });
  await db.insert(designFiles).values(prepared);
  let warning = problems.length ? `Thiếu vị trí lỗi link: ${problems.join(" · ")}` : undefined;
  if (row.itemIds.length) {
    const added = await db
      .insert(designItems)
      .values(row.itemIds.map((itemId) => ({ itemId, designId })))
      .onConflictDoNothing()
      .returning({ itemId: designItems.itemId });
    const taken = row.itemIds.filter((x) => !added.some((a) => a.itemId === x));
    if (taken.length) warning = [warning, `Item ID đã gắn design khác: ${taken.join(", ")}`].filter(Boolean).join(" · ");
  }
  return { status: "OK", designId, warning };
}
