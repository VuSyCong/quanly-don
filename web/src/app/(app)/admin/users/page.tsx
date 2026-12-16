import Link from "next/link";
import { ROLE_LABEL } from "@/lib/format";
import { asc } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { setRequire2fa, toggleActive, unlockLogin } from "./actions";
import { CreateUserForm, DeleteUserButton, Disable2faButton, ResetPasswordForm, RoleForm } from "./forms";
import { recentFailures } from "@/lib/loginguard";
import { twofaRequiredForAdmins } from "@/lib/twofa";
import { timeAgo } from "@/lib/format";


export default async function UsersPage({ searchParams }: { searchParams: Promise<{ locked?: string }> }) {
  const showLocked = (await searchParams).locked === "1";
  const me = await requireUser(["ADMIN", "SUBADMIN"]);
  const users = await db.query.users.findMany({
    orderBy: [asc(schema.users.role), asc(schema.users.name)],
    with: { accounts: { columns: { id: true } } },
  });
  const lockedCount = users.filter((u) => !u.active).length;
  const [fails, require2fa] = await Promise.all([recentFailures(), twofaRequiredForAdmins()]);
  const byEmail = new Map(users.map((u) => [u.email, u]));
  const canManage = (role: string) => me.role === "ADMIN" || ["SELLER", "FULFILL", "DESIGNER"].includes(role);
  const twofaOn = users.filter((u) => u.active && u.totpEnabled).length;
  const shown = showLocked ? users : users.filter((u) => u.active);

  return (
    <>
      <header>
        <h1>Người dùng và phân quyền</h1>
        <p className="muted">Tạo tài khoản, khoá tài khoản. Người fulfill xem và đi đơn cho tất cả seller.</p>
      </header>

      {fails.length > 0 && (
        <section className="card">
          <h2>Đăng nhập sai trong 24 giờ qua</h2>
          <p className="muted">Sai 5 lần liên tiếp → khoá 15 phút. Người dùng đăng nhập đúng hoặc admin mở khoá thì đếm lại từ đầu.</p>
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Số lần sai liên tiếp</th>
                  <th>Lần cuối</th>
                  <th>IP</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {fails.map((f) => {
                  const u = byEmail.get(f.email);
                  return (
                    <tr key={f.email}>
                      <td>
                        {u ? <strong>{u.name}</strong> : <span className="muted">Không có tài khoản</span>}
                        <div className="muted">{f.email}</div>
                      </td>
                      <td>
                        {f.fails} {f.locked && <span className="badge bad">Đang khoá</span>}
                      </td>
                      <td className="muted">{timeAgo(f.lastAt)}</td>
                      <td className="muted">{f.lastIp ?? "—"}</td>
                      <td>
                        {u && canManage(u.role) && (
                          <form action={unlockLogin}>
                            <input type="hidden" name="email" value={f.email} />
                            <button className="btn small secondary">{f.locked ? "Mở khoá" : "Xoá đếm"}</button>
                          </form>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {lockedCount > 0 && (
        <div className="row">
          <Link className="btn small secondary" href={showLocked ? "/admin/users" : "/admin/users?locked=1"}>
            {showLocked ? "Ẩn người dùng đã khoá" : `Xem cả người dùng đã khoá (${lockedCount})`}
          </Link>
        </div>
      )}
      <div className="grid2">
        <section className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Người dùng</th>
                <th>Vai trò</th>
                <th>Phạm vi</th>
                <th>Trạng thái</th>
                <th>2 bước</th>
                <th>Mật khẩu</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((u) => (
                <tr key={u.id}>
                  <td>
                    <strong>{u.name}</strong>
                    <div className="muted">{u.email}</div>
                  </td>
                  <td>
                    {u.id !== me.id && (me.role === "ADMIN" || ["SELLER", "FULFILL", "DESIGNER"].includes(u.role)) ? (
                      <RoleForm key={u.id + u.role} userId={u.id} name={u.name} role={u.role} allowAdminRoles={me.role === "ADMIN"} />
                    ) : (
                      ROLE_LABEL[u.role]
                    )}
                  </td>
                  <td className="muted">
                    {u.role === "SELLER" && `${u.accounts.length} acc eBay`}
                    {u.role === "FULFILL" && "Tất cả đơn"}
                    {u.role === "DESIGNER" && "Đơn cần design"}
                  </td>
                  <td>
                    <form action={toggleActive} className="row">
                      <input type="hidden" name="id" value={u.id} />
                      <span className={`badge ${u.active ? "good" : "bad"}`}>{u.active ? "Hoạt động" : "Đã khoá"}</span>
                      {u.id !== me.id && (
                        <button className="btn small secondary">{u.active ? "Khoá" : "Mở khoá"}</button>
                      )}
                    </form>
                    {!u.active && u.id !== me.id && (me.role === "ADMIN" || ["SELLER", "FULFILL", "DESIGNER"].includes(u.role)) && (
                      <DeleteUserButton id={u.id} name={u.name} />
                    )}
                  </td>
                  <td>
                    {u.totpEnabled ? <span className="badge good">Bật</span> : <span className="badge">Chưa</span>}
                    {u.totpEnabled && u.id !== me.id && canManage(u.role) && <Disable2faButton id={u.id} name={u.name} />}
                  </td>
                  <td>
                    <ResetPasswordForm id={u.id} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <div className="form">
          <section className="card">
            <h2>Thêm người dùng</h2>
            <CreateUserForm allowAdminRoles={me.role === "ADMIN"} />
          </section>
          <section className="card">
            <h2>Xác minh 2 bước</h2>
            <p className="muted">
              {twofaOn}/{users.filter((u) => u.active).length} người đang bật. Mỗi người tự bật ở <Link href="/account">Tài khoản của tôi</Link> (bấm tên ở góc trên).
            </p>
            {me.role === "ADMIN" && (
              <form action={setRequire2fa} className="form">
                <input type="hidden" name="on" value={require2fa ? "0" : "1"} />
                <div className="row">
                  <span className={`badge ${require2fa ? "good" : ""}`}>{require2fa ? "Đang bắt buộc với admin" : "Chưa bắt buộc"}</span>
                </div>
                <p className="muted">
                  Bắt buộc: admin và admin phụ chưa bật sẽ phải bật ngay ở lần vào web tiếp theo, không dùng được trang khác cho tới khi bật xong.
                </p>
                {!require2fa && !me.totpEnabled ? (
                  <p className="muted">Bạn cần tự bật xác minh 2 bước trước rồi mới bật được tuỳ chọn này.</p>
                ) : (
                  <button className="btn small secondary">{require2fa ? "Bỏ bắt buộc" : "Bắt buộc với admin"}</button>
                )}
              </form>
            )}
          </section>
        </div>
      </div>

    </>
  );
}
