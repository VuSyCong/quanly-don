// Mã màu gần đúng của các màu áo phổ biến (Gildan, Comfort Colors…) để xem design trên nền màu áo.
const HEX: Record<string, string> = {
  black: "#121212", white: "#ffffff", sand: "#d9cbb0", navy: "#1f2a44", "sport grey": "#a2a2a2", "sport gray": "#a2a2a2",
  ash: "#d6d6d2", "ash grey": "#d6d6d2", charcoal: "#474a4f", "dark heather": "#4b4e52", "heather grey": "#a7a8aa",
  red: "#c8102e", "cardinal red": "#8a1c2b", maroon: "#5b1f2b", royal: "#1d4f91", "royal blue": "#1d4f91",
  "light blue": "#a9c7e3", "carolina blue": "#7ba4db", "forest green": "#2f4a32", "military green": "#5c6138",
  "irish green": "#1d9a50", "kelly green": "#1d9a50", orange: "#f26b1d", gold: "#f2b134", "daisy": "#f6d34c",
  purple: "#4b2e83", "light pink": "#f3c5d0", pink: "#f3a6bf", natural: "#efe6d1", ivory: "#f4efe1", "tan": "#c9b28d",
  "brown": "#5a3e2b", "dark chocolate": "#3b2a22", "safety green": "#c6e23a", "safety orange": "#ff6a13",
  "ice grey": "#c9cacb", "graphite heather": "#6b6d70", "pepper": "#5f5e5c", "denim": "#516b8a", "blue jean": "#6a85a6",
  "true navy": "#273145", "moss": "#7a7b4f", "chambray": "#a9bdd1", "berry": "#7d2c4c", "seafoam": "#8fc7b5",
};

export function colorHex(name: string | null | undefined): string | null {
  if (!name) return null;
  return HEX[name.trim().toLowerCase()] ?? null;
}
