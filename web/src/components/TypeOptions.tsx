/** Các <option> phôi: nhóm ★ Yêu thích lên đầu, rồi các phôi khác, phôi đã tắt ở cuối. */
export function TypeOptions({ types }: { types: { id: string; name: string; favorite?: boolean; inactive?: boolean }[] }) {
  const fav = types.filter((t) => t.favorite && !t.inactive);
  const rest = types.filter((t) => !t.favorite && !t.inactive);
  const off = types.filter((t) => t.inactive);
  const opts = (list: typeof types) =>
    list.map((t) => (
      <option key={t.id} value={t.id}>
        {t.name}
      </option>
    ));
  if (!fav.length && !off.length) return <>{opts(rest)}</>;
  return (
    <>
      {fav.length > 0 && <optgroup label="★ Yêu thích">{opts(fav)}</optgroup>}
      {rest.length > 0 && <optgroup label={fav.length ? "Phôi khác" : "Phôi"}>{opts(rest)}</optgroup>}
      {off.length > 0 && <optgroup label="Đã tắt (nên đổi phôi khác)">{opts(off)}</optgroup>}
    </>
  );
}
