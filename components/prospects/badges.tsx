import { priorityMeta, stageColor } from "@/lib/constants";
import { cn } from "@/lib/utils";
import type { Stage } from "@/types/database";

/** Étape : pilule colorée. */
export function StageBadge({ stage, stages, className }: { stage: string; stages: Stage[]; className?: string }) {
  const s = stages.find((x) => x.key === stage);
  const c = stageColor(s?.color ?? "slate");
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-semibold whitespace-nowrap",
        c.badge,
        className,
      )}
    >
      <span className={cn("size-1.5 rounded-full", c.dot)} />
      {s?.label ?? stage}
    </span>
  );
}

/** Priorité : haute en rouge, moyenne en ambre, basse discrète. */
export function PriorityBadge({ priority, className }: { priority: string; className?: string }) {
  const p = priorityMeta(priority);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-[11px] font-medium whitespace-nowrap",
        p.value === "haute" ? "text-red-600 dark:text-red-400" : p.value === "moyenne" ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground",
        className,
      )}
    >
      <span
        className={cn(
          "size-1.5 rounded-full",
          p.value === "haute" ? "bg-red-500" : p.value === "moyenne" ? "bg-amber-400" : "bg-muted-foreground/30",
        )}
      />
      {p.label}
    </span>
  );
}
