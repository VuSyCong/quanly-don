import { redirect } from "next/navigation";
import { hasAnyUser } from "@/lib/users";
import SetupForm from "./SetupForm";

export default async function SetupPage() {
  // Trang này chỉ dùng được một lần, khi hệ thống chưa có người dùng nào
  if (await hasAnyUser()) redirect("/login");
  return (
    <div className="center">
      <div className="card">
        <h1>Tạo tài khoản admin</h1>
        <p className="muted">Lần cài đặt đầu tiên. Tài khoản này có toàn quyền.</p>
        <SetupForm />
      </div>
    </div>
  );
}
