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
    <div className={cn("animate-fade-up flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between", className)}>
      <div className="flex min-w-0 items-start gap-3.5">
        {Icon && (
          <div className="grid size-11 shrink-0 place-items-center rounded-2xl bg-brand text-white shadow-[0_6px_18px_-6px_oklch(0.74_0.17_52/70%)]">
            <Icon className="size-5" />
          </div>
        )}
        <div className="min-w-0 space-y-1">
          {eyebrow && <p className="text-[11px] font-semibold tracking-wider text-primary uppercase">{eyebrow}</p>}
          <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
          {description && <p className="max-w-2xl text-[13px] text-muted-foreground">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
