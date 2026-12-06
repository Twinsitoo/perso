"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { ChevronDown, Phone, Zap } from "lucide-react";
import { CallMode } from "./focus-modes";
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
import { InitialsAvatar } from "@/components/ui/initials-avatar";
import { Label } from "@/components/ui/label";
import { callQueue, isSaturday } from "@/lib/agent/queues";
import { SATURDAY_PREFIX } from "@/lib/core/data";
import { addBusinessDaysYMD, formatDate, formatTime, parisLocalToISO, todayYMD, toYMD } from "@/lib/format";
import { CALL_OUTCOMES, logCall, type AppData, type CallOutcome } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { Prospect } from "@/types/database";

const OUTCOME_TONE: Record<CallOutcome, string> = {
  no_answer: "bg-muted text-muted-foreground hover:bg-muted/80",
  talked: "bg-sky-100 text-sky-700 hover:bg-sky-200 dark:bg-sky-500/20 dark:text-sky-300",
  callback: "bg-amber-100 text-amber-800 hover:bg-amber-200 dark:bg-amber-500/20 dark:text-amber-200",
  meeting: "bg-emerald-500 text-white hover:bg-emerald-600",
  not_interested: "bg-red-50 text-red-600 hover:bg-red-100 dark:bg-red-500/15 dark:text-red-300",
};

function hookOf(p: Prospect) {
  return p.needs?.split("\n").find((l) => l.startsWith("Accroche : "))?.slice(11) ?? null;
}

/** Horaires du samedi relevés sur Google (« ouvert 09:00–12:00 » / « fermé »), null si inconnus. */
function saturdayOf(p: Prospect) {
  return p.needs?.split("\n").find((l) => l.startsWith(SATURDAY_PREFIX))?.slice(SATURDAY_PREFIX.length) ?? null;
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
  const [focus, setFocus] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).has("appel"));

  // Le mode appel reste monté au même endroit jusqu'à son écran de fin, même quand la liste se vide
  const modal = focus ? <CallMode data={data} onClose={() => setFocus(false)} /> : null;
  if (queue.length === 0) return <>{modal}</>;

  function record(p: Prospect, outcome: CallOutcome, at?: string | null) {
    const res = logCall(p.id, outcome, { at });
    if (!res.ok) return toast.error(res.error);
    const label = CALL_OUTCOMES.find((o) => o.key === outcome)!.label;
    toast.success(`${p.company} : ${label.toLowerCase()} · agenda mis à jour`);
  }

  return (
    <>
    {modal}
    <section className="animate-fade-up overflow-hidden rounded-3xl border bg-card shadow-soft">
      <div className="flex items-center gap-3 bg-gradient-to-r from-amber-50 via-orange-50 to-transparent pr-4 dark:from-amber-500/10 dark:via-orange-500/5">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex min-w-0 flex-1 items-center justify-between gap-3 px-5 py-4 text-left"
      >
        <span className="flex items-center gap-3">
          <span className="relative grid size-10 place-items-center rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-white shadow-lift">
            <Phone className="size-5" />
            <span className="absolute -top-1 -right-1 grid h-5 min-w-5 place-items-center rounded-full bg-red-500 px-1 text-[10px] font-bold ring-2 ring-card tabular-nums">
              {queue.length}
            </span>
          </span>
          <span>
            <span className="block text-[15px] font-bold">À appeler aujourd&apos;hui</span>
            <span className="block text-xs text-muted-foreground">
              {isSaturday(todayYMD())
                ? "C'est samedi : seulement ceux ouverts aujourd'hui (horaires Google) et tes rappels du jour."
                : "Atlas t'a gardé ceux qui ont un numéro. Note le résultat : Chrono met l'agenda à jour."}
            </span>
          </span>
        </span>
        <ChevronDown className={cn("size-5 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
        <Button variant="brand" size="lg" className="shrink-0" onClick={() => setFocus(true)}>
          <Zap />
          Mode appel
        </Button>
      </div>

      {open && (
        <div className="grid gap-3 border-t p-4 sm:grid-cols-2 xl:grid-cols-3">
          {queue.slice(0, 30).map((p, i) => {
            const hook = hookOf(p);
            const reason = reasonOf(p);
            const late = reason.includes("retard");
            return (
              <div
                key={p.id}
                className="animate-fade-up lift flex flex-col gap-3 rounded-2xl border bg-background/60 p-4"
                style={{ animationDelay: `${Math.min(i, 8) * 50}ms` }}
              >
                <div className="flex items-start gap-3">
                  <InitialsAvatar name={p.company} className="size-11 rounded-2xl text-sm" />
                  <div className="min-w-0 flex-1">
                    <Link href={`/prospects/${p.id}`} className="block truncate text-[15px] font-bold hover:text-primary">
                      {p.contact_name ?? p.company}
                    </Link>
                    <p className="truncate text-xs text-muted-foreground">
                      {[p.contact_name ? p.company : null, p.job_title, p.city].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  {p.priority === "haute" && (
                    <span className="shrink-0 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700 dark:bg-red-500/20 dark:text-red-300">
                      Prioritaire
                    </span>
                  )}
                </div>

                <a
                  href={`tel:${p.phone!.replace(/[^\d+]/g, "")}`}
                  className="flex items-center justify-between gap-2 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 px-4 py-2.5 text-white shadow-[0_8px_20px_-8px_oklch(0.7_0.18_55/80%)] transition-transform hover:-translate-y-0.5"
                >
                  <span className="text-lg font-extrabold tracking-wide tabular-nums">{p.phone}</span>
                  <span className="grid size-8 place-items-center rounded-full bg-white/25">
                    <Phone className="size-4" />
                  </span>
                </a>

                <div className="flex flex-wrap gap-1.5">
                  <span
                    className={cn(
                      "w-fit rounded-full px-2 py-0.5 text-[11px] font-semibold",
                      late ? "bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {reason}
                  </span>
                  {saturdayOf(p)?.startsWith("ouvert") && (
                    <span className="w-fit rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200">
                      Samedi : {saturdayOf(p)}
                    </span>
                  )}
                </div>

                {hook && (
                  <p
                    tabIndex={0}
                    aria-label="Accroche de Scout (fais défiler pour tout lire)"
                    className="max-h-24 overflow-y-auto overscroll-contain rounded-xl bg-violet-50 px-3 py-2 text-xs leading-relaxed text-violet-900 [scrollbar-width:thin] focus-visible:ring-2 focus-visible:ring-violet-400 focus-visible:outline-none dark:bg-violet-500/10 dark:text-violet-200"
                  >
                    <span className="font-bold">Accroche de Scout · </span>
                    {hook}
                  </p>
                )}

                <div className="mt-auto flex flex-wrap gap-1.5 border-t pt-3">
                  {CALL_OUTCOMES.map((o) => (
                    <button
                      key={o.key}
                      type="button"
                      className={cn("rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-all hover:-translate-y-0.5", OUTCOME_TONE[o.key])}
                      onClick={() => {
                        if (o.key === "callback" || o.key === "meeting") {
                          setWhen(`${addBusinessDaysYMD(todayYMD(), o.key === "meeting" ? 2 : 1)}T10:00`);
                          setDateFor({ prospect: p, outcome: o.key });
                        } else record(p, o.key);
                      }}
                    >
                      {o.label}
                    </button>
                  ))}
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
    </section>
    </>
  );
}
