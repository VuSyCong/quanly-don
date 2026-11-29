/** Khung xám nhấp nháy trong lúc trang đang tải. */
export default function Loading() {
  const rows = [72, 58, 80, 64, 70, 55, 76, 62];
  return (
    <div aria-busy="true" aria-label="Đang tải" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div className="skel" style={{ height: 26, width: 220 }} />
      <div className="skel" style={{ height: 14, width: 360 }} />
      <div className="tablewrap" style={{ padding: "6px 0" }}>
        {rows.map((w, i) => (
          <div key={i} className="skelrow">
            <div className="skel" style={{ width: 16, height: 16, borderRadius: 4 }} />
            <div className="skel" style={{ width: 40, height: 40 }} />
            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8 }}>
              <div className="skel" style={{ height: 11, width: `${w}%` }} />
              <div className="skel" style={{ height: 9, width: `${w / 2}%` }} />
            </div>
            <div className="skel" style={{ width: 84, height: 22, borderRadius: 999 }} />
          </div>
        ))}
      </div>
    </div>
  );
}
