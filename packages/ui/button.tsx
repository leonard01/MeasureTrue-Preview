import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { twMerge } from "tailwind-merge";
const variants = cva(
  "inline-flex items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed",
  {
    variants: {
      variant: {
        default: "bg-[#006f68] hover:bg-[#005951] text-white px-4 py-3",
        outline: "bg-white border border-[#c8d6de] hover:bg-slate-50 px-4 py-3",
        ghost: "text-[#006f68] hover:bg-teal-50 px-2 py-2",
      },
    },
    defaultVariants: { variant: "default" },
  },
);
export function Button({
  variant,
  className,
  ...props
}: ComponentProps<"button"> & VariantProps<typeof variants>) {
  return (
    <button className={twMerge(variants({ variant }), className)} {...props} />
  );
}
