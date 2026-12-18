import type { ComponentProps } from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { twMerge } from "tailwind-merge";
const styles = cva("btn focus-visible:ring-2 disabled:opacity-50", {
  variants: {
    variant: { default: "primary", outline: "", ghost: "plain" },
    size: { normal: "", sm: "compact" },
  },
  defaultVariants: { variant: "default", size: "normal" },
});
export function Button({
  asChild,
  variant,
  size,
  className,
  ...props
}: ComponentProps<"button"> & VariantProps<typeof styles> & { asChild?: boolean }) {
  const Component = asChild ? Slot : "button";
  return (
    <Component
      data-slot="button"
      className={twMerge(styles({ variant, size }), className)}
      {...props}
    />
  );
}
