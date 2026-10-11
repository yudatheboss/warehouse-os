import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/cn";

/** The one button (shadcn/ui pattern). `asChild` puts its look on a Link. */
export const buttonVariants = cva(
  "press inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "bg-ink text-white hover:bg-ink/85",
        outline: "border border-line bg-white text-ink hover:bg-ground",
        destructive: "border border-danger/40 bg-white text-danger hover:bg-danger/5",
        accent: "bg-accent text-white hover:bg-accent/90",
        ghost: "text-muted hover:bg-ground hover:text-ink",
        link: "rounded-none px-0 text-accent underline-offset-4 hover:underline",
      },
      size: {
        default: "min-h-11 px-5 text-sm",
        sm: "min-h-9 px-4 text-sm",
        lg: "min-h-12 px-6 text-base",
        icon: "h-11 w-11",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export function Button({
  className,
  variant,
  size,
  asChild,
  ...props
}: React.ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : "button";
  return <Comp className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
