"use server";

import { revalidatePath } from "next/cache";
import { logActivity, requireUser } from "@/lib/auth";
import { decrypt, encrypt } from "@/lib/settings";
import { BACKUP_DEFAULT_TIME, getBackupSettings, kickBackup, s3Message, saveBackupSettings, testBackupTarget } from "@/lib/backup";

type State = { error?: string; ok?: string } | undefined;

export async function saveBackup(_p: State, formData: FormData): Promise<State> {
  const user = await requireUser(["ADMIN"]);
  const bucket = String(formData.get("bucket") ?? "").trim();
  const region = String(formData.get("region") ?? "").trim() || "ap-southeast-1";
  const keyIn = String(formData.get("accessKeyId") ?? "").trim();
  const secretIn = String(formData.get("secret") ?? "").trim();
  const time = String(formData.get("time") ?? "").trim() || BACKUP_DEFAULT_TIME;
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) return { error: "Tên bucket không hợp lệ (chữ thường, số, dấu gạch ngang)." };
  if (!/^[a-z]{2}(-[a-z]+)+-\d$/.test(region)) return { error: "Vùng không hợp lệ, ví dụ ap-southeast-1." };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { error: "Giờ sao lưu dạng HH:MM, ví dụ 02:00." };
  const cur = await getBackupSettings();
  const accessKeyId = keyIn || cur.accessKeyId || "";
  const secret = secretIn || (cur.secret ? decrypt(cur.secret) : null) || "";
  if (!/^[A-Z0-9]{16,128}$/.test(accessKeyId)) return { error: "Nhập Access key ID (dạng AKIA…)." };
  if (!secret) return { error: "Nhập Secret access key." };
  try {
    await testBackupTarget({ bucket, region, accessKeyId, secretAccessKey: secret });
  } catch (e) {
    return { error: `Chưa lưu. ${s3Message(e)}` };
  }
  await saveBackupSettings({
    bucket,
    region,
    accessKeyId,
    time,
    ...(secretIn ? { secret: encrypt(secretIn), secretLast4: secretIn.slice(-4) } : {}),
  });
  await logActivity(user.id, "backup_saved", undefined, { bucket, region, time });
  revalidatePath("/admin/backup");
  return { ok: `Kết nối được bucket ${bucket}. Sao lưu tự động lúc ${time} mỗi ngày.` };
}

export async function backupNow(_p: State): Promise<State> {
  const user = await requireUser(["ADMIN"]);
  const started = await kickBackup(`Bấm tay (${user.name})`);
  await logActivity(user.id, "backup_now");
  revalidatePath("/admin/backup");
  return started ? { ok: "Đã bắt đầu sao lưu. Tải lại trang sau ít phút để xem kết quả." } : { error: "Đang sao lưu, đợi lần này xong đã." };
}
