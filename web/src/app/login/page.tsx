import { redirect } from "next/navigation";
import { hasAnyUser } from "@/lib/users";
import LoginForm from "./LoginForm";

export default async function LoginPage() {
  // Chưa có người dùng nào thì chuyển sang trang tạo admin đầu tiên
  if (!(await hasAnyUser())) redirect("/setup");
  return (
    <div className="center">
      <div className="card">
        <h1>Quản lý đơn eBay</h1>
        <p className="muted">Đăng nhập để tiếp tục</p>
        <LoginForm />
      </div>
    </div>
  );
}
