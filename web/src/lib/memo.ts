// Nhớ tạm kết quả tính tốn kém (số trên menu, chuông…) trong vài chục giây, dùng chung cho mọi lần tải trang.
// Mỗi lần chuyển trang trước đây đều đếm lại hết → chậm khi nhiều đơn. Thao tác làm đổi số thì gọi bustMemo().
const g = globalThis as unknown as { __qldMemo?: Map<string, { at: number; ttl: number; p: Promise<unknown> }> };
const store = (g.__qldMemo ??= new Map());

export function memo<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = store.get(key);
  if (hit && now - hit.at < hit.ttl) return hit.p as Promise<T>;
  const p = fn().catch((e) => {
    store.delete(key);
    throw e;
  });
  store.set(key, { at: now, ttl: ttlMs, p });
  if (store.size > 2000) for (const [k, v] of store) if (now - v.at > v.ttl) store.delete(k);
  return p;
}

/** Xoá số đã nhớ (sau thao tác làm đổi số): tất cả, hoặc các khoá bắt đầu bằng prefix. */
export function bustMemo(prefix?: string) {
  if (!prefix) return store.clear();
  for (const k of store.keys()) if (k.startsWith(prefix)) store.delete(k);
}

export const COUNT_TTL = 20_000;
