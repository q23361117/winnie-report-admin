type AdminStatCardProps = {
  label: string;
  value: string;
  note?: string;
  tone?: "normal" | "good" | "warn" | "danger";
};

const toneClass: Record<NonNullable<AdminStatCardProps["tone"]>, string> = {
  normal: "text-slate-900",
  good: "text-emerald-700",
  warn: "text-amber-700",
  danger: "text-red-700",
};

export default function AdminStatCard({
  label,
  value,
  note,
  tone = "normal",
}: AdminStatCardProps) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <p className="text-sm font-medium text-slate-500">{label}</p>
      <p className={`mt-3 text-3xl font-bold ${toneClass[tone]}`}>{value}</p>
      {note ? <p className="mt-4 text-xs text-slate-500">{note}</p> : null}
    </article>
  );
}
