import { redirect } from "next/navigation";
import { hasAnyUser } from "@/lib/users";
import SetupForm from "./SetupForm";
import { AuthShell } from "@/components/Logo";

export default async function SetupPage() {
  // Trang này chỉ dùng được một lần, khi hệ thống chưa có người dùng nào
  if (await hasAnyUser()) redirect("/login");
  return (
    <AuthShell title="Tạo tài khoản admin" subtitle="Lần cài đặt đầu tiên. Tài khoản này có toàn quyền.">
      <SetupForm />
    </AuthShell>
  );
}
