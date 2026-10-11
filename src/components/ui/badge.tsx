import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/cn";

/** Small labels: SKUs, channels, proof, statuses (shadcn/ui Badge). One colour per meaning. */
export const badgeVariants = cva("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold", {
  variants: {
    variant: {
      default: "bg-ink text-white",
      sku: "rounded-md bg-accent-soft font-mono text-accent",
      outline: "rounded-md border border-line text-muted",
      success: "bg-emerald-50 text-emerald-700",
      warning: "bg-amber-100 text-amber-800",
      danger: "bg-red-50 text-danger",
      muted: "bg-ground text-muted",
      tiktok: "bg-pink-100 text-pink-800",
      whatnot: "bg-sky-100 text-sky-800",
    },
  },
  defaultVariants: { variant: "default" },
});

export function Badge({ className, variant, ...props }: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
