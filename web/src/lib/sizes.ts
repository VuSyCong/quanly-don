// Lấy size từ variation eBay ("Sizes: XL", "Size=2XL", "Color: Black, Size: XXL") và chuẩn hoá theo Printify.
const NORMAL: Record<string, string> = {
  XSMALL: "XS", "X-SMALL": "XS", EXTRASMALL: "XS", SMALL: "S", MEDIUM: "M", LARGE: "L",
  XLARGE: "XL", "X-LARGE": "XL", XXL: "2XL", "2X": "2XL", XXXL: "3XL", "3X": "3XL",
  XXXXL: "4XL", "4X": "4XL", XXXXXL: "5XL", "5X": "5XL",
};

export function normalizeSize(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const k = raw.trim().toUpperCase().replace(/\s+/g, "");
  return NORMAL[k] ?? k;
}

export function sizeFromVariation(variation: string | null | undefined): string | null {
  if (!variation) return null;
  const m = variation.match(/size[s]?\s*[:=]\s*([^,;]+)/i);
  return normalizeSize(m ? m[1] : null);
}

export function colorFromVariation(variation: string | null | undefined): string | null {
  if (!variation) return null;
  const m = variation.match(/colou?r[s]?\s*[:=]\s*([^,;]+)/i);
  return m ? m[1].trim() : null;
}
