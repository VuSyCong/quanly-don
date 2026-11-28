const $ = (id) => document.getElementById(id);
const msg = (t, ok) => { $("msg").textContent = t; $("msg").className = ok ? "ok" : "err"; };

chrome.storage.local.get(["server", "key"]).then(({ server, key }) => {
  $("server").value = server || "https://52-220-175-10.sslip.io";
  if (key) $("key").placeholder = "Đã lưu key …" + key.slice(-4) + " (để trống nếu không đổi)";
});

$("save").addEventListener("click", async () => {
  let server = $("server").value.trim().replace(/\/+$/, "");
  if (!/^https:\/\/[^/]+$/i.test(server)) return msg("Địa chỉ web phải dạng https://ten-mien (không có đường dẫn phía sau).");
  const typed = $("key").value.trim();
  const { key: oldKey } = await chrome.storage.local.get("key");
  const key = typed || oldKey;
  if (!key || !key.startsWith("qld_")) return msg("Key phải bắt đầu bằng qld_");

  // Xin quyền truy cập địa chỉ web quản lý (Chrome sẽ hỏi 1 lần).
  const granted = await chrome.permissions.request({ origins: [server + "/*"] });
  if (!granted) return msg("Bạn cần bấm Cho phép để tiện ích kết nối được tới web quản lý.");

  await chrome.storage.local.set({ server, key });
  $("key").value = "";
  const r = await new Promise((res) => chrome.runtime.sendMessage({ type: "api", path: "/api/ext/ping" }, res));
  if (r && r.ok) msg(
      `Kết nối thành công: acc ${r.data.account}` +
        (r.data.seller ? ` · seller ${r.data.seller}` : "") +
        (r.data.ebayUsername ? ` · eBay ${r.data.ebayUsername}` : " · username eBay sẽ tự nhận khi bạn Get đơn đầu tiên"),
      true,
    );
  else msg((r && r.data && r.data.error) || "Không kết nối được.");
});
