// Cài đặt chung cho xác minh 2 bước
import type { Role } from "@/db/schema";
import { getSetting, setSetting } from "./settings";

export const TWOFA_REQUIRED_KEY = "require2faAdmin";

export async function twofaRequiredForAdmins() {
  return (await getSetting<boolean>(TWOFA_REQUIRED_KEY)) === true;
}

export async function setTwofaRequiredForAdmins(v: boolean) {
  await setSetting(TWOFA_REQUIRED_KEY, v);
}

/** Vai trò này có bắt buộc bật 2FA không (hiện tại: admin & admin phụ khi admin bật tuỳ chọn). */
export async function twofaRequired(role: Role) {
  return (role === "ADMIN" || role === "SUBADMIN") && (await twofaRequiredForAdmins());
}
