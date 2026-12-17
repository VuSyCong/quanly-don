// Đổi chữ hạn ship của eBay ("Dec 4 at 11:59pm PST", "Dec 4") thành thời điểm cụ thể.
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const TZ: Record<string, number> = {
  PST: -8, PDT: -7, MST: -7, MDT: -6, CST: -6, CDT: -5, EST: -5, EDT: -4, GMT: 0, UTC: 0, BST: 1,
  // eBay Úc
  AEST: 10, AEDT: 11, ACST: 9.5, ACDT: 10.5, AWST: 8,
};
const TZ_RE = "(PST|PDT|MST|MDT|CST|CDT|EST|EDT|GMT|UTC|BST|AEST|AEDT|ACST|ACDT|AWST)";
const TIME_RE = "(?:\\s+at\\s+(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm))?";

export function parseShipBy(text: string | null | undefined, ref: Date): Date | null {
  if (!text) return null;
  // Mỹ: "Dec 4 at 11:59pm PST" · Úc/Anh: "4 Dec at 11:59pm AEDT", "16 Dec 2026"
  const us = text.match(new RegExp("([A-Za-z]{3})[a-z]*\\.?\\s+(\\d{1,2})(?!\\d)(?:,?\\s*(\\d{4}))?" + TIME_RE + "\\s*" + TZ_RE + "?", "i"));
  const au = us && MONTHS.includes(us[1].toLowerCase()) ? null : text.match(new RegExp("(\\d{1,2})\\s+([A-Za-z]{3})[a-z]*\\.?(?:,?\\s*(\\d{4}))?" + TIME_RE + "\\s*" + TZ_RE + "?", "i"));
  const m = au ? [au[0], au[2], au[1], au[3], au[4], au[5], au[6], au[7]] : us;
  if (!m) return null;
  const mon = MONTHS.indexOf(m[1].toLowerCase());
  if (mon < 0) return null;
  const day = Number(m[2]);
  let hour = 23;
  let min = 59;
  if (m[4]) {
    hour = Number(m[4]) % 12 + (m[6]?.toLowerCase() === "pm" ? 12 : 0);
    min = Number(m[5] ?? 0);
  }
  const off = TZ[(m[7] ?? (au ? "AEDT" : "PST")).toUpperCase()] ?? -8;
  let year = m[3] ? Number(m[3]) : ref.getUTCFullYear();
  const make = (y: number) => new Date(Date.UTC(y, mon, day, hour, min) - off * 3600_000);
  let d = make(year);
  // Hạn ship luôn sau ngày bán: nếu ra ngày quá xa trong quá khứ thì là năm sau (đơn cuối năm)
  if (!m[3] && d.getTime() < ref.getTime() - 60 * 86400_000) d = make(++year);
  return d;
}

export function shipRef(soldDate: string | null | undefined, createdAt?: Date | null) {
  const s = soldDate ? Date.parse(soldDate) : NaN;
  return Number.isFinite(s) ? new Date(s) : (createdAt ?? new Date());
}
