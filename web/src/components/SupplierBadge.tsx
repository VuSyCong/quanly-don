import { supplierLabel } from "@/lib/products";

/** Nhãn phôi của 1 món: đã chọn supplier nào / chưa chọn / supplier không có màu-size này / phôi đã tắt. */
export function SupplierBadge({ pt, ok }: { pt: { supplier: string; name: string; providerTitle?: string | null; active?: boolean } | null; ok: boolean }) {
  if (!pt) return <span className="badge bad">Chưa chọn supplier</span>;
  if (!ok) return <span className="badge bad" title={supplierLabel(pt)}>Supplier không có màu/size này</span>;
  if (pt.active === false) return <span className="badge warn" title="Phôi này đang tắt trong Loại phôi — nên đổi phôi khác">Phôi đã tắt: {supplierLabel(pt)}</span>;
  return <span className="badge good">Đã chọn supplier: {supplierLabel(pt)}</span>;
}
