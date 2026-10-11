/* Small shared pieces, so every screen looks and reads the same. Built on the UI kit in src/components/ui. */
import { Button as KitButton } from "@/components/ui/button";
import { Input, Label, LabelText } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { DatePicker } from "@/components/ui/date-picker";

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
    <Label>
      <LabelText>{label}</LabelText>
      {type === "date" ? (
        <DatePicker id={name} name={name} defaultValue={defaultValue} required={required} clearable={!required} />
      ) : (
        <Input id={name} name={name} type={type} defaultValue={defaultValue} required={required} autoComplete={autoComplete} placeholder={placeholder} />
      )}
    </Label>
  );
}

export function Button({
  children,
  tone = "primary",
}: {
  children: React.ReactNode;
  tone?: "primary" | "plain" | "danger";
}) {
  const variant = { primary: "default", plain: "outline", danger: "destructive" } as const;
  return <KitButton variant={variant[tone]}>{children}</KitButton>;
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
  return <Badge variant={channel === "tiktok" ? "tiktok" : "whatnot"} className="text-xs">{c.label}</Badge>;
}
