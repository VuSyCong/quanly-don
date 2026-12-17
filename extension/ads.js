// Quảng cáo eBay:
// - Trên trang Advertising Dashboard: nút "Gửi ads về web" đọc chi phí Priority + Offsite, doanh số từ ads và ngân sách
//   của khoảng ngày đang chọn (bỏ qua General vì eBay đã trừ trong Order earnings).
// - Trên các trang seller: nhắc các ngày còn thiếu ads (hỏi web), để seller không bị sót ngày.
(function () {
  const Q = window.QLD;
  if (!Q || window.__qldAds) return;
  window.__qldAds = true;
  const onAdsPage = /^\/sh\/ads\b/.test(location.pathname);
  const dm = (d) => d.slice(8, 10) + "/" + d.slice(5, 7);
  let missing = null;

  function box() {
    let el = document.getElementById("qld-ads");
    if (!el) {
      el = document.createElement("div");
      el.id = "qld-ads";
      document.body.appendChild(el);
    }
    return el;
  }

  function render() {
    const el = box();
    el.replaceChildren();
    if (missing && missing.length) {
      el.className = "qld-ads-warn";
      const t = document.createElement("span");
      t.className = "qld-ads-text";
      t.textContent =
        missing.length === 1
          ? "Chưa gửi ads ngày " + dm(missing[0]) + ":"
          : "Còn thiếu ads từ " + dm(missing[0]) + " đến " + dm(missing[missing.length - 1]) + " (" + missing.length + " ngày):";
      el.appendChild(t);
      for (const d of missing.slice(0, 10)) {
        const c = document.createElement("button");
        c.type = "button";
        c.className = "qld-ads-day";
        c.textContent = dm(d);
        c.title = "Chọn ngày này trên eBay rồi bấm Gửi ads về web";
        c.addEventListener("click", () => {
          if (!onAdsPage) return location.assign(location.origin + "/sh/ads/dashboard");
          const [y, m, dd] = d.split("-");
          Q.toast("Bấm ô thời gian → Custom → chọn " + m + "/" + dd + "/" + y + " đến " + m + "/" + dd + "/" + y + ", rồi bấm Gửi ads về web", "info", 9000);
        });
        el.appendChild(c);
      }
      if (missing.length > 10) el.append(" …");
    } else if (missing && onAdsPage) {
      el.className = "qld-ads-ok";
      el.textContent = "✓ Ads đã gửi đủ tới hôm qua";
    } else if (!onAdsPage) {
      el.remove();
      return;
    } else {
      el.className = "";
    }
    if (onAdsPage) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "qld-ads-send";
      b.textContent = "Gửi ads về web";
      b.addEventListener("click", send);
      el.appendChild(b);
    } else if (missing && missing.length) {
      const a = document.createElement("a");
      a.href = location.origin + "/sh/ads/dashboard";
      a.className = "qld-ads-send";
      a.textContent = "Mở Advertising";
      el.appendChild(a);
    }
  }

  async function check() {
    const r = await Q.api("/api/ext/ads", { pageAccount: Q.pageAccount(), check: true });
    if (r && r.ok) missing = r.data.missing || [];
    render();
  }

  const r2 = (n) => Math.round(n * 100) / 100;
  /**
   * Chữ của giá trị chính trong ô: lấy đoạn chữ đầu tiên có chữ số.
   * Ô eBay có thể kèm dòng % so với kỳ trước ngay sau giá trị ("3,123,258" + "16.36%"), textContent dính liền
   * thành "3,123,25816.36%" → đọc sai. Nên chỉ đọc đoạn chữ đầu tiên.
   */
  const firstText = (el) => {
    if (!el) return "";
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const t = (n.nodeValue || "").trim();
      if (/\d/.test(t)) return t;
    }
    return "";
  };
  const money = (el) => {
    if (!el) return 0;
    const inp = el.querySelector("input");
    const raw = inp && inp.value ? inp.value : firstText(el);
    const m = raw.replace(/,/g, "").match(/\$?\s*(\d+(?:\.\d+)?)/);
    return m ? parseFloat(m[1]) : 0;
  };

  /**
   * Khoảng ngày đang chọn ở ô thời gian. eBay Mỹ: "11/27/2026 - 11/27/2026" (tháng/ngày);
   * eBay Úc: "27/11/2026 - 27/11/2026" (ngày/tháng) → ["2026-11-27", "2026-11-27"].
   */
  const DAY_FIRST = /\.com\.au$|\.co\.uk$/.test(location.hostname);
  function selectedRange() {
    for (const s of document.querySelectorAll(".dash-time-filter button span, .dash-time-filter button")) {
      const m = (s.textContent || "").match(/(\d{2})\/(\d{2})\/(\d{4})\s*-\s*(\d{2})\/(\d{2})\/(\d{4})/);
      if (!m) continue;
      const iso = (a, b, y) => (DAY_FIRST ? y + "-" + b + "-" + a : y + "-" + a + "-" + b);
      return [iso(m[1], m[2], m[3]), iso(m[4], m[5], m[6])];
    }
    return null;
  }

  /** Đọc bảng Campaign overview theo tên cột (seller có thể ẩn / đổi thứ tự cột). */
  function readCampaigns() {
    const col = {};
    for (const h of document.querySelectorAll('[role="columnheader"][data-field]')) col[h.getAttribute("data-field")] = h.getAttribute("aria-colindex");
    if (!col.adFees) return { error: "Không thấy cột “Ad fees” trong bảng chiến dịch. Bật đủ cột (Customize metrics) rồi thử lại." };
    // eBay Úc mặc định hiện AU $: web cộng phí quảng cáo theo US $ nên không nhận số AU $
    const feeCells = [...document.querySelectorAll('[role="cell"][data-colindex="' + col.adFees + '"]')].map((c) => c.textContent || "");
    if (feeCells.some((t) => /AU\s*\$|A\$/.test(t)))
      return { error: "Bảng quảng cáo đang tính AU $. Đổi Currency preferences sang USD (góc trên bảng quảng cáo) rồi lấy lại." };
    const missingCols = ["sales", "clicks", "impressions", "qtySold"].filter((f) => !col[f]);
    const num = (el) => {
      if (!el) return 0;
      const m = firstText(el).replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
      return m ? parseFloat(m[1]) : 0;
    };
    const rows = [];
    for (const row of document.querySelectorAll('[role="row"]')) {
      const cell = (f) => (col[f] ? row.querySelector('[role="cell"][data-colindex="' + col[f] + '"]') : null);
      const typeText = ((cell("adType") || {}).textContent || "").trim();
      if (!typeText) continue;
      const type = /priority/i.test(typeText) ? "PRIORITY" : /offsite/i.test(typeText) ? "OFFSITE" : /general/i.test(typeText) ? "GENERAL" : null;
      if (!type) continue;
      const status = ((cell("campaignStatus") || {}).textContent || "").trim();
      const active = /active/i.test(status);
      const fees = money(cell("adFees"));
      // Chỉ lấy chiến dịch đang chạy, hoặc đã dừng nhưng ngày đó vẫn có phí
      if (!active && fees <= 0) continue;
      const nameCell = cell("campaignName");
      const name = ((nameCell || {}).textContent || "").trim() || typeText;
      const link = nameCell && nameCell.querySelector("a[href]");
      const idm = link && (link.getAttribute("href") || "").match(/(\d{6,})/);
      const budCell = cell("dailyBudget");
      const bud = budCell ? money(budCell) : 0;
      rows.push({
        key: idm ? idm[1] : type + ":" + name,
        name: name.slice(0, 200),
        type,
        budget: active && bud > 0 ? r2(bud) : null,
        listings: cell("listingId") && /\d/.test(cell("listingId").textContent || "") ? Math.round(num(cell("listingId"))) : null,
        impressions: Math.round(num(cell("impressions"))),
        clicks: Math.round(num(cell("clicks"))),
        sold: Math.round(num(cell("qtySold"))),
        sales: r2(money(cell("sales"))),
        fees: r2(fees),
        limited: /limited by budget/i.test(status),
      });
    }
    const next = document.querySelector('button[aria-label="Next page"]:not([disabled]):not([aria-disabled="true"])');
    const po = rows.filter((x) => x.type !== "GENERAL");
    const sum = (t, k) => po.filter((x) => x.type === t).reduce((a, x) => a + x[k], 0);
    const budgets = po.filter((x) => x.budget);
    return {
      rows,
      morePages: !!next,
      missingCols,
      priorityFee: sum("PRIORITY", "fees"),
      offsiteFee: sum("OFFSITE", "fees"),
      adSales: sum("PRIORITY", "sales") + sum("OFFSITE", "sales"),
      budget: budgets.reduce((a, x) => a + x.budget, 0),
      hasBudget: budgets.length > 0,
      campaigns: po.length,
      noSales: !col.sales,
    };
  }


  async function send() {
    const range = selectedRange();
    if (!range) return Q.toast("Chọn ô thời gian → Custom → chọn đúng ngày cần gửi (vd hôm qua) rồi bấm lại.", "warn", 9000);
    const c = readCampaigns();
    if (c.error) return Q.toast(c.error, "warn", 9000);
    if (c.morePages) return Q.toast("Bảng chiến dịch có nhiều trang. Chọn hiện nhiều dòng hơn (Items per page) để thấy hết chiến dịch rồi gửi lại.", "warn", 9000);
    // Không chạy Priority / Offsite thì vẫn gửi số 0 để web biết ngày đó đã có (không nhắc thiếu nữa)
    if (!c.campaigns && !window.confirm("Không thấy chiến dịch Priority / Offsite nào trong bảng. Gửi phí ads = $0 cho ngày đang chọn?")) return;
    const [from, to] = range;
    const fee = c.priorityFee + c.offsiteFee;
    const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
    if (days > 1 && !window.confirm("Bạn đang chọn " + days + " ngày. Web sẽ CHIA ĐỀU số cho từng ngày nên biểu đồ không đúng thực tế.\nNên chọn từng ngày một (Custom → cùng 1 ngày) rồi gửi.\n\nVẫn gửi cả khoảng?")) return;
    if (c.missingCols.length) Q.toast("Thiếu cột " + c.missingCols.join(", ") + " — bật thêm trong Customize metrics để web có đủ số.", "warn", 8000);
    const res = await Q.api("/api/ext/ads", {
      pageAccount: Q.pageAccount(),
      from,
      to,
      priorityFee: r2(c.priorityFee),
      offsiteFee: r2(c.offsiteFee),
      adSales: r2(c.adSales),
      budget: c.hasBudget ? r2(c.budget) : null,
      campaigns: c.campaigns,
      rows: c.rows,
    });
    if (res && res.status === 409) return Q.banner(res.data.error);
    if (!res || !res.ok) return Q.toast((res && res.data && res.data.error) || "Không gửi được ads về web.", "warn", 8000);
    Q.toast(
      "Đã gửi ads " + (from === to ? "ngày " + dm(from) : dm(from) + " → " + dm(to)) + " · " + c.rows.length + " chiến dịch\n" +
        "Priority $" + r2(c.priorityFee).toFixed(2) + " · Offsite $" + r2(c.offsiteFee).toFixed(2) +
        (fee > 0 && !c.noSales ? " · ROAS " + (c.adSales / fee).toFixed(2) : ""),
      "ok",
      7000,
    );
    missing = res.data.missing || [];
    render();
  }

  check();
})();
