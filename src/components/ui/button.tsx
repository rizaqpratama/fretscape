import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-panel-3 text-foreground hover:bg-[#30343a]",
        accent: "bg-accent text-accent-foreground hover:bg-[#f7b45a]",
        ghost: "text-foreground hover:bg-panel-3",
        outline: "border border-border bg-transparent hover:bg-panel-3",
        danger: "bg-danger/90 text-white hover:bg-danger",
      },
      size: {
        default: "h-8 px-3",
        sm: "h-7 px-2 text-xs",
        icon: "h-8 w-8",
        "icon-sm": "h-7 w-7",
        lg: "h-10 px-4",
      },
      pressed: { true: "bg-accent/20 text-accent hover:bg-accent/25", false: "" },
    },
    defaultVariants: { variant: "default", size: "default", pressed: false },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, pressed, asChild, ...props }, ref) => {
    const Comp = asChild ? Slot.Root : "button";
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size, pressed }), className)}
        {...(pressed !== undefined && pressed !== null ? { "aria-pressed": pressed } : {})}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";
