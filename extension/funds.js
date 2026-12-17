// Tiền eBay: trên trang Payments → Summary (ebay.com/mes/summary, ebay.com.au/mes/summary) tự đọc
// Tổng tiền, Có thể rút, Đang xử lý, Đang hold và lịch payout rồi gửi về web.
(function () {
  const Q = window.QLD;
  if (!Q || window.__qldFunds) return;
  window.__qldFunds = true;

  const CUR = "(US\\s*\\$|USD|AU\\s*\\$|AUD|A\\$|\\$)";
  /** Số tiền ngay sau nhãn: "$161.83", "-$3.75", "USD 161.83", "-USD 3.75", "AU $12.00" */
  function moneyAfter(text, label) {
    const re = new RegExp(label + "[^\\d$A-Z-]{0,40}(-)?\\s*" + CUR + "\\s*(-)?\\s*([\\d,]+(?:\\.\\d{1,2})?)", "i");
    const m = text.match(re);
    if (!m) return { value: null, currency: null };
    const v = parseFloat(m[4].replace(/,/g, ""));
    const cur = /AU|A\$/i.test(m[2]) ? "AUD" : "USD";
    return { value: m[1] || m[3] ? -v : v, currency: cur };
  }

  function account() {
    const own = Q.pageAccount();
    if (own) return own;
    // Trang Payments: tên acc là link /usr/… trong .sh-member-badge cạnh chữ "Seller Hub"
    const links = [...document.querySelectorAll('.sh-member-badge a[href*="/usr/"], .shui-sh-header a[href*="/usr/"], .sh-header a[href*="/usr/"]')];
    for (const a of links) {
      const m = (a.getAttribute("href") || "").match(/\/usr\/([^/?#]+)/);
      if (m) return decodeURIComponent(m[1]);
    }
    return undefined;
  }

  function parse() {
    const text = (document.body.innerText || "").replace(/\u00a0/g, " ");
    if (!/your total funds/i.test(text)) return null;
    const total = moneyAfter(text, "Your total funds");
    const available = moneyAfter(text, "Available funds");
    const processing = moneyAfter(text, "Processing");
    const onHold = moneyAfter(text, "On hold");
    const sched = text.match(/Payout schedule:?\s*([A-Za-z][A-Za-z -]{1,20}?)(?:\n|\s{2,}|You |$)/i);
    const currency = [total, available, processing, onHold].map((x) => x.currency).find((c) => c && c !== "USD") || "USD";
    return {
      total: total.value,
      available: available.value,
      processing: processing.value,
      onHold: onHold.value,
      schedule: sched ? sched[1].trim() : null,
      currency,
    };
  }

  let sent = false;
  async function send(manual) {
    const d = parse();
    if (!d || (d.total == null && d.available == null)) {
      if (manual) Q.toast("Chưa đọc được số tiền trên trang. Đợi trang tải xong rồi bấm lại.", "error");
      return false;
    }
    if (d.currency !== "USD") {
      Q.toast("Trang đang hiện tiền " + d.currency + ". Đổi Currency sang USD rồi tải lại trang.", "warn", 10000);
      return true;
    }
    const r = await Q.api("/api/ext/funds", { pageAccount: account(), ...d });
    if (r && r.status === 409) {
      Q.banner(r.data.error);
      return true;
    }
    if (!r || !r.ok) {
      Q.toast((r && r.data && r.data.error) || "Không gửi được tiền eBay về web.", "error", 9000);
      return true;
    }
    sent = true;
    Q.toast("✓ Đã gửi tiền eBay về web", "ok");
    button();
    return true;
  }

  function button() {
    let b = document.getElementById("qld-funds");
    if (!b) {
      b = document.createElement("button");
      b.id = "qld-funds";
      b.type = "button";
      b.addEventListener("click", () => send(true));
      document.body.appendChild(b);
    }
    b.textContent = sent ? "✓ Đã gửi tiền eBay · Gửi lại" : "Gửi tiền eBay về web";
  }

  // Trang tải số sau khi mở: thử tự gửi trong 30 giây đầu
  let tries = 0;
  const timer = setInterval(async () => {
    tries++;
    const ready = /your total funds[\s\S]{0,40}\d/i.test(document.body.innerText || "");
    if (ready || tries > 15) {
      clearInterval(timer);
      button();
      if (!sent && ready) await send(false);
    }
  }, 2000);
})();
