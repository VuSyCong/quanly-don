/** Mỗi lần chuyển trang: nội dung trượt nhẹ vào (cảm giác như app). */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="pagein">{children}</div>;
}
