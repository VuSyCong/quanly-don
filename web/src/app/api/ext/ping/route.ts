import { accountFromRequest, corsHeaders, json, touchAccount } from "@/lib/extkey";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: corsHeaders });
}

/** Tiện ích gọi khi lưu cài đặt, để kiểm tra khoá và lấy tên acc. */
export async function GET(req: Request) {
  const account = await accountFromRequest(req);
  if (!account) return json({ error: "Khoá không đúng hoặc acc đã bị khoá." }, 401);
  await touchAccount(account.id);
  return json({ account: account.name, seller: account.seller.name, ebayUsername: account.ebayUsername });
}
