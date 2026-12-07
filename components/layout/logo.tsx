import { cn } from "@/lib/utils";

export function Logo({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <div className="grid size-7 place-items-center rounded-md bg-primary text-primary-foreground">
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="square" strokeLinejoin="miter" aria-hidden>
          <path d="M7 19V5h5.5a4 4 0 0 1 0 8H7" />
          <path d="m12 13 5 6" />
        </svg>
      </div>
      {!compact && (
        <div className="leading-none">
          <span className="block text-[14px] font-semibold tracking-tight">RonyIA</span>
          <span className="mt-1 block text-[10px] font-medium tracking-[0.12em] text-muted-foreground uppercase">Prospection</span>
        </div>
      )}
    </div>
  );
}
