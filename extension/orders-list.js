// Trang Orders (All orders...): gắn nhãn "Cần get" / "Đã get" cho từng đơn đang hiển thị,
// và hiện tracking (khi web đã có) cạnh nút "+ Add tracking": bấm vào sẽ copy số tracking và mở hộp Add tracking.
// Đơn chỉ thành "Đã add lên eBay" khi tiện ích đọc thấy số tracking đó đã nằm trên đơn eBay.
(function () {
  const Q = window.QLD;
  let lastKey = "";
  let known = {};
  // Đơn đặt quá N ngày chưa có tracking trên eBay (cả acc)
  let late = {};
  let lateDays = 4;
  let timer = null;

  function orderRows() {
    return [...document.querySelectorAll('tr[id^="orderid_"][id$="__order-info"]')];
  }
  const idOf = (tr) => tr.id.replace(/^orderid_/, "").replace(/__order-info$/, "");

  function rowsOfOrder(id) {
    return [...document.querySelectorAll("tr")].filter((tr) => tr.classList.contains("orderid_" + id));
  }

  function badge(tr, id, cancel) {
    let b = tr.querySelector(".qld-badge");
    const cell = tr.querySelector(".order-status") || tr.querySelector(".actions-cell") || tr.cells[1] || tr.cells[0];
    if (!cell) return;
    if (!b) {
      b = document.createElement("span");
      b.className = "qld-badge";
      cell.appendChild(b);
    }
    const k = known[id];
    if (k && (k.status === "ON_HOLD" || k.status === "CANCELLED")) {
      b.textContent = (Q.STATUS[k.status] || k.status) + (k.hold ? " · " + k.hold : "");
      b.className = "qld-badge qld-badge-warn";
    } else if (k && k.mismatch) {
      b.textContent = "Tracking trên eBay khác web (" + k.mismatch + ")";
      b.className = "qld-badge qld-badge-warn";
    } else if (k) {
      b.textContent = "Đã get · " + (Q.STATUS[k.status] || k.status);
      b.className = "qld-badge qld-badge-ok";
    } else if (cancel === "CANCELED") {
      b.textContent = "Đã huỷ · không cần get";
      b.className = "qld-badge qld-badge-off";
    } else if (cancel === "REQUESTED") {
      b.textContent = "Khách xin huỷ · chưa get";
      b.className = "qld-badge qld-badge-warn";
    } else {
      b.textContent = "Cần get";
      b.className = "qld-badge qld-badge-need";
    }
  }

  const LATE_TEXT = { ADD: "Có tracking, cần add ngay", PRINTER: "Chờ nhà in", NOTSENT: "Chưa gửi nhà in" };
  function lateBadge(tr, id) {
    const cell = tr.querySelector(".order-status") || tr.querySelector(".actions-cell") || tr.cells[1] || tr.cells[0];
    if (!cell) return;
    let b = tr.querySelector(".qld-late");
    const l = late[id];
    if (!l) {
      if (b) b.remove();
      return;
    }
    if (!b) {
      b = document.createElement("span");
      b.className = "qld-late";
      cell.appendChild(b);
    }
    let t = "Quá " + l.days + " ngày chưa có tracking · " + (LATE_TEXT[l.kind] || "");
    if (l.kind !== "ADD") t += l.ping === "open" ? " · đã báo Fulfill" : l.ping === "replied" ? " · Fulfill: " + (l.reply || "đã xử lý") : " · chưa báo Fulfill";
    b.textContent = t;
    b.title = "Báo Fulfill / xem trả lời ở mục Việc cần làm trên web";
    b.classList.toggle("qld-late-add", l.kind === "ADD");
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
            Q.toast("Đã copy tracking " + k.tracking + (k.carrier ? " (" + k.carrier + ")" : "") + " — dán vào ô Tracking number rồi bấm lưu trên eBay", "ok", 6000);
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

  // Chữ hiển thị của đơn, bỏ qua menu thao tác (menu luôn có chữ "Cancel order") và nhãn của tiện ích
  function visibleText(id) {
    let out = "";
    for (const tr of rowsOfOrder(id)) {
      const w = document.createTreeWalker(tr, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = w.nextNode())) {
        const p = n.parentElement;
        if (!p || p.closest('.fake-menu-button__menu, [role="menu"], .clipped, .qld-badge, .qld-track, button, script, style')) continue;
        out += " " + n.textContent;
      }
    }
    return out.replace(/\s+/g, " ");
  }

  /**
   * Tracking đang hiện trên đơn eBay (ô .tracking-info): các số tracking + còn nút "Add tracking" không.
   * Không thấy ô tracking thì trả null (không kết luận gì).
   */
  function ebayTracking(id) {
    const boxes = rowsOfOrder(id).flatMap((tr) => [...tr.querySelectorAll(".tracking-info")]);
    if (!boxes.length) return null;
    let txt = "";
    let addButton = false;
    for (const box of boxes) {
      for (const b of box.querySelectorAll("button")) if (!b.classList.contains("qld-track") && /Add tracking/i.test(b.textContent || "")) addButton = true;
      const w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = w.nextNode())) {
        const p = n.parentElement;
        if (!p || p.closest(".qld-track, .qld-badge")) continue;
        txt += " " + n.textContent;
      }
    }
    // Bỏ các số là Item ID của sản phẩm trong đơn (link /itm/…), mã đơn, ZIP…
    const itemIds = new Set();
    for (const tr of rowsOfOrder(id))
      for (const l of tr.querySelectorAll('a[href*="/itm/"]')) {
        const m = (l.getAttribute("href") || "").match(/\/itm\/(?:[^/?]*\/)?(\d{9,15})/);
        if (m) itemIds.add(m[1]);
      }
    const plainId = id.replace(/\D/g, "");
    const numbers = [
      ...new Set(
        (txt.toUpperCase().match(/\b[A-Z0-9]{10,35}\b/g) || []).filter(
          (t) => (t.match(/\d/g) || []).length >= 6 && !itemIds.has(t) && t !== plainId,
        ),
      ),
    ].slice(0, 10);
    return { numbers, addButton };
  }

  /** Đọc trạng thái huỷ trên eBay: khách yêu cầu huỷ / đơn đã huỷ. Ưu tiên ô trạng thái đơn (.order-status). */
  function cancelState(id) {
    const status = rowsOfOrder(id)
      .map((tr) => [...tr.querySelectorAll(".order-status")].map((e) => e.textContent).join(" "))
      .join(" ")
      .trim();
    const requested = /cancell?ation request(ed)?|request(ed)? to cancel|cancel request(ed)?/i;
    if (requested.test(status)) return "REQUESTED";
    if (/^(order )?(canceled|cancelled)\b/i.test(status)) return "CANCELED";
    if (requested.test(visibleText(id))) return "REQUESTED";
    return null;
  }

  async function scan() {
    const rows = orderRows();
    const ids = rows.map(idOf);
    const cancels = {};
    const tracking = {};
    for (const id of ids) {
      const c = cancelState(id);
      if (c) cancels[id] = c;
      const t = ebayTracking(id);
      if (t) tracking[id] = t;
    }
    const key = ids.join(",") + "|" + JSON.stringify(cancels) + "|" + JSON.stringify(tracking);
    if (key !== lastKey) {
      lastKey = key;
      if (!ids.length) return;
      const r = await Q.api("/api/ext/known", { pageAccount: Q.pageAccount(), orderIds: ids, cancels, tracking });
      if (r && r.status === 409) return Q.banner(r.data.error);
      if (!r || !r.ok) {
        lastKey = "";
        return Q.banner((r && r.data && r.data.error) || "Không kiểm tra được đơn với web quản lý.");
      }
      Q.banner(null);
      known = r.data.known || {};
      late = r.data.late || {};
      lateDays = r.data.lateDays || 4;
    }
    const need = [];
    const track = [];
    for (const tr of orderRows()) {
      const id = idOf(tr);
      badge(tr, id, cancels[id]);
      lateBadge(tr, id);
      trackingButtons(id);
      const k = known[id];
      if (!k && !cancels[id]) need.push(id);
      if (k && k.tracking && k.status === "TRACKED") track.push(id);
    }
    const lateShown = orderRows().map(idOf).filter((id) => late[id]);
    summary(need, track, lateShown);
  }

  // Dòng tóm tắt cho seller: số đơn chưa get, số đơn cần add tracking (trong các đơn đang hiện trên trang)
  const jump = { need: 0, track: 0, late: 0 };
  function goTo(kind, ids) {
    if (!ids.length) return;
    const id = ids[jump[kind]++ % ids.length];
    const tr = orderRows().find((r) => idOf(r) === id);
    if (!tr) return;
    tr.scrollIntoView({ behavior: "smooth", block: "center" });
    for (const r of rowsOfOrder(id)) {
      r.classList.add("qld-flash");
      setTimeout(() => r.classList.remove("qld-flash"), 1800);
    }
  }
  function summary(need, track, lateShown) {
    let el = document.getElementById("qld-summary");
    if (!el) {
      el = document.createElement("div");
      el.id = "qld-summary";
      document.body.appendChild(el);
    }
    const lateAll = Object.keys(late).length;
    el.className = need.length || track.length || lateAll ? "" : "qld-allok";
    el.replaceChildren();
    const item = (n, text, kind, ids) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "qld-sum-item" + (n ? " qld-sum-hot" : "");
      b.innerHTML = "<b></b> ";
      b.firstChild.textContent = String(n);
      b.append(text);
      b.title = n ? "Bấm để nhảy tới từng đơn" : "";
      b.addEventListener("click", () => goTo(kind, ids));
      return b;
    };
    el.append(item(need.length, "đơn chưa get", "need", need), item(track.length, "đơn cần add tracking", "track", track));
    if (lateAll) {
      const lb = item(lateAll, "đơn quá " + lateDays + " ngày chưa có tracking", "late", lateShown);
      lb.classList.add("qld-sum-late");
      if (lateAll > lateShown.length) lb.title = lateShown.length ? "Bấm để nhảy tới đơn đang hiện trên trang (" + lateShown.length + "/" + lateAll + ")" : "Các đơn này không nằm trong trang đang xem";
      el.append(lb);
    }
    const note = document.createElement("span");
    note.className = "qld-sum-note";
    note.textContent = "trên trang này";
    el.append(note);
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
