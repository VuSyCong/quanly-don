// Đọc dữ liệu đơn từ trang Order details của eBay.
// Trang nhúng sẵn dữ liệu dạng JSON trong các thẻ <script> ($meshorder_C=...concat({...})),
// nên đọc từ đó chính xác hơn đọc chữ trên giao diện.
(function (root) {
  const MARKER = "$meshorder_C=(window.$meshorder_C||[]).concat(";

  /** Cắt đúng một khối JSON bắt đầu tại vị trí start (dấu { hoặc [). */
  function sliceJson(s, start) {
    let depth = 0, inStr = false, esc = false;
    for (let i = start; i < s.length; i++) {
      const c = s[i];
      if (inStr) {
        if (esc) esc = false;
        else if (c === "\\") esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') inStr = true;
      else if (c === "{" || c === "[") depth++;
      else if (c === "}" || c === "]") {
        depth--;
        if (depth === 0) return s.slice(start, i + 1);
      }
    }
    return null;
  }

  function chunksFrom(texts) {
    const out = [];
    for (const t of texts) {
      let i = t.indexOf(MARKER);
      while (i !== -1) {
        const start = i + MARKER.length;
        const js = sliceJson(t, start);
        if (js) {
          try { out.push(JSON.parse(js)); } catch (_) { /* bỏ qua khối lỗi */ }
        }
        i = t.indexOf(MARKER, start);
      }
    }
    return out;
  }

  function findAll(o, pred, acc = []) {
    if (Array.isArray(o)) o.forEach((v) => findAll(v, pred, acc));
    else if (o && typeof o === "object") {
      if (pred(o)) acc.push(o);
      for (const k in o) findAll(o[k], pred, acc);
    }
    return acc;
  }
  const byType = (root, t) => findAll(root, (d) => d._type === t);

  /** Link ảnh eBay đầu tiên nằm trong một khối dữ liệu (ảnh của chính sản phẩm). */
  function firstImage(o) {
    const IMG = /^https?:\/\/i\.ebayimg\.com\/(images|thumbs)\//;
    let found = null;
    (function walk(v) {
      if (found || v == null) return;
      if (typeof v === "string") {
        if (IMG.test(v)) found = v;
      } else if (Array.isArray(v)) v.forEach(walk);
      else if (typeof v === "object") for (const k in v) walk(v[k]);
    })(o);
    return found;
  }

  /** Ghép chữ từ một đối tượng hiển thị của eBay (textSpans / text / value...). */
  function text(o) {
    if (o == null) return null;
    if (typeof o === "string") return o;
    if (Array.isArray(o)) return o.map(text).filter(Boolean).join(" ");
    if (o.textSpans) return o.textSpans.map((s) => s.text || "").join("");
    if (typeof o.text === "string") return o.text;
    if (o.text) return text(o.text);
    if (o.value) return text(o.value);
    if (o.values) return text(o.values[0]);
    return null;
  }
  const clean = (s) => (s == null ? null : String(s).replace(/\s+/g, " ").trim() || null);

  function money(s) {
    if (!s) return { amount: null, currency: null };
    const str = String(s).replace(/,/g, "");
    const m = str.match(/-?\d+(\.\d+)?/);
    let currency = "USD";
    if (/AU\s*\$/i.test(str)) currency = "AUD";
    else if (/C\s*\$/i.test(str)) currency = "CAD";
    else if (/£|GBP/.test(str)) currency = "GBP";
    else if (/€|EUR/.test(str)) currency = "EUR";
    return { amount: m ? Number(m[0]) : null, currency };
  }

  function parseAddress(ship) {
    const r = { shipName: null, address1: null, address2: null, city: null, state: null, postalCode: null, country: null };
    const items = (ship && ship.displayAddressItems) || [];
    const lines = [];
    for (const it of items) {
      const spans = it.textSpans || [];
      const tpl = (name) => spans.find((s) => s.template === name);
      if (tpl("COPY_NAME")) r.shipName = clean(tpl("COPY_NAME").text);
      else if (tpl("COPY_CITY") || tpl("COPY_POSTAL_CODE") || tpl("COPY_STATE")) {
        r.city = clean(tpl("COPY_CITY") && tpl("COPY_CITY").text);
        r.state = clean(tpl("COPY_STATE") && tpl("COPY_STATE").text);
        r.postalCode = clean(tpl("COPY_POSTAL_CODE") && tpl("COPY_POSTAL_CODE").text);
      } else if (tpl("COPY_COUNTRY")) r.country = clean(tpl("COPY_COUNTRY").text);
      else lines.push(clean(text(it)));
    }
    r.address1 = lines[0] || null;
    r.address2 = lines.slice(1).filter(Boolean).join(", ") || null;
    return r;
  }

  function parseItems(root) {
    return byType(root, "LineItemCard").map((card) => {
      const info = card.lineItemCardInfo || {};
      const params = (findAll(card, (d) => d.transactionId && d.listingId)[0]) || {};
      let itemId = params.listingId || null;
      if (!itemId) {
        const m = (text(info.displayItemId) || "").match(/\d{6,}/);
        itemId = m ? m[0] : null;
      }
      const variation = (info.aspectValuesList || []).map((a) => clean(text(a))).filter(Boolean).join(", ") || null;
      const qty = parseInt(text(card.quantity) || "1", 10);
      return {
        itemId,
        transactionId: params.transactionId || null,
        variationId: params.variationId || null,
        title: clean(text(info.title)) || "",
        // Ảnh lấy ngay trong dữ liệu của sản phẩm đó (không lấy ảnh đầu tiên trên trang)
        imageUrl: firstImage(card),
        variation,
        quantity: Number.isFinite(qty) && qty > 0 ? qty : 1,
        price: money(text(card.soldPrice)).amount,
      };
    });
  }

  /** texts: nội dung các thẻ script; trả về dữ liệu đơn theo đúng định dạng web cần. */
  function parseOrder(texts) {
    const root = chunksFrom(texts);
    const info = byType(root, "OrderInfoModule")[0];
    if (!info) return null;
    const ship = byType(root, "ShippingInfoModule")[0] || {};
    const pay = byType(root, "PaymentInfoModule")[0] || {};
    const noteMod = byType(root, "BuyerNoteModule")[0];
    const buyer = info.buyer || {};
    const total = money(text(pay.buyerPaid && pay.buyerPaid.total && pay.buyerPaid.total.amount));
    const earn = money(text(pay.earnings && pay.earnings.total && pay.earnings.total.amount));
    const username = clean(text(buyer.loginName));
    return {
      ebayOrderId: clean(text(info.orderNumber)),
      salesRecord: clean(text(info.salesRecordNumber)),
      soldDate: clean(text(info.dateSold)),
      paidDate: clean(text(info.datePaid)),
      buyerName: clean(text(buyer.displayName)),
      buyerUsername: username ? username.replace(/\s*\(\d+\)\s*$/, "") : null,
      ...parseAddress(ship.shippingAddress),
      phone: clean(text(ship.phone)),
      shippingService: clean(text(ship.shippingMethod)),
      orderTotal: total.amount,
      earnings: earn.amount,
      currency: earn.currency || total.currency,
      // Site AU: khách trả AU $, earnings vẫn US $
      buyerCurrency: total.currency || earn.currency,
      buyerNote: noteMod ? (text(noteMod.note) || "").trim() || null : null,
      items: parseItems(root),
    };
  }

  root.QLDParse = { parseOrder, sliceJson };
  if (typeof module !== "undefined") module.exports = root.QLDParse;
})(typeof window !== "undefined" ? window : globalThis);
