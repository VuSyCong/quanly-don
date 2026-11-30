import Link from "next/link";
import { ROLE_LABEL } from "@/lib/format";
import { asc } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { toggleActive } from "./actions";
import { CreateUserForm, DeleteUserButton, ResetPasswordForm, RoleForm } from "./forms";


export default async function UsersPage({ searchParams }: { searchParams: Promise<{ locked?: string }> }) {
  const showLocked = (await searchParams).locked === "1";
  const me = await requireUser(["ADMIN", "SUBADMIN"]);
  const users = await db.query.users.findMany({
    orderBy: [asc(schema.users.role), asc(schema.users.name)],
    with: { accounts: { columns: { id: true } } },
  });
  const lockedCount = users.filter((u) => !u.active).length;
  const shown = showLocked ? users : users.filter((u) => u.active);

  return (
    <>
      <header>
        <h1>Người dùng và phân quyền</h1>
        <p className="muted">Tạo tài khoản, khoá tài khoản. Người fulfill xem và đi đơn cho tất cả seller.</p>
      </header>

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
                    <ResetPasswordForm id={u.id} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="card">
          <h2>Thêm người dùng</h2>
          <CreateUserForm allowAdminRoles={me.role === "ADMIN"} />
        </section>
      </div>

    </>
  );
}
