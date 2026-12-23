import * as React from "react"
import { cn } from "cn"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "notch-sm field-sizing-content flex min-h-24 w-full min-w-0 border-0 bg-background px-3.5 py-2.5 text-base transition-[color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:inset-ring-2 focus-visible:inset-ring-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:inset-ring-2 aria-invalid:inset-ring-destructive",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
