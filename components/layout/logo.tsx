import { cn } from "@/lib/utils";

export function Logo({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <div className="relative grid size-8 place-items-center rounded-xl bg-brand shadow-[0_4px_14px_-4px_oklch(0.66_0.21_38/60%)]">
        <svg viewBox="0 0 24 24" className="size-[18px] text-white" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M7 19V5h5.5a4 4 0 0 1 0 8H7" />
          <path d="m12 13 5 6" />
        </svg>
        <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-amber-300 ring-2 ring-sidebar" />
      </div>
      {!compact && (
        <div className="leading-none">
          <span className="block text-[15px] font-bold tracking-tight">
            Rony<span className="text-brand">IA</span>
          </span>
          <span className="mt-1 block text-[10px] font-medium tracking-wide text-muted-foreground uppercase">Prospection</span>
        </div>
      )}
    </div>
  );
}
