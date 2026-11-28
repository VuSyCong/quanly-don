import { redirect } from "next/navigation";

// Giai đoạn 1: mọi vai trò vào thẳng trang Đơn hàng. Dashboard làm ở giai đoạn sau.
export default function Home() {
  redirect("/orders");
}
