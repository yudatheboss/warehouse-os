/* Small shared pieces, so every screen looks and reads the same. */

export function PageTitle({ children, sub }: { children: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="mb-6">
      <h1 className="text-2xl font-bold tracking-tight text-balance sm:text-3xl">{children}</h1>
      {sub && <p className="mt-1 text-sm text-muted">{sub}</p>}
    </div>
  );
}

export function ErrorNote({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="mb-4 rounded-xl border border-danger/20 bg-danger/5 px-4 py-2.5 text-sm text-danger">
      {message}
    </p>
  );
}

export function Field({
  label,
  name,
  type = "text",
  defaultValue,
  required,
  autoComplete,
  placeholder,
}: {
  label: string;
  name: string;
  type?: string;
  defaultValue?: string;
  required?: boolean;
  autoComplete?: string;
  placeholder?: string;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-semibold">{label}</span>
      <input
        id={name}
        name={name}
        type={type}
        defaultValue={defaultValue}
        required={required}
        autoComplete={autoComplete}
        placeholder={placeholder}
        className="min-h-11 rounded-xl border border-line bg-white px-3 text-base focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
      />
    </label>
  );
}

export function Button({
  children,
  tone = "primary",
}: {
  children: React.ReactNode;
  tone?: "primary" | "plain" | "danger";
}) {
  const tones = {
    primary: "bg-ink text-white hover:bg-ink/85",
    plain: "border border-line bg-white hover:bg-ground",
    danger: "border border-danger/40 bg-white text-danger hover:bg-danger/5",
  };
  return (
    <button className={`min-h-11 rounded-full px-5 text-sm font-semibold ${tones[tone]}`}>{children}</button>
  );
}

const dateFmt = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function when(d: Date | string): string {
  return dateFmt.format(new Date(d));
}

/* A calendar date (a DATE column) has no time zone: format it as stored. */
const dayFmt = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });

export function formatDate(d: Date | string): string {
  return dayFmt.format(new Date(d));
}

/** Today's date in New York, as YYYY-MM-DD, for a date field's default. */
export function todayIso(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
}

/** A big number that counts up when the page opens. */
export { CountUp } from "./CountUp";

/**
 * Every channel has one color, the same on every screen: the order tables,
 * the Sales chart and its legend. Anything else (no channel stated) is grey.
 */
export const CHANNELS: Record<string, { label: string; tag: string; bar: string; dot: string }> = {
  tiktok: { label: "TikTok", tag: "bg-pink-100 text-pink-800", bar: "bg-pink-500", dot: "bg-pink-500" },
  whatnot: { label: "Whatnot", tag: "bg-sky-100 text-sky-800", bar: "bg-sky-500", dot: "bg-sky-500" },
};

export function ChannelTag({ channel }: { channel: string | null }) {
  const c = channel ? CHANNELS[channel] : undefined;
  if (!c) return <span className="text-muted">Not stated</span>;
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${c.tag}`}>{c.label}</span>;
}
