import { redirect } from "next/navigation";
import { hasAnyUser } from "@/lib/users";
import LoginForm from "./LoginForm";
import { AuthShell } from "@/components/Logo";
import { cookies } from "next/headers";
import { PENDING_2FA_COOKIE, verifyPending2fa } from "@/lib/session";

export default async function LoginPage() {
  // Chưa có người dùng nào thì chuyển sang trang tạo admin đầu tiên
  if (!(await hasAnyUser())) redirect("/setup");
  // Đã nhập đúng mật khẩu, đang chờ mã 2 bước (vd tải lại trang)
  const pending = await verifyPending2fa((await cookies()).get(PENDING_2FA_COOKIE)?.value);
  return (
    <AuthShell title="Đăng nhập" subtitle="Dùng email admin đã cấp cho bạn.">
      <LoginForm pendingEmail={pending?.email} />
    </AuthShell>
  );
}
