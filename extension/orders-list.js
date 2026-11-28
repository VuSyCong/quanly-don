// Trang Orders (All orders...): gắn nhãn "Cần get" / "Đã get" cho từng đơn đang hiển thị,
// và hiện tracking (khi web đã có) cạnh nút "+ Add tracking": bấm vào sẽ copy số tracking và mở hộp Add tracking.
(function () {
  const Q = window.QLD;
  let lastKey = "";
  let known = {};
  let timer = null;

  function orderRows() {
    return [...document.querySelectorAll('tr[id^="orderid_"][id$="__order-info"]')];
  }
  const idOf = (tr) => tr.id.replace(/^orderid_/, "").replace(/__order-info$/, "");

  function rowsOfOrder(id) {
    return [...document.querySelectorAll("tr")].filter((tr) => tr.classList.contains("orderid_" + id));
  }

  function badge(tr, id) {
    let b = tr.querySelector(".qld-badge");
    const cell = tr.querySelector(".order-status") || tr.querySelector(".actions-cell") || tr.cells[1] || tr.cells[0];
    if (!cell) return;
    if (!b) {
      b = document.createElement("span");
      b.className = "qld-badge";
      cell.appendChild(b);
    }
    const k = known[id];
    if (k) {
      b.textContent = "Đã get · " + (Q.STATUS[k.status] || k.status);
      b.className = "qld-badge qld-badge-ok";
    } else {
      b.textContent = "Cần get";
      b.className = "qld-badge qld-badge-need";
    }
  }

  function trackingButtons(id) {
    const k = known[id];
    if (!k || !k.tracking) return;
    for (const tr of rowsOfOrder(id)) {
      for (const add of tr.querySelectorAll(".tracking-info button")) {
        if (!/Add tracking/i.test(add.textContent || "")) continue;
        if (add.parentElement.querySelector(".qld-track")) continue;
        const t = document.createElement("button");
        t.type = "button";
        t.className = "qld-track";
        t.title = "Bấm để copy tracking và mở Add tracking";
        t.textContent = k.tracking;
        t.addEventListener("click", async (e) => {
          e.preventDefault();
          e.stopPropagation();
          try {
            await navigator.clipboard.writeText(k.tracking);
            Q.toast("Đã copy tracking " + k.tracking + " — dán vào ô Tracking number", "ok", 5000);
            Q.api("/api/ext/tracking-added", { pageAccount: Q.pageAccount(), ebayOrderId: id });
          } catch (_) {
            Q.toast("Không copy được, hãy copy tay: " + k.tracking, "warn", 8000);
          }
          add.click();
        });
        add.insertAdjacentElement("afterend", t);
      }
    }
  }

  async function scan() {
    const rows = orderRows();
    const ids = rows.map(idOf);
    const key = ids.join(",");
    if (key !== lastKey) {
      lastKey = key;
      if (!ids.length) return;
      const r = await Q.api("/api/ext/known", { pageAccount: Q.pageAccount(), orderIds: ids });
      if (r && r.status === 409) return Q.banner(r.data.error);
      if (!r || !r.ok) {
        lastKey = "";
        return Q.banner((r && r.data && r.data.error) || "Không kiểm tra được đơn với web quản lý.");
      }
      Q.banner(null);
      known = r.data.known || {};
    }
    for (const tr of orderRows()) {
      const id = idOf(tr);
      badge(tr, id);
      trackingButtons(id);
    }
  }

  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(scan, 600);
  };
  new MutationObserver((muts) => {
    // bỏ qua thay đổi do chính tiện ích tạo ra
    if (muts.every((m) => [...m.addedNodes].every((n) => n.nodeType === 1 && typeof n.className === "string" && /qld-/.test(n.className)))) return;
    schedule();
  }).observe(document.body, { childList: true, subtree: true });
  scan();
})();
