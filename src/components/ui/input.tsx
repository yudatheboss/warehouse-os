import { cn } from "@/lib/cn";

/** Text, number and search fields, and native selects and text areas, all one look (shadcn/ui Input). */
export const inputClass =
  "min-h-11 w-full min-w-0 rounded-xl border border-line bg-white px-3 text-base outline-none placeholder:text-muted focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:opacity-60";

export function Input({ className, ...props }: React.ComponentProps<"input">) {
  return <input className={cn(inputClass, className)} {...props} />;
}
export function Select({ className, ...props }: React.ComponentProps<"select">) {
  return <select className={cn(inputClass, "pr-8", className)} {...props} />;
}
export function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return <textarea className={cn(inputClass, "min-h-24 py-2", className)} {...props} />;
}
export function Label({ className, ...props }: React.ComponentProps<"label">) {
  return <label className={cn("flex flex-col gap-1 text-sm", className)} {...props} />;
}
export function LabelText({ className, ...props }: React.ComponentProps<"span">) {
  return <span className={cn("font-semibold", className)} {...props} />;
}
