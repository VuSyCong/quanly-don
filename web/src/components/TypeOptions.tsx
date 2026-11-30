/** Các <option> phôi: nhóm ★ Yêu thích lên đầu, rồi các phôi khác. */
export function TypeOptions({ types }: { types: { id: string; name: string; favorite?: boolean }[] }) {
  const fav = types.filter((t) => t.favorite);
  const rest = types.filter((t) => !t.favorite);
  const opts = (list: typeof types) =>
    list.map((t) => (
      <option key={t.id} value={t.id}>
        {t.name}
      </option>
    ));
  if (!fav.length) return <>{opts(rest)}</>;
  return (
    <>
      <optgroup label="★ Yêu thích">{opts(fav)}</optgroup>
      {rest.length > 0 && <optgroup label="Phôi khác">{opts(rest)}</optgroup>}
    </>
  );
}
