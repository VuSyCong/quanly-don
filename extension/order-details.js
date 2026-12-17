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

  const srcOf = (i) => i.currentSrc || i.src || i.getAttribute("data-src") || "";
  const isEbayImg = (s) => /i\.ebayimg\.com\/(images|thumbs)\//.test(s);

  /** Ảnh trên trang thuộc đúng sản phẩm: ảnh nằm cùng khối với link tới Item ID đó. */
  function imageForItem(itemId) {
    if (!itemId) return null;
    for (const a of document.querySelectorAll(`a[href*="${itemId}"]`)) {
      let el = a;
      for (let up = 0; el && up < 6; up++, el = el.parentElement) {
        const img = [...el.querySelectorAll("img")].find((i) => isEbayImg(srcOf(i)));
        if (img) return srcOf(img);
      }
    }
    return null;
  }

  /**
   * Trạng thái huỷ trên trang chi tiết: đọc tiêu đề/khối trạng thái đơn (không đọc nút "Cancel order" có sẵn ở mọi đơn).
   * CANCELED = đơn đã huỷ, REQUESTED = khách đang xin huỷ, null = bình thường.
   */
  function cancelState() {
    const boxes = [...document.querySelectorAll('.status-summary, .summary-info, [class*="status-summary"], [class*="order-status"]')];
    const heads = [...document.querySelectorAll("h1, h2")].slice(0, 6);
    const text = [...boxes, ...heads].map((e) => (e.textContent || "").replace(/\s+/g, " ").trim()).join(" | ");
    if (/cancell?ation request(ed)?|request(ed|s)? to cancel|asked to cancel|wants to cancel|cancel request/i.test(text)) return "REQUESTED";
    if (/(^|\| )(order )?cancell?ed\b|order (was |has been )?cancell?ed|this order is cancell?ed/i.test(text)) return "CANCELED";
    return null;
  }

  function collect() {
    const texts = [...document.scripts].map((s) => s.textContent || "").filter((t) => t.includes("$meshorder_C"));
    const order = window.QLDParse.parseOrder(texts);
    if (!order || !order.ebayOrderId) return null;
    order.shipBy = shipByFromDom();
    // Ưu tiên ảnh trong dữ liệu đơn; không có thì tìm ảnh cạnh link sản phẩm. Không đoán bừa ảnh khác trên trang.
    order.items.forEach((it) => (it.imageUrl = it.imageUrl || imageForItem(it.itemId) || null));
    order.items = order.items.filter((it) => it.itemId);
    order.pageAccount = Q.pageAccount();
    order.ebayCancel = cancelState();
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
    const cancel = cancelState();
    if (cancel === "CANCELED") {
      if (k && k.status === "CANCELLED") {
        btn.hidden = true;
        setState("Đơn đã huỷ · web đã ghi Đã huỷ", "muted");
      } else if (k) {
        btn.textContent = "Cập nhật: đơn đã huỷ";
        setState("Web chưa biết đơn này đã huỷ", "warn");
      } else {
        btn.hidden = true;
        setState("Đơn đã huỷ – không cần get", "muted");
      }
      return;
    }
    if (k) {
      btn.textContent = "Cập nhật đơn";
      setState("Đã get · " + (Q.STATUS[k.status] || k.status), "ok");
    } else setState(cancel === "REQUESTED" ? "Khách xin huỷ · chưa get" : "Chưa get", "warn");
  }

  /** Đã get rồi mà eBay báo huỷ: gửi thẳng trạng thái huỷ, không cần chọn phôi lại. */
  async function sendCancel(order) {
    btn.disabled = true;
    btn.textContent = "Đang cập nhật…";
    const r = await Q.api("/api/ext/known", { pageAccount: order.pageAccount, orderIds: [order.ebayOrderId], cancels: { [order.ebayOrderId]: "CANCELED" } });
    btn.disabled = false;
    if (r && r.ok) {
      Q.toast("Đã chuyển đơn " + order.ebayOrderId + " sang Đã huỷ trên web", "ok");
      btn.hidden = true;
      setState("Đơn đã huỷ · web đã ghi Đã huỷ", "muted");
    } else {
      btn.textContent = "Cập nhật: đơn đã huỷ";
      Q.toast((r && r.data && r.data.error) || "Không cập nhật được.", "error", 10000);
    }
  }

  const SIZE_NORMAL = { XSMALL: "XS", SMALL: "S", MEDIUM: "M", LARGE: "L", XLARGE: "XL", XXL: "2XL", XXXL: "3XL", XXXXL: "4XL", XXXXXL: "5XL" };
  function sizeOf(variation) {
    const m = (variation || "").match(/size[s]?\s*[:=]\s*([^,;]+)/i);
    if (!m) return "";
    const k = m[1].trim().toUpperCase().replace(/\s+/g, "");
    return SIZE_NORMAL[k] || k;
  }

  /** Hộp chọn phôi + màu + size cho từng sản phẩm. Trả về mảng lựa chọn, hoặc null nếu huỷ. */
  function pickOptions(order, prep) {
    return new Promise((resolve) => {
      const types = prep.productTypes || [];
      const overlay = document.createElement("div");
      overlay.id = "qld-modal";
      const box = document.createElement("div");
      box.className = "qld-box";
      box.innerHTML = '<h3>Get đơn ' + order.ebayOrderId + '</h3><p class="qld-sub">Chọn phôi và màu áo cho từng sản phẩm.</p>';
      overlay.appendChild(box);
      const rows = [];

      order.items.forEach((it, idx) => {
        const prev = (prep.existing && prep.existing[it.itemId]) || (prep.presets && prep.presets[it.itemId]) || {};
        const row = document.createElement("div");
        row.className = "qld-item";
        const title = document.createElement("div");
        title.className = "qld-title";
        title.textContent = (order.items.length > 1 ? idx + 1 + ". " : "") + it.title;
        const sub = document.createElement("div");
        sub.className = "qld-sub";
        sub.textContent = [it.variation, "SL " + it.quantity, "Item " + it.itemId].filter(Boolean).join(" · ");
        row.append(title, sub);

        let typeSel = null;
        if (types.length) {
          typeSel = document.createElement("select");
          // Không chọn sẵn phôi: người làm phải tự chọn. Phôi ★ yêu thích nằm nhóm đầu.
          const empty = document.createElement("option");
          empty.value = "";
          empty.textContent = "— Chọn phôi —";
          typeSel.appendChild(empty);
          const addGroup = (label, list) => {
            if (!list.length) return;
            const g = document.createElement("optgroup");
            g.label = label;
            for (const t of list) {
              const o = document.createElement("option");
              o.value = t.id;
              o.textContent = t.name;
              g.appendChild(o);
            }
            typeSel.appendChild(g);
          };
          const fav = types.filter((t) => t.favorite);
          addGroup(fav.length ? "★ Yêu thích" : "Phôi", fav.length ? fav : types);
          if (fav.length) addGroup("Phôi khác", types.filter((t) => !t.favorite));
          typeSel.value = prev.productTypeId && types.some((t) => t.id === prev.productTypeId) ? prev.productTypeId : "";
          const l = document.createElement("label");
          l.textContent = "Phôi";
          l.appendChild(typeSel);
          row.appendChild(l);
        }

        const colorWrap = document.createElement("label");
        colorWrap.textContent = "Màu áo";
        const quick = document.createElement("div");
        quick.className = "qld-quick";
        const input = document.createElement("input");
        input.placeholder = "Gõ màu khác…";
        input.value = prev.color || "";
        const listId = "qld-colors-" + idx;
        const dl = document.createElement("datalist");
        dl.id = listId;
        input.setAttribute("list", listId);
        const warn = document.createElement("div");
        warn.className = "qld-warn";

        const currentType = () => types.find((t) => typeSel && t.id === typeSel.value);
        const refresh = () => {
          const t = currentType();
          dl.innerHTML = "";
          for (const c of (t && t.colors) || []) {
            const o = document.createElement("option");
            o.value = c;
            dl.appendChild(o);
          }
          quick.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.c.toLowerCase() === input.value.trim().toLowerCase()));
          if (typeSel && !typeSel.value) {
            warn.textContent = "Chưa chọn phôi — đơn sẽ chưa đi được tới khi chọn phôi.";
            return;
          }
          const v = input.value.trim().toLowerCase();
          const known = t && t.colors.length ? t.colors.some((c) => c.toLowerCase() === v) : true;
          warn.textContent = v && !known ? "Màu này không có trong phôi đang chọn, fulfill sẽ phải sửa." : "";
        };
        const quickColors = ["Black", "White"];
        if (prev.color && !quickColors.some((c) => c.toLowerCase() === prev.color.toLowerCase())) quickColors.push(prev.color);
        for (const c of quickColors) {
          const b = document.createElement("button");
          b.type = "button";
          b.dataset.c = c;
          b.textContent = c;
          b.addEventListener("click", () => {
            input.value = c;
            refresh();
          });
          quick.appendChild(b);
        }
        quick.append(input, dl);
        colorWrap.append(quick, warn);
        row.appendChild(colorWrap);
        input.addEventListener("input", refresh);
        if (typeSel) typeSel.addEventListener("change", refresh);

        const sizeL = document.createElement("label");
        sizeL.textContent = "Size";
        const sizeIn = document.createElement("input");
        sizeIn.value = (prep.existing && prep.existing[it.itemId] && prep.existing[it.itemId].size) || sizeOf(it.variation);
        sizeIn.style.width = "90px";
        sizeL.appendChild(sizeIn);
        row.appendChild(sizeL);
        box.appendChild(row);
        refresh();
        rows.push({ typeSel, input, sizeIn });
      });

      const err = document.createElement("div");
      err.className = "qld-warn";
      const actions = document.createElement("div");
      actions.className = "qld-actions";
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "qld-btn2";
      cancel.textContent = "Huỷ";
      const ok = document.createElement("button");
      ok.type = "button";
      ok.className = "qld-btn";
      ok.textContent = "Gửi đơn";
      actions.append(cancel, ok);
      box.append(err, actions);
      document.body.appendChild(overlay);
      (rows[0] && rows[0].input).focus();

      const close = (v) => {
        overlay.remove();
        resolve(v);
      };
      cancel.addEventListener("click", () => close(null));
      overlay.addEventListener("click", (e) => e.target === overlay && close(null));
      ok.addEventListener("click", () => {
        const out = rows.map((r) => ({
          productTypeId: r.typeSel ? r.typeSel.value : null,
          color: r.input.value.trim(),
          size: r.sizeIn.value.trim(),
        }));
        if (out.some((o) => !o.color)) {
          err.textContent = "Chọn màu áo cho tất cả sản phẩm.";
          return;
        }
        close(out);
      });
    });
  }

  /**
   * Ảnh chính của listing (ảnh design). Trang đơn chỉ có ảnh của biến thể đã bán,
   * nhiều listing dùng chung 1 ảnh biến thể (ảnh áo mẫu) nên phải lấy ảnh chính từ trang sản phẩm.
   */
  async function listingImage(itemId, avoid) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(`${location.origin}/itm/${itemId}`, { credentials: "include", signal: ctrl.signal });
      if (!res.ok) return null;
      const html = await res.text();
      const og = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
      if (og && /ebayimg\.com/.test(og[1])) return og[1];
      const guidOf = (u) => ((u || "").match(/\/g\/([^/]+)\//) || [])[1];
      const skip = guidOf(avoid);
      const all = html.match(/https:\/\/i\.ebayimg\.com\/images\/g\/[^"'\s\\]+?\/s-l\d+\.(?:jpg|png|webp)/g) || [];
      return all.find((u) => guidOf(u) !== skip) || null;
    } catch (_) {
      return null;
    } finally {
      clearTimeout(t);
    }
  }

  btn.addEventListener("click", async () => {
    const order = collect();
    if (!order) return Q.toast("Không đọc được dữ liệu đơn. Hãy tải lại trang rồi bấm lại.", "error", 8000);
    if (!order.items.length) return Q.toast("Không tìm thấy sản phẩm trong đơn.", "error", 8000);
    if (order.ebayCancel === "CANCELED") return sendCancel(order);
    if (order.ebayCancel === "REQUESTED" && btn.textContent === "Get đơn" && !confirm("Khách đang xin huỷ đơn này. Vẫn get đơn về web?\n(Đơn sẽ vào mục Tạm giữ cho tới khi xử lý yêu cầu huỷ.)")) return;
    btn.disabled = true;
    const label = btn.textContent;
    btn.textContent = "Đang đọc ảnh sản phẩm…";
    await Promise.all(
      order.items.map(async (it) => {
        const main = await listingImage(it.itemId, it.imageUrl);
        if (main) it.imageUrl = main;
      }),
    );
    btn.textContent = label;
    const prep = await Q.api("/api/ext/prepare", {
      pageAccount: order.pageAccount,
      ebayOrderId: order.ebayOrderId,
      itemIds: order.items.map((i) => i.itemId),
    });
    btn.disabled = false;
    if (!prep || !prep.ok) {
      Q.toast((prep && prep.data && prep.data.error) || "Không kết nối được web quản lý.", "error", 10000);
      if (prep && prep.status === 409 && prep.data.mismatch) Q.banner(prep.data.error);
      return;
    }
    const choices = await pickOptions(order, prep.data);
    if (!choices) return;
    order.items.forEach((it, i) => Object.assign(it, choices[i]));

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
