import { timingSafeEqual } from "node:crypto";
import { applyPinkTask } from "@/lib/designreq";
import { getPinkSettings } from "@/lib/settings";

/** PinkDesign gọi vào đây khi task đổi trạng thái (pink_check / inreview / done). */
export async function POST(req: Request) {
  const s = await getPinkSettings();
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const want = s.webhookKey ?? "";
  const ok = want && got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want));
  if (!ok) return Response.json({ error: "unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { event?: string; data?: Parameters<typeof applyPinkTask>[0] } | null;
  if (!body?.data?.ref_id) return Response.json({ error: "bad payload" }, { status: 400 });
  // Trả lời nhanh cho PinkDesign; tải file design làm ở nền
  void applyPinkTask(body.data).catch((e) => console.error("Pink webhook:", e));
  return Response.json({ ok: true });
}
