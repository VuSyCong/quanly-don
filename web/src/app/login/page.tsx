import { redirect } from "next/navigation";
import { hasAnyUser } from "@/lib/users";
import LoginForm from "./LoginForm";
import { AuthShell } from "@/components/Logo";

export default async function LoginPage() {
  // Chưa có người dùng nào thì chuyển sang trang tạo admin đầu tiên
  if (!(await hasAnyUser())) redirect("/setup");
  return (
    <AuthShell title="Đăng nhập" subtitle="Dùng email admin đã cấp cho bạn.">
      <LoginForm />
    </AuthShell>
  );
}
