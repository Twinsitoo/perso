"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { PhoneOutgoing } from "lucide-react";
import { Button } from "@/components/ui/button";
import { testQueue } from "@/lib/agent/queues";
import { SECTOR_SHORT, targetSectorOf } from "@/lib/core/score";
import type { AppData } from "@/lib/store";
import type { Prospect } from "@/types/database";
import { TestCallDialog } from "./test-call-dialog";

function subscribeMinute(cb: () => void) {
  const t = setInterval(cb, 15_000);
  return () => clearInterval(t);
}

/**
 * Tests appel du moment : prospects jamais testés dont c'est l'heure de pointe
 * (13 h resto, 12 h 30 dentaire, journée BTP). N'apparaît que s'il y en a.
 */
export function TestNowPanel({ data }: { data: AppData }) {
  // L'heure change : on recalcule chaque minute (rien au rendu serveur)
  const minute = useSyncExternalStore(subscribeMinute, () => Math.floor(Date.now() / 60_000), () => 0);
  const [current, setCurrent] = useState<Prospect | null>(null);
  const [all, setAll] = useState(false);

  if (!minute) return null;
  const list = testQueue(data, new Date(minute * 60_000));
  if (!list.length) return null;

  return (
    <section className="rounded-lg border bg-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b px-5 py-3">
        <p className="flex items-center gap-2 text-[14px] font-semibold">
          <PhoneOutgoing className="size-4 text-primary" strokeWidth={1.75} />
          À tester maintenant
          <span className="rounded border px-1.5 text-[11px] font-medium text-muted-foreground tabular-nums">{list.length}</span>
        </p>
        <p className="text-[12px] text-muted-foreground">C&apos;est leur heure de pointe : appelle comme un client et note si ça décroche.</p>
      </div>
      <ul className="divide-y">
        {list.slice(0, all ? 30 : 4).map((p) => {
          const sector = targetSectorOf(p.sector);
          return (
            <li key={p.id} className="flex items-center gap-3 px-5 py-2.5">
              <span className="w-20 shrink-0 text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{sector ? SECTOR_SHORT[sector] : ""}</span>
              <Link href={`/prospects/${p.id}`} className="min-w-0 flex-1 truncate text-[13px] font-medium hover:text-primary">
                {p.company}
                {p.city && <span className="font-normal text-muted-foreground"> · {p.city}</span>}
              </Link>
              <span className="hidden font-mono text-[12px] text-muted-foreground tabular-nums sm:block">{p.phone}</span>
              <Button size="sm" variant="outline" onClick={() => setCurrent(p)}>
                Tester
              </Button>
            </li>
          );
        })}
      </ul>
      {list.length > 4 && (
        <button type="button" onClick={() => setAll((a) => !a)} className="w-full border-t px-5 py-2 text-left text-[12px] font-medium text-muted-foreground hover:text-foreground">
          {all ? "Réduire" : `Voir les ${Math.min(list.length, 30) - 4} autres`}
        </button>
      )}
      {current && <TestCallDialog prospect={current} open={Boolean(current)} onOpenChange={(o) => !o && setCurrent(null)} />}
    </section>
  );
}
