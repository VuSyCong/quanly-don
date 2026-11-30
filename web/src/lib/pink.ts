// Gọi API PinkDesign (bên làm design). Giới hạn 2 yêu cầu / giây nên các lời gọi được xếp hàng cách nhau ~0.6s.
import { pinkToken } from "./settings";

const BASE = () => (process.env.PINK_API_BASE ?? "https://hub.pinkdesign.io/api").replace(/\/+$/, "");

export class PinkError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

let last = 0;
async function throttle() {
  const wait = last + 600 - Date.now();
  last = Math.max(Date.now(), last + 600);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
}

export async function pinkFetch<T>(path: string, init?: { method?: string; body?: unknown; token?: string }): Promise<T> {
  const token = init?.token ?? (await pinkToken());
  if (!token) throw new PinkError("Chưa nhập API key PinkDesign (Admin → Kết nối PinkDesign).", 0);
  for (let attempt = 0; attempt < 3; attempt++) {
    await throttle();
    const res = await fetch(BASE() + path, {
      method: init?.method ?? "GET",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
    });
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, 1500));
      continue;
    }
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (!res.ok) {
      const d = data as { message?: string; error?: string } | null;
      throw new PinkError(`PinkDesign báo lỗi: ${(d && (d.message || d.error)) || `HTTP ${res.status}`}`, res.status);
    }
    return data as T;
  }
  throw new PinkError("PinkDesign đang giới hạn tốc độ (429), thử lại sau.", 429);
}

export type PinkBoard = { id: string; title: string };
export type PinkProductType = { key: string; title: string };
export type PinkTask = {
  task_id?: string;
  ref_id: string;
  title?: string;
  task_status?: string;
  amount?: number | string;
  pink?: number | string;
  designs?: string;
  images?: string[];
  design_files?: string[];
};

export const boardList = async (token?: string) => (await pinkFetch<{ data: PinkBoard[] }>("/board_list", { token })).data ?? [];
export const productTypeList = async () => (await pinkFetch<{ data: PinkProductType[] }>("/product_type_list")).data ?? [];
export const createTask = (body: unknown) => pinkFetch<{ message: string; ref_id: string }>("/create_task", { method: "POST", body });
export const getTask = async (ref: string) => (await pinkFetch<{ data: PinkTask }>(`/${encodeURIComponent(ref)}/status`)).data;
export const setTaskStatus = (ref: string, status: "done" | "needfix" | "inreview") =>
  pinkFetch(`/${encodeURIComponent(ref)}/status`, { method: "POST", body: { status } });
export const commentTask = (ref: string, message: string, attachments?: string[]) =>
  pinkFetch(`/${encodeURIComponent(ref)}/comment`, { method: "POST", body: { message, ...(attachments?.length ? { attachments: attachments.slice(0, 5) } : {}) } });

export const PINK_STATUS_LABEL: Record<string, string> = {
  draft: "Nháp",
  new: "Mới",
  todo: "Chờ làm",
  doing: "Đang làm",
  pink_check: "Pink đang kiểm tra",
  inreview: "Chờ bạn kiểm tra",
  needfix: "Đang sửa",
  done: "Xong",
  archived: "Lưu trữ",
  cancelled: "Pink đã huỷ task",
};
