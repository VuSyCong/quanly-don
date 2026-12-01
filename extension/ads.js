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
          if (!onAdsPage) return location.assign("https://www.ebay.com/sh/ads/dashboard");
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
      a.href = "https://www.ebay.com/sh/ads/dashboard";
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

  const money = (el) => {
    if (!el) return 0;
    const inp = el.querySelector("input");
    const raw = inp && inp.value ? inp.value : el.textContent || "";
    const m = raw.replace(/,/g, "").match(/\$?\s*(\d+(?:\.\d+)?)/);
    return m ? parseFloat(m[1]) : 0;
  };

  /** Khoảng ngày đang chọn ở ô thời gian: "11/27/2026 - 11/27/2026" → ["2026-11-27", "2026-11-27"]. */
  function selectedRange() {
    for (const s of document.querySelectorAll(".dash-time-filter button span, .dash-time-filter button")) {
      const m = (s.textContent || "").match(/(\d{2})\/(\d{2})\/(\d{4})\s*-\s*(\d{2})\/(\d{2})\/(\d{4})/);
      if (m) return [m[3] + "-" + m[1] + "-" + m[2], m[6] + "-" + m[4] + "-" + m[5]];
    }
    return null;
  }

  /** Đọc bảng chiến dịch theo tên cột (seller có thể ẩn / đổi thứ tự cột). */
  function readCampaigns() {
    const col = {};
    for (const h of document.querySelectorAll('[role="columnheader"][data-field]')) col[h.getAttribute("data-field")] = h.getAttribute("aria-colindex");
    if (!col.adFees) return { error: "Không thấy cột “Ad fees” trong bảng chiến dịch. Bật cột Ad fees và Total sales (Customize metrics) rồi thử lại." };
    const out = { priorityFee: 0, offsiteFee: 0, adSales: 0, budget: 0, hasBudget: false, campaigns: 0, noSales: !col.sales };
    for (const row of document.querySelectorAll('[role="row"]')) {
      const cell = (f) => (col[f] ? row.querySelector('[role="cell"][data-colindex="' + col[f] + '"]') : null);
      const type = ((cell("adType") || {}).textContent || "").trim();
      if (!type) continue;
      const isP = /priority/i.test(type);
      const isO = /offsite/i.test(type);
      if (!isP && !isO) continue; // General, Promoted Stores… bỏ qua
      out.campaigns++;
      const fee = money(cell("adFees"));
      if (isP) out.priorityFee += fee;
      else out.offsiteFee += fee;
      out.adSales += money(cell("sales"));
      const status = ((cell("campaignStatus") || {}).textContent || "").trim();
      const bud = cell("dailyBudget");
      if (bud && /active/i.test(status)) {
        const v = money(bud);
        if (v > 0) {
          out.budget += v;
          out.hasBudget = true;
        }
      }
    }
    const next = document.querySelector('button[aria-label="Next page"]:not([disabled]):not([aria-disabled="true"])');
    if (next) out.morePages = true;
    return out;
  }

  const r2 = (n) => Math.round(n * 100) / 100;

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
    const msg =
      "Gửi ads " + (from === to ? "ngày " + dm(from) : "từ " + dm(from) + " đến " + dm(to) + " (" + days + " ngày, web chia đều cho từng ngày)") + ":\n" +
      "Priority $" + r2(c.priorityFee).toFixed(2) + " · Offsite $" + r2(c.offsiteFee).toFixed(2) + "\n" +
      "Doanh số từ ads $" + r2(c.adSales).toFixed(2) + (fee > 0 ? " · ROAS " + (c.adSales / fee).toFixed(2) : "") +
      (c.hasBudget ? "\nNgân sách / ngày $" + r2(c.budget).toFixed(2) : "") +
      (c.noSales ? "\n(Không thấy cột Total sales nên không tính được ROAS)" : "");
    if (c.campaigns && !window.confirm(msg)) return;
    const res = await Q.api("/api/ext/ads", {
      pageAccount: Q.pageAccount(),
      from,
      to,
      priorityFee: r2(c.priorityFee),
      offsiteFee: r2(c.offsiteFee),
      adSales: r2(c.adSales),
      budget: c.hasBudget ? r2(c.budget) : null,
      campaigns: c.campaigns,
    });
    if (res && res.status === 409) return Q.banner(res.data.error);
    if (!res || !res.ok) return Q.toast((res && res.data && res.data.error) || "Không gửi được ads về web.", "warn", 8000);
    Q.toast("Đã gửi ads " + (from === to ? "ngày " + dm(from) : dm(from) + " → " + dm(to)) + " về web.", "ok", 5000);
    missing = res.data.missing || [];
    render();
  }

  check();
})();
