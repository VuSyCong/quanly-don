// Đổi tên nước (eBay ghi "United States") sang mã ISO 2 ký tự (Printify cần "US").
const ALIASES: Record<string, string> = {
  "united states": "US", usa: "US", "united states of america": "US", "u.s.a.": "US",
  "united kingdom": "GB", uk: "GB", "great britain": "GB", england: "GB",
  "puerto rico": "PR", "south korea": "KR", "korea, south": "KR", russia: "RU", vietnam: "VN", "viet nam": "VN",
};

let table: Map<string, string> | null = null;
function build() {
  const names = new Intl.DisplayNames(["en"], { type: "region" });
  const m = new Map<string, string>();
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  for (const a of A)
    for (const b of A) {
      const code = a + b;
      try {
        const n = names.of(code);
        if (n && n !== code) m.set(n.toLowerCase(), code);
      } catch {}
    }
  return m;
}

export function countryCode(name: string | null | undefined): string | null {
  if (!name) return null;
  const s = name.trim();
  if (/^[A-Za-z]{2}$/.test(s)) return s.toUpperCase();
  const k = s.toLowerCase();
  if (ALIASES[k]) return ALIASES[k];
  table ??= build();
  return table.get(k) ?? null;
}
