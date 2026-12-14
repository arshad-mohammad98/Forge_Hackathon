import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

const badgeVariants = cva(
  "inline-flex h-5 w-fit shrink-0 items-center justify-center rounded-full border border-transparent px-2.5 py-0.5 text-xs font-medium whitespace-nowrap transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 [&>svg]:pointer-events-none [&>svg]:size-3",
  {
    variants: {
      variant: {
        default: "bg-primary-tint text-primary-dark",
        secondary: "bg-neutral-subtle text-neutral",
        destructive: "bg-danger-subtle text-danger",
        warning: "bg-warning-subtle text-warning",
        success: "bg-success-subtle text-success",
        coral: "bg-coral-tint text-coral-dark",
        amber: "bg-amber-tint text-amber-dark",
        violet: "bg-violet-tint text-violet-dark",
        teal: "bg-teal-tint text-teal-dark",
        outline: "border-border bg-surface text-neutral",
        ghost: "text-muted-foreground hover:bg-neutral-subtle",
        link: "text-primary underline-offset-4 hover:underline",
      },
    },
    defaultVariants: {
      variant: "secondary",
    },
  }
)

function Badge({
  className,
  variant = "secondary",
  render,
  ...props
}: useRender.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      {
        className: cn(badgeVariants({ variant }), className),
      },
      props
    ),
    render,
    state: {
      slot: "badge",
      variant,
    },
  })
}

export { Badge, badgeVariants }
