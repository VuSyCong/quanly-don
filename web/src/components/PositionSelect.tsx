"use client";

/** Ô chọn vị trí in: đổi là lưu ngay. */
export function PositionSelect({
  fileId,
  value,
  options,
  action,
}: {
  fileId: string;
  value: string;
  options: [string, string][];
  action: (fd: FormData) => Promise<void>;
}) {
  return (
    <form action={action} className="row" style={{ gap: 6 }}>
      <input type="hidden" name="fileId" value={fileId} />
      <select
        name="position"
        defaultValue={value}
        aria-label="Vị trí in"
        style={{ height: 32, width: "auto", fontWeight: 700 }}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
      >
        {options.map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
    </form>
  );
}
