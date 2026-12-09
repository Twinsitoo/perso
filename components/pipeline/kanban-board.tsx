"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { Bell, Phone, Plus } from "lucide-react";
import { InitialsAvatar } from "@/components/ui/initials-avatar";
import { LostDialog } from "@/components/prospects/lost-dialog";
import { PriorityBadge } from "@/components/prospects/badges";
import { stageColor } from "@/lib/constants";
import { formatDate, formatDateTime, formatEUR, formatEURCompact, todayYMD } from "@/lib/format";
import { updateStage } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { Prospect, Stage } from "@/types/database";

function ProspectCard({ prospect, stageType, overlay = false }: { prospect: Prospect; stageType: string; overlay?: boolean }) {
  const today = todayYMD();
  const overdue = stageType === "open" && prospect.next_follow_up && prospect.next_follow_up < today;
  const dueToday = stageType === "open" && prospect.next_follow_up === today;
  return (
    <div
      className={cn(
        "group rounded-lg border bg-card p-3 text-left transition-all",
        overlay ? "rotate-2 ring-2 ring-primary/40" : " hover:border-primary/30",
        prospect.priority === "haute" && "border-l-4 border-l-red-400",
      )}
    >
      <div className="flex items-start gap-2.5">
        <InitialsAvatar name={prospect.company} className="size-8 rounded-lg text-[11px]" />
        <div className="min-w-0 flex-1">
          <Link
            href={`/prospects/${prospect.id}`}
            className="line-clamp-2 text-[13px] leading-snug font-semibold hover:text-primary"
            onClick={(e) => overlay && e.preventDefault()}
          >
            {prospect.company}
          </Link>
          {(prospect.contact_name || prospect.city) && (
            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{[prospect.contact_name, prospect.city].filter(Boolean).join(" · ")}</p>
          )}
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="rounded-lg bg-muted/70 px-2 py-0.5 text-[12px] font-semibold tabular-nums">{formatEUR(prospect.estimated_amount)}</span>
        <PriorityBadge priority={prospect.priority} />
      </div>
      {(prospect.next_follow_up || prospect.next_call_at) && stageType === "open" && (
        <div className="mt-2.5 flex flex-wrap gap-1 text-[10px] font-semibold tabular-nums">
          {prospect.next_follow_up && (
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2 py-0.5",
                overdue
                  ? "bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300"
                  : dueToday
                    ? "bg-primary/10 text-primary"
                    : "bg-muted text-muted-foreground",
              )}
            >
              <Bell className="size-3" />
              {overdue ? "En retard · " : dueToday ? "Aujourd'hui · " : ""}
              {formatDate(prospect.next_follow_up)}
            </span>
          )}
          {prospect.next_call_at && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">
              <Phone className="size-3" />
              {formatDateTime(prospect.next_call_at)}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function DraggableCard({ prospect, stageType }: { prospect: Prospect; stageType: string }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: prospect.id });
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      className={cn("touch-manipulation cursor-grab active:cursor-grabbing", isDragging && "opacity-30")}
    >
      <ProspectCard prospect={prospect} stageType={stageType} />
    </div>
  );
}

/** Cartes affichées par colonne au départ : au-delà, bouton « Afficher plus » (la page reste rapide avec des centaines de fiches). */
const COLUMN_PAGE = 15;

