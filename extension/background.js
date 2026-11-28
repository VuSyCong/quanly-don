// Mọi lời gọi tới web quản lý đi qua đây để không bị chặn CORS trên trang eBay.
async function getConfig() {
  const { server = "", key = "" } = await chrome.storage.local.get(["server", "key"]);
  return { server: server.replace(/\/+$/, ""), key };
}

async function call(path, body) {
  const { server, key } = await getConfig();
  if (!server || !key) return { ok: false, status: 0, data: { error: "Chưa cài đặt tiện ích: bấm biểu tượng tiện ích để nhập địa chỉ web và key." } };
  try {
    const res = await fetch(server + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { "X-Ext-Key": key, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch (e) {
    return { ok: false, status: 0, data: { error: "Không kết nối được tới web quản lý (" + e.message + ")." } };
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.type === "api") {
    call(msg.path, msg.body).then(reply);
    return true;
  }
});
