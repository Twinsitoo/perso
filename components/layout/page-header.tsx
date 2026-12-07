import { cn } from "@/lib/utils";

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
  icon: Icon,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  eyebrow?: React.ReactNode;
  icon?: React.ElementType;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between", className)}>
      <div className="flex min-w-0 items-start gap-3.5">
        {Icon && (
          <div className="grid size-9 shrink-0 place-items-center rounded-md border border-border bg-card text-muted-foreground">
            <Icon className="size-[18px]" strokeWidth={1.75} />
          </div>
        )}
        <div className="min-w-0 space-y-1">
          {eyebrow && <p className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">{eyebrow}</p>}
          <h1 className="text-[22px] font-semibold tracking-tight">{title}</h1>
          {description && <p className="max-w-2xl text-[13px] text-muted-foreground">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
