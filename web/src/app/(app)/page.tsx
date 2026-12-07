import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";

// Seller mở đầu bằng "Việc cần làm"; vai trò khác vào thẳng Đơn hàng.
export default async function Home() {
  const user = await requireUser();
  redirect(user.role === "SELLER" ? "/todo" : "/orders");
}