function Column({ stage, prospects, isFirst, index }: { stage: Stage; prospects: Prospect[]; isFirst: boolean; index: number }) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.key });
  const [shown, setShown] = useState(COLUMN_PAGE);
  const total = prospects.reduce((s, p) => s + p.estimated_amount, 0);
  const color = stageColor(stage.color);
  return (
    <div className=" flex w-[272px] shrink-0 flex-col" style={{ animationDelay: `${index * 50}ms` }}>
      <div className="mb-2.5 overflow-hidden rounded-lg border bg-card">
        <div className="h-1" style={{ background: color.hex }} />
        <div className="flex items-center gap-2 px-3 py-2.5">
          <span className={cn("grid h-5 min-w-5 place-items-center rounded-md px-1 text-[11px] font-semibold text-white tabular-nums", color.dot)}>
            {prospects.length}
          </span>
          <h2 className="truncate text-[13px] font-semibold">{stage.label}</h2>
          <span className="ml-auto text-xs font-semibold text-muted-foreground tabular-nums" title={formatEUR(total)}>
            {formatEURCompact(total)}
          </span>
        </div>
      </div>
      <div
        ref={setNodeRef}
        className={cn(
          "flex min-h-40 flex-1 flex-col gap-2 rounded-lg p-1.5 transition-all",
          isOver ? "bg-accent ring-2 ring-primary/40 ring-dashed" : "bg-muted/45",
        )}
      >
        {prospects.slice(0, shown).map((p) => (
          <DraggableCard key={p.id} prospect={p} stageType={stage.type} />
        ))}
        {prospects.length > shown && (
          <button
            type="button"
            onClick={() => setShown((n) => n + COLUMN_PAGE * 2)}
            className="rounded-lg border border-dashed py-2 text-xs font-semibold text-muted-foreground hover:bg-card hover:text-foreground"
          >
            Afficher plus · {prospects.length - shown} autre{prospects.length - shown > 1 ? "s" : ""}
          </button>
        )}
        {prospects.length === 0 && (
          <div className="grid flex-1 place-items-center rounded-lg border-2 border-dashed border-border/70 py-8 text-[11px] font-medium text-muted-foreground/70">
            Glisse une carte ici
          </div>
        )}
        {isFirst && (
          <Link
            href="/prospects/nouveau"
            className="flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold text-muted-foreground transition-colors hover:bg-card hover:text-primary"
          >
            <Plus className="size-3.5" />
            Ajouter
          </Link>
        )}
      </div>
    </div>
  );
}

export function KanbanBoard({ prospects, stages }: { prospects: Prospect[]; stages: Stage[] }) {
  const items = prospects;
  const [activeId, setActiveId] = useState<string | null>(null);
  const [pendingLost, setPendingLost] = useState<Prospect | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor),
  );

  const byStage = useMemo(() => {
    const map = new Map<string, Prospect[]>(stages.map((s) => [s.key, []]));
    for (const p of items) {
      (map.get(p.stage) ?? map.get(stages[0]?.key ?? ""))?.push(p);
    }
    // Priorité haute en premier, puis relance la plus proche.
    const rank = { haute: 0, moyenne: 1, basse: 2 } as const;
    for (const list of map.values()) {
      list.sort(
        (a, b) =>
          rank[a.priority] - rank[b.priority] ||
          (a.next_follow_up ?? "9999").localeCompare(b.next_follow_up ?? "9999"),
      );
    }
    return map;
  }, [items, stages]);

  const active = activeId ? items.find((p) => p.id === activeId) : null;
  const lostStage = stages.find((s) => s.type === "lost");

  function move(prospect: Prospect, stage: string, lostReason?: string) {
    updateStage(prospect.id, stage, lostReason);
    const label = stages.find((s) => s.key === stage)?.label ?? stage;
    toast.success(`${prospect.company} → ${label}`);
  }

  function onDragStart(e: DragStartEvent) {
    setActiveId(String(e.active.id));
  }

  function onDragEnd(e: DragEndEvent) {
    setActiveId(null);
    const target = e.over?.id ? String(e.over.id) : null;
    const prospect = items.find((p) => p.id === e.active.id);
    if (!target || !prospect || prospect.stage === target) return;
    if (target === lostStage?.key) {
      setPendingLost(prospect);
      return;
    }
    move(prospect, target);
  }

  return (
    <>
      <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}>
        <div className="-mx-4 overflow-x-auto px-4 pb-4 md:-mx-10 md:px-10">
          <div className="flex min-h-[60vh] gap-3">
            {stages.map((s, i) => (
              <Column key={s.key} stage={s} prospects={byStage.get(s.key) ?? []} isFirst={i === 0} index={i} />
            ))}
          </div>
        </div>
        <DragOverlay dropAnimation={null}>
          {active ? (
            <div className="w-[260px]">
              <ProspectCard
                prospect={active}
                stageType={stages.find((s) => s.key === active.stage)?.type ?? "open"}
                overlay
              />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      <LostDialog
        open={pendingLost !== null}
        onOpenChange={(o) => !o && setPendingLost(null)}
        company={pendingLost?.company}
        onConfirm={async (reason) => {
          if (pendingLost && lostStage) {
            const p = pendingLost;
            setPendingLost(null);
            move(p, lostStage.key, reason);
          }
        }}
      />
    </>
  );
}
