"use client";

import { useActionState, useEffect, useState } from "react";
import { useActionToast } from "@/components/Toast";
import { ShotStrip, useShots } from "@/components/ShotPaste";
import { addNote, buyerAnswer, createIssue, fulfillStep } from "./actions";

type State = { error?: string; ok?: string } | undefined;
type Act = (p: State, fd: FormData) => Promise<State>;

/** Form có dán / chọn ảnh: gắn ảnh vào FormData rồi gọi server action. */
function useShotAction(fn: Act) {
  const [state, action, pending] = useActionState(fn, undefined);
  useActionToast(state);
  const s = useShots();
  useEffect(() => {
    if (state?.ok) s.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  const submit = (fd: FormData) => {
    s.attach(fd);
    action(fd);
  };
  return { state, submit, pending, s };
}

/** Nút "Báo vấn đề" trên trang đơn → mở form tạo phiếu Hỗ trợ khách. */
export function NewIssueForm({ orderId }: { orderId: string }) {
  const [open, setOpen] = useState(false);
  const { state, submit, pending, s } = useShotAction(createIssue);
  if (!open)
    return (
      <button type="button" className="btn small secondary" onClick={() => setOpen(true)}>
        ⚠ Báo vấn đề
      </button>
    );
  return (
    <form action={submit} className="card issueform" {...s.handlers}>
      <input type="hidden" name="orderId" value={orderId} />
      <h3>Báo vấn đề của khách</h3>
      <div className="pickgroup">
        <div className="pickhead">Vấn đề</div>
        <div className="picks">
          <Pick name="type" value="INR" def icon="box" title="Không nhận được hàng" sub="Chưa tới, kẹt, thất lạc" />
          <Pick name="type" value="RETURN" icon="ret" title="Khách muốn trả hàng" sub="Sai màu, sai size, lỗi in…" />
          <Pick name="type" value="OTHER" icon="more" title="Vấn đề khác" sub="Ghi rõ ở dưới" />
        </div>
      </div>
      <div className="pickgroup">
        <div className="pickhead">Khách đã làm gì</div>
        <div className="picks two">
          <Pick name="channel" value="MESSAGE" def icon="msg" title="Mới nhắn tin" sub="Nhắc trả lời trong ngày" />
          <Pick name="channel" value="CASE" icon="clock" title="Đã mở case / return" sub="Hạn 3 ngày làm việc" />
        </div>
      </div>
      <textarea name="summary" rows={3} placeholder="Khách nói gì? (dán ảnh tin nhắn bằng Ctrl+V hoặc bấm biểu tượng máy ảnh)" required />
      <ShotStrip s={s} />
      {state?.error && <p className="error">{state.error}</p>}
      <div className="row">
        <button className="btn small" disabled={pending}>
          {pending ? "Đang gửi…" : "Gửi cho Fulfill"}
        </button>
        <button type="button" className="btn small secondary" onClick={() => setOpen(false)}>
          Huỷ
        </button>
      </div>
    </form>
  );
}

export function NoteForm({ issueId }: { issueId: string }) {
  const { submit, pending, s } = useShotAction(addNote);
  return (
    <form action={submit} className="stack issuenote" {...s.handlers}>
      <input type="hidden" name="issueId" value={issueId} />
      <textarea name="text" rows={2} placeholder="Ghi chú / cập nhật (dán ảnh được)" />
      <div className="row">
        <ShotStrip s={s} />
        <span style={{ flex: 1 }} />
        <button className="btn small secondary" disabled={pending}>
          Ghi
        </button>
      </div>
    </form>
  );
}

/** Fulfill: ghi kết quả kiểm tra → chuyển seller hỏi khách / đang xử lý / đã giải quyết. */
export function FulfillStepForm({ issueId, checking }: { issueId: string; checking: boolean }) {
  const { state, submit, pending, s } = useShotAction(fulfillStep);
  return (
    <form action={submit} className="stack" {...s.handlers}>
      <input type="hidden" name="issueId" value={issueId} />
      <textarea name="text" rows={2} placeholder="Kết quả kiểm tra tracking / supplier (vd: tracking kẹt 6 ngày, supplier xác nhận thất lạc)" />
      <ShotStrip s={s} />
      {state?.error && <p className="error">{state.error}</p>}
      <div className="row wrap">
        <button className="btn small" name="next" value="ASK_BUYER" disabled={pending}>
          Báo Seller hỏi khách gửi lại
        </button>
        {!checking && (
          <button className="btn small secondary" name="next" value="CHECKING" disabled={pending}>
            Đang xử lý / chờ supplier
          </button>
        )}
        <button className="btn small secondary" name="next" value="RESOLVED" disabled={pending}>
          Đã giải quyết, không cần gửi lại
        </button>
      </div>
    </form>
  );
}

/** Seller: khách đồng ý gửi lại, hoặc không đồng ý → đã hoàn tiền (nhập số tiền). */
export function BuyerAnswerForm({ issueId, currency }: { issueId: string; currency: string }) {
  const [state, action, pending] = useActionState(buyerAnswer, undefined);
  useActionToast(state);
  const [mode, setMode] = useState<"" | "REFUND">("");
  return (
    <form action={action} className="stack">
      <input type="hidden" name="issueId" value={issueId} />
      <input name="text" placeholder="Ghi chú (không bắt buộc)" />
      {mode === "REFUND" && (
        <label className="row">
          Số tiền đã hoàn trên eBay ({currency})
          <input name="amount" inputMode="decimal" placeholder="vd 24.50" style={{ width: 110 }} autoFocus required />
        </label>
      )}
      {state?.error && <p className="error">{state.error}</p>}
      <div className="row wrap">
        {mode === "" ? (
          <>
            <button className="btn small" name="answer" value="RESHIP" disabled={pending}>
              Khách đồng ý gửi lại
            </button>
            <button type="button" className="btn small secondary" onClick={() => setMode("REFUND")}>
              Khách không đồng ý → hoàn tiền
            </button>
          </>
        ) : (
          <>
            <button className="btn small danger" name="answer" value="REFUND" disabled={pending}>
              Xác nhận đã hoàn tiền
            </button>
            <button type="button" className="btn small secondary" onClick={() => setMode("")}>
              Quay lại
            </button>
          </>
        )}
      </div>
    </form>
  );
}

const PICK_ICON: Record<string, string> = {
  box: "M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8",
  ret: "M9 14l-5-5 5-5M4 9h11a5 5 0 0 1 0 10h-3",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  msg: "M4 5h16v11H8l-4 4z",
  clock: "M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 9v4l3 2M9 2h6",
};

/** Ô chọn dạng thẻ (radio ẩn, cả thẻ bấm được). */
function Pick({ name, value, title, sub, icon, def }: { name: string; value: string; title: string; sub: string; icon: string; def?: boolean }) {
  return (
    <label className="pick">
      <input type="radio" name={name} value={value} defaultChecked={def} />
      <span className="pickcard">
        <span className="pickic" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24">
            <path d={PICK_ICON[icon]} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <span className="picktxt">
          <b>{title}</b>
          <small>{sub}</small>
        </span>
      </span>
    </label>
  );
}
