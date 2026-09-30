/* Small shared pieces, so every screen looks and reads the same. */

export function PageTitle({ children, sub }: { children: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="mb-6">
      <h1 className="text-2xl font-extrabold tracking-tight text-balance">{children}</h1>
      {sub && <p className="mt-1 text-sm text-muted">{sub}</p>}
    </div>
  );
}

export function ErrorNote({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="mb-4 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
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
        className="min-h-11 rounded-md border border-line bg-white px-3 text-base focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30"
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
    primary: "bg-accent text-white hover:bg-accent/90",
    plain: "border border-line bg-white hover:bg-ground",
    danger: "border border-danger/40 bg-white text-danger hover:bg-danger/5",
  };
  return (
    <button className={`min-h-11 rounded-md px-4 text-sm font-semibold ${tones[tone]}`}>{children}</button>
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
