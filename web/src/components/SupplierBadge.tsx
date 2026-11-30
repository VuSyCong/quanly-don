import { supplierLabel } from "@/lib/products";

/** Nhãn phôi của 1 món: đã chọn supplier nào / chưa chọn / supplier không có màu-size này. */
export function SupplierBadge({ pt, ok }: { pt: { supplier: string; name: string; providerTitle?: string | null } | null; ok: boolean }) {
  if (!pt) return <span className="badge bad">Chưa chọn supplier</span>;
  if (!ok) return <span className="badge bad" title={supplierLabel(pt)}>Supplier không có màu/size này</span>;
  return <span className="badge good">✓ Đã chọn supplier: {supplierLabel(pt)}</span>;
}
