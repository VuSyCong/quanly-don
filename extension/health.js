// Sức khoẻ acc: trên trang CBT Performance Dashboard (export.dashboard.ebay.com) tự đọc
// trạng thái BBE, Shipping Service Standard, cấp người bán, Service metrics rồi gửi về web.
(function () {
  const Q = window.QLD;
  if (!Q || window.__qldHealth) return;
  window.__qldHealth = true;

  const txt = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : "");
  const ownText = (el) => (el ? [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ").replace(/\s+/g, " ").trim() : "");
  const num = (s) => {
    const m = String(s || "").replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
    return m ? parseFloat(m[0]) : null;
  };
  /** "0.4%" + "( 1/243 )" → { rate, num, den } */
  function ratio(cell) {
    const t = txt(cell);
    const f = t.match(/\(\s*(\d+)\s*\/\s*(\d+)\s*\)/);
    return { rate: num(t) ?? 0, num: f ? +f[1] : 0, den: f ? +f[2] : 0 };
  }
  const status = (pane) => {
    const b = pane && [...pane.querySelectorAll("b")].find((x) => /your status is/i.test(x.textContent));
    return b ? txt(b.querySelector("span")) || txt(b).replace(/.*your status is:?/i, "").trim() : "";
  };
  const after = (pane, re) => {
    const m = txt(pane).match(re);
    return m ? m[1].trim() : undefined;
  };

  function parse(doc) {
    const d = {};
    d.user = txt(doc.querySelector(".head-nav .layout span")) || undefined;

    const bbe = doc.querySelector('.pane[data-policy-id="bbe"]');
    if (bbe && bbe.querySelector("tbody tr")) {
      const KEY = [[/not received|INR/i, "INR", "INR"], [/not as described|SNAD/i, "SNAD", "SNAD"], [/unfulfilled/i, "UNFULFILLED", "Unfulfilled"]];
      d.bbe = {
        status: status(bbe),
        next: after(bbe, /Next Evaluation Date:?\s*([\d-]{10})/i),
        rows: [...bbe.querySelectorAll("tbody tr")]
          .map((tr) => {
            const td = tr.querySelectorAll("td");
            const title = txt(tr.querySelector(".font-bold")) || txt(td[0]);
            const k = KEY.find((x) => x[0].test(title));
            return {
              key: k ? k[1] : title.slice(0, 40),
              label: k ? k[2] : title.slice(0, 40),
              ratio: ratio(td[1]),
              market: num(txt(td[2])),
              window: (txt(td[0]).match(/(\d{4}-\d{2}-\d{2}\s*-\s*\d{4}-\d{2}-\d{2})/) || [])[1],
            };
          })
          .filter((r) => r.label),
      };
    }

    const ship = doc.querySelector('.pane[data-policy-id="hisShippingStandard"]');
    if (ship && ship.querySelector("tbody tr")) {
      d.ship = {
        status: status(ship),
        window: after(ship, /Evaluation window:?\s*([\d-]{10}\s*-\s*[\d-]{10})/i),
        next: after(ship, /Next Evaluation Date:?\s*([\d-]{10})/i),
        rows: [...ship.querySelectorAll("tbody tr")]
          .map((tr) => {
            const td = tr.querySelectorAll("td");
            const title = ownText(tr.querySelector(".validtracking-item-title")) || txt(td[0]);
            return { label: title.replace(/^-\s*/, "").slice(0, 60), ascan: ratio(td[1]), ontime: ratio(td[2]) };
          })
          .filter((r) => r.label),
      };
    }

    const lvl = doc.querySelector(".sellerLevel table");
    if (lvl) {
      const sites = [...lvl.querySelectorAll("thead th")].slice(1).map(txt);
      const rows = [...lvl.querySelectorAll("tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map(txt));
      const cur = rows.find((r) => /current/i.test(r[0])) || [];
      const fc = rows.find((r) => /forecast/i.test(r[0])) || [];
      const sl = doc.querySelector(".sellerLevel");
      d.level = { refresh: (txt(sl).match(/refresh date\s*:\s*([\d.]+)/i) || [])[1], sites, current: cur.slice(1), forecast: fc.slice(1) };
    }

    const sm = doc.querySelector(".service-metrics");
    if (sm) {
      const tabs = [...sm.querySelectorAll("table")].map((t) => {
        const rows = [...t.querySelectorAll("tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map(txt));
        const pick = (re) => (rows.find((r) => re.test(r[0])) || []).slice(1).map((x) => num(x) ?? 0);
        return { current: pick(/current/i), forecast: pick(/forecast/i) };
      });
      // Bảng 1: trả hàng không đúng mô tả (INAD) · bảng 2: không nhận được hàng (INR)
      d.metrics = { refresh: (txt(sm).match(/refresh date\s*:\s*([\d.]+)/i) || [])[1], inad: tabs[0], inr: tabs[1] };
    }
    return d;
  }
  window.QLDHealthParse = parse;

  let sent = false;
  async function send(manual) {
    const data = parse(document);
    if (!data.bbe && !data.ship && !data.level) {
      if (manual) Q.toast("Chưa đọc được số trên trang. Đợi trang tải xong rồi bấm lại.", "error");
      return false;
    }
    const r = await Q.api("/api/ext/health", { pageAccount: data.user, data });
    if (!r || !r.ok) {
      Q.toast((r && r.data && r.data.error) || "Không gửi được sức khoẻ acc về web.", "error", 9000);
      return true;
    }
    sent = true;
    const d = r.data;
    const tone = d.risk === "BAD" ? "error" : d.risk === "WARN" ? "warn" : "ok";
    Q.toast(
      d.risk === "OK" ? "✓ Đã gửi sức khoẻ acc về web: mọi chỉ số ổn" : "Đã gửi sức khoẻ acc về web. Cần chú ý: " + (d.reasons || []).join(" · "),
      tone,
      d.risk === "OK" ? 5000 : 12000,
    );
    button();
    return true;
  }

  function button() {
    let b = document.getElementById("qld-health");
    if (!b) {
      b = document.createElement("button");
      b.id = "qld-health";
      b.type = "button";
      b.addEventListener("click", () => send(true));
      document.body.appendChild(b);
    }
    b.textContent = sent ? "✓ Đã gửi sức khoẻ acc · Gửi lại" : "Gửi sức khoẻ acc về web";
  }

  // Trang tải bảng sau khi mở: thử tự gửi trong 30 giây đầu
  let tries = 0;
  const timer = setInterval(async () => {
    tries++;
    if (document.querySelector('.pane[data-policy-id="bbe"] tbody tr') || tries > 15) {
      clearInterval(timer);
      button();
      if (!sent) await send(false);
    }
  }, 2000);
})();
