// Trang Order details: nút "Get đơn" gửi đơn về web quản lý.
(function () {
  const Q = window.QLD;
  const orderIdFromUrl = new URLSearchParams(location.search).get("orderid");

  const wrap = document.createElement("div");
  wrap.id = "qld-get";
  wrap.innerHTML = '<button type="button" class="qld-btn">Get đơn</button><span class="qld-state"></span>';
  document.body.appendChild(wrap);
  const btn = wrap.querySelector("button");
  const state = wrap.querySelector(".qld-state");

  function setState(textValue, tone) {
    state.textContent = textValue || "";
    state.className = "qld-state" + (tone ? " qld-" + tone : "");
  }

  function shipByFromDom() {
    const h = [...document.querySelectorAll(".status-summary h2, .summary-info h2, h2")].find((e) =>
      /^\s*Ship by/i.test(e.textContent || ""),
    );
    return h ? h.textContent.replace(/^\s*Ship by\s*/i, "").trim() : null;
  }

  function imagesFromDom() {
    return [...document.querySelectorAll("img")]
      .map((i) => i.currentSrc || i.src || "")
      .filter((s) => /i\.ebayimg\.com\/images\//.test(s));
  }

  function collect() {
    const texts = [...document.scripts].map((s) => s.textContent || "").filter((t) => t.includes("$meshorder_C"));
    const order = window.QLDParse.parseOrder(texts);
    if (!order || !order.ebayOrderId) return null;
    order.shipBy = shipByFromDom();
    const imgs = imagesFromDom();
    order.items.forEach((it, i) => (it.imageUrl = imgs[i] || imgs[0] || null));
    order.items = order.items.filter((it) => it.itemId);
    order.pageAccount = Q.pageAccount();
    return order;
  }

  async function refreshKnown() {
    const id = orderIdFromUrl;
    if (!id) return;
    const r = await Q.api("/api/ext/known", { pageAccount: Q.pageAccount(), orderIds: [id] });
    if (r && r.status === 409) {
      Q.banner(r.data.error);
      btn.disabled = true;
      return;
    }
    if (!r || !r.ok) return setState(r && r.data && r.data.error ? r.data.error : "", "warn");
    const k = r.data.known[id];
    if (k) {
      btn.textContent = "Cập nhật đơn";
      setState("Đã get · " + (Q.STATUS[k.status] || k.status), "ok");
    } else setState("Chưa get", "warn");
  }

  btn.addEventListener("click", async () => {
    const order = collect();
    if (!order) return Q.toast("Không đọc được dữ liệu đơn. Hãy tải lại trang rồi bấm lại.", "error", 8000);
    if (!order.items.length) return Q.toast("Không tìm thấy sản phẩm trong đơn.", "error", 8000);
    btn.disabled = true;
    btn.textContent = "Đang gửi…";
    const r = await Q.api("/api/ext/orders", order);
    btn.disabled = false;
    if (r && r.ok) {
      Q.toast(r.data.created ? "Đã get đơn " + order.ebayOrderId : "Đã cập nhật đơn " + order.ebayOrderId, "ok");
      btn.textContent = "Cập nhật đơn";
      setState("Đã get · " + (Q.STATUS[r.data.status] || r.data.status), "ok");
    } else {
      btn.textContent = "Get đơn";
      Q.toast((r && r.data && r.data.error) || "Gửi đơn thất bại.", "error", 10000);
      if (r && r.status === 409 && r.data.mismatch) Q.banner(r.data.error);
    }
  });

  refreshKnown();
})();
