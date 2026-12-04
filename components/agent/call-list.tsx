"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { ChevronDown, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { callQueue } from "@/lib/agent/queues";
import { addBusinessDaysYMD, formatDate, formatTime, parisLocalToISO, todayYMD, toYMD } from "@/lib/format";
import { CALL_OUTCOMES, logCall, type AppData, type CallOutcome } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { Prospect } from "@/types/database";

function hookOf(p: Prospect) {
  return p.needs?.split("\n").find((l) => l.startsWith("Accroche : "))?.slice(11) ?? null;
}

function reasonOf(p: Prospect) {
  const today = todayYMD();
  if (p.next_call_at && toYMD(p.next_call_at) <= today) return `Rappel prévu ${toYMD(p.next_call_at) === today ? `à ${formatTime(p.next_call_at)}` : "en retard"}`;
  if (p.next_follow_up && p.next_follow_up < today) return `Relance en retard (${formatDate(p.next_follow_up)})`;
  if (p.next_follow_up === today) return "Relance du jour";
  return "Premier appel";
}

/** Liste d'appels du jour : prospects avec un numéro, à appeler maintenant. */
export function CallList({ data }: { data: AppData }) {
  const queue = callQueue(data);
  const [open, setOpen] = useState(true);
  const [dateFor, setDateFor] = useState<{ prospect: Prospect; outcome: CallOutcome } | null>(null);
  const [when, setWhen] = useState("");

  if (queue.length === 0) return null;

  function record(p: Prospect, outcome: CallOutcome, at?: string | null) {
    const res = logCall(p.id, outcome, { at });
    if (!res.ok) return toast.error(res.error);
    const label = CALL_OUTCOMES.find((o) => o.key === outcome)!.label;
    toast.success(`${p.company} : ${label.toLowerCase()} · agenda mis à jour`);
  }

  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left hover:bg-accent/40"
      >
        <span className="flex items-center gap-2 text-sm font-semibold">
          <Phone className="size-4 text-primary" />
          À appeler aujourd&apos;hui
          <span className="font-normal text-muted-foreground">· {queue.length}</span>
        </span>
        <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div className="border-t">
          {queue.slice(0, 30).map((p, i) => {
            const hook = hookOf(p);
            return (
              <div key={p.id} className={cn("grid gap-3 px-5 py-3.5 lg:grid-cols-[1.2fr_auto_1.6fr] lg:items-center", i > 0 && "border-t")}>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {p.priority === "haute" && <span className="size-1.5 shrink-0 rounded-full bg-primary" title="Priorité haute" />}
                    <Link href={`/prospects/${p.id}`} className="truncate text-sm font-medium hover:underline">
                      {p.contact_name ?? p.company}
                    </Link>
                  </div>
                  <p className="truncate text-xs text-muted-foreground">
                    {[p.contact_name ? p.company : null, p.job_title, p.city].filter(Boolean).join(" · ")}
                  </p>
                  <p className={cn("mt-0.5 text-[11px]", reasonOf(p).includes("retard") ? "text-primary" : "text-muted-foreground")}>
                    {reasonOf(p)}
                  </p>
                </div>

                <a
                  href={`tel:${p.phone!.replace(/[^\d+]/g, "")}`}
                  className="inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm font-semibold tabular-nums hover:border-primary/50 hover:text-primary"
                >
                  <Phone className="size-3.5" />
                  {p.phone}
                </a>

                <div className="min-w-0 space-y-2">
                  {hook && <p className="line-clamp-2 text-xs text-muted-foreground" title={hook}>« {hook} »</p>}
                  <div className="flex flex-wrap gap-1.5">
                    {CALL_OUTCOMES.map((o) => (
                      <Button
                        key={o.key}
                        variant="outline"
                        size="xs"
                        onClick={() => {
                          if (o.key === "callback" || o.key === "meeting") {
                            setWhen(`${addBusinessDaysYMD(todayYMD(), o.key === "meeting" ? 2 : 1)}T10:00`);
                            setDateFor({ prospect: p, outcome: o.key });
                          } else record(p, o.key);
                        }}
                      >
                        {o.label}
                      </Button>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={dateFor !== null} onOpenChange={(o) => !o && setDateFor(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{dateFor?.outcome === "meeting" ? "Date du rendez-vous" : "Quand rappeler ?"}</DialogTitle>
            <DialogDescription>{dateFor?.prospect.company} · ajouté automatiquement à l&apos;agenda.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="call-when">Date et heure</Label>
            <Input id="call-when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDateFor(null)}>
              Annuler
            </Button>
            <Button
              onClick={() => {
                if (!dateFor) return;
                const iso = parisLocalToISO(when);
                if (!iso) return toast.error("Date invalide.");
                record(dateFor.prospect, dateFor.outcome, iso);
                setDateFor(null);
              }}
            >
              Enregistrer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
