// Dùng chung cho các trang eBay.
window.QLD = {
  api(path, body) {
    return new Promise((resolve) => chrome.runtime.sendMessage({ type: "api", path, body }, resolve));
  },
  /** Tên acc eBay đang đăng nhập trên trang (góc Seller Hub). */
  pageAccount() {
    const a =
      document.querySelector(".shui-header__user-profile a.shui-header__link") ||
      document.querySelector("a.shui-header__link") ||
      document.querySelector('.gh-identity-signed-in__user-ratings a[href*="/usr/"]');
    if (a) {
      const t = a.firstChild && a.firstChild.nodeType === 3 ? a.firstChild.textContent : a.textContent;
      if (t && t.trim()) return t.trim();
      const m = (a.getAttribute("href") || "").match(/\/usr\/([^/?#]+)/);
      if (m) return decodeURIComponent(m[1]);
    }
    return undefined;
  },
  toast(text, tone = "info", ms = 5000) {
    let box = document.getElementById("qld-toasts");
    if (!box) {
      box = document.createElement("div");
      box.id = "qld-toasts";
      document.body.appendChild(box);
    }
    const el = document.createElement("div");
    el.className = "qld-toast qld-" + tone;
    el.textContent = text;
    box.appendChild(el);
    setTimeout(() => el.remove(), ms);
  },
  banner(text) {
    let el = document.getElementById("qld-banner");
    if (!text) return el && el.remove();
    if (!el) {
      el = document.createElement("div");
      el.id = "qld-banner";
      document.body.appendChild(el);
    }
    el.textContent = text;
  },
  STATUS: {
    NEW: "Chờ xác nhận design", NO_DESIGN: "Chưa có design", DESIGNING: "Đang làm design", CHECKING: "Chờ check design",
    READY: "Đủ điều kiện đi đơn", DRAFTED: "Đã tạo nháp", PRODUCING: "Đang sản xuất", TRACKED: "Có tracking",
    ADDED: "Đã add tracking", DONE: "Hoàn tất", ON_HOLD: "Tạm giữ", FAILED: "Lỗi", CANCELLED: "Đã huỷ",
  },
};
