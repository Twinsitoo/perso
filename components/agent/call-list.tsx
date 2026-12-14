"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { ChevronDown, Mail, Phone, Zap } from "lucide-react";
import { CallMode } from "./call-session";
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
import { callQueue, hookFor, isSaturday, scoreOf } from "@/lib/agent/queues";
import { isMicro } from "@/lib/core/score";
import { SECTORS } from "@/lib/agent/sectors";
import { SATURDAY_PREFIX, directContactOf, genericEmailOf, hasDirectContact, standardOf } from "@/lib/core/data";
import { addBusinessDaysYMD, formatDate, formatTime, parisLocalToISO, todayYMD, toYMD } from "@/lib/format";
import { CALL_OUTCOMES, logCall, type AppData, type CallOutcome } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { Prospect } from "@/types/database";

const OUTCOME_TONE: Record<CallOutcome, string> = {
  pas_decroche: "border text-muted-foreground hover:bg-muted hover:text-foreground",
  barrage: "border text-muted-foreground hover:bg-muted hover:text-foreground",
  envoyez_mail: "border text-muted-foreground hover:bg-muted hover:text-foreground",
  rappeler: "border text-muted-foreground hover:border-amber-500/40 hover:text-amber-500",
  rdv: "border border-emerald-500/40 text-emerald-500 hover:bg-emerald-500/10",
  pas_interesse: "border text-muted-foreground hover:border-red-500/40 hover:text-red-500",
  ne_plus_appeler: "border text-muted-foreground hover:border-red-500/40 hover:text-red-500",
};
/** Sur les cartes : tout sauf « ne plus appeler » (bouton dédié sur la fiche, avec confirmation). */
const CARD_OUTCOMES = CALL_OUTCOMES.filter((o) => o.key !== "ne_plus_appeler");

/** Étiquette de secteur : pour repérer le type de client d'un coup d'œil. */
const SECTOR_TAG: Record<string, string> = {
  btp: "BTP",
  restaurant: "Restaurant",
  dentaire: "Dentaire",
  interim: "Intérim",
  auto: "Garage",
  vo: "VO",
  sante: "Santé",
  hotel: "Hôtel",
  garage: "Garage",
  immobilier: "Immobilier",
  comptable: "Comptable",
  juridique: "Juridique",
  beaute: "Beauté",
  transport: "Transport",
};

function sectorTag(label: string | null) {
  if (!label) return null;
  const key = SECTORS.find((s) => s.label === label)?.key;
  return { short: (key && SECTOR_TAG[key]) || label, tone: "border text-muted-foreground" };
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
const PAGE = 9;

export function CallList({ data, listHidden = false }: { data: AppData; listHidden?: boolean }) {
  const queue = callQueue(data);
  const [open, setOpen] = useState(true);
  const [shown, setShown] = useState(PAGE);
  const [dateFor, setDateFor] = useState<{ prospect: Prospect; outcome: CallOutcome } | null>(null);
  const [when, setWhen] = useState("");
  const [mEmail, setMEmail] = useState("");
  const [mNeed, setMNeed] = useState("");
  const [focus, setFocus] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).has("appel"));

  // Le mode appel reste monté au même endroit jusqu'à son écran de fin, même quand la liste se vide
  const modal = focus ? <CallMode data={data} onClose={() => setFocus(false)} /> : null;
  if (queue.length === 0 || listHidden) return <>{modal}</>;

  function record(p: Prospect, outcome: CallOutcome, at?: string | null) {
    const res = logCall(p.id, {
      outcome,
      at,
      meeting: outcome === "rdv" && at ? { at, email: mEmail.trim() || null, need: mNeed.trim() || null } : null,
    });
    if (!res.ok) return toast.error(res.error);
    const label = CALL_OUTCOMES.find((o) => o.key === outcome)!.label;
    toast.success(res.value.cold ? `${p.company} : 4 appels sans réponse, passé en « froid »` : `${p.company} : ${label.toLowerCase()} · agenda mis à jour`);
  }

  return (
    <>
    {modal}
    <section className=" overflow-hidden rounded-lg border bg-card">
      <div className="flex items-center gap-3 border-b pr-4">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex min-w-0 flex-1 items-center justify-between gap-3 px-5 py-4 text-left"
      >
        <span className="flex items-center gap-3">
          <span className="relative grid size-10 place-items-center rounded-md bg-primary text-primary-foreground">
            <Phone className="size-5" />
            <span className="absolute -top-1 -right-1 grid h-5 min-w-5 place-items-center rounded-full bg-red-500 px-1 text-[10px] font-semibold text-white ring-2 ring-card tabular-nums">
              {queue.length}
            </span>
          </span>
          <span>
            <span className="block text-[15px] font-semibold">À appeler aujourd&apos;hui</span>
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
          {queue.slice(0, shown).map((p, i) => {
            const hook = hookFor(data, p);
            const reason = reasonOf(p);
            const late = reason.includes("retard");
            const tag = sectorTag(p.sector);
            const direct = hasDirectContact(p);
            const sc = scoreOf(data, p);
            const risky = Boolean(p.mobile_perso) || isMicro(p);
            return (
              <div
                key={p.id}
                className="flex flex-col gap-3 rounded-lg border bg-background/60 p-4"
                style={{ animationDelay: `${Math.min(i, 8) * 50}ms` }}
              >
                <div className="-mb-1 flex items-center gap-1.5">
                  {tag && (
                    <span className={cn("w-fit max-w-full truncate rounded px-1.5 py-0.5 text-[10px] font-medium tracking-[0.08em] uppercase", tag.tone)}>
                      {tag.short}
                    </span>
                  )}
                  <span className={cn("rounded border px-1.5 py-0.5 text-[10px] font-medium", sc.offer === "infra" ? "border-primary/40 text-primary" : "text-muted-foreground")}>
                    {sc.offer === "infra" ? "Infra" : "Agent seul"}
                  </span>
                  {risky && (
                    <span className="rounded border border-amber-500/40 px-1.5 py-0.5 text-[10px] font-medium text-amber-500" title="Mobile perso ou micro-entreprise : peut être considéré comme un particulier">
                      {p.mobile_perso ? "Mobile perso" : "Micro / EI"}
                    </span>
                  )}
                  <span className="ml-auto text-[12px] font-semibold tabular-nums" title="Score de priorité / 100">
                    {sc.score}
                  </span>
                </div>
                <div className="flex items-start gap-3">
                  <InitialsAvatar name={p.company} className="size-11 rounded-lg text-sm" />
                  <div className="min-w-0 flex-1">
                    <Link href={`/prospects/${p.id}`} className="block truncate text-[15px] font-semibold hover:text-primary">
                      {p.contact_name ?? p.company}
                    </Link>
                    <p className="truncate text-xs text-muted-foreground">
                      {[p.contact_name ? p.company : null, p.job_title, p.city].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  {p.priority === "haute" && (
                    <span className="shrink-0 rounded border border-primary/40 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                      Prioritaire
                    </span>
                  )}
                </div>

                <a
                  href={`tel:${p.phone!.replace(/[^\d+]/g, "")}`}
                  className="flex items-center justify-between gap-2 rounded-md bg-primary px-3.5 py-2 text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  <span className="min-w-0">
                    <span className="block font-mono text-[15px] font-medium tracking-wide tabular-nums">{p.phone}</span>
                    {direct === true && standardOf(p) && (
                      <span className="block text-[10px] font-semibold opacity-80">Ligne du gérant · standard : {standardOf(p)}</span>
                    )}
                  </span>
                  <span className="grid size-7 shrink-0 place-items-center rounded bg-white/15">
                    <Phone className="size-4" />
                  </span>
                </a>

                {p.email ? (
                  <a
                    href={`mailto:${p.email}`}
                    className="-mt-1 flex items-center gap-1.5 truncate rounded-lg bg-muted/60 px-3 py-1.5 text-xs font-semibold hover:text-primary"
                    title={genericEmailOf(p) ? `Accueil : ${genericEmailOf(p)}` : undefined}
                  >
                    <Mail className="size-3.5 shrink-0" />
                    <span className="truncate">{p.email}</span>
                    {genericEmailOf(p) && <span className="shrink-0 text-[10px] font-medium text-muted-foreground">· gérant</span>}
                  </a>
                ) : (
                  <p className="-mt-1 flex items-center gap-1.5 rounded-lg bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
                    <Mail className="size-3.5 shrink-0" />
                    Pas d&apos;email trouvé
                  </p>
                )}

                {direct === true && (
                  <p className="-mt-1 rounded-md border border-emerald-500/25 px-3 py-1.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                    ✅ Contact direct du gérant : {directContactOf(p)}
                  </p>
                )}
                {direct === false && (
                  <p className="-mt-1 rounded-md border px-3 py-1.5 text-[11px] text-muted-foreground">
                    ⚠️ Pas de contact direct trouvé : ce numéro est le standard, demande {p.contact_name ?? "le gérant"}.
                  </p>
                )}

                <div className="flex flex-wrap gap-1.5">
                  <span
                    className={cn(
                      "w-fit rounded px-1.5 py-0.5 text-[11px] font-medium",
                      late ? "border border-red-500/30 text-red-500" : "border text-muted-foreground",
                    )}
                  >
                    {reason}
                  </span>
                  {saturdayOf(p)?.startsWith("ouvert") && (
                    <span className="w-fit rounded border border-emerald-500/30 px-1.5 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                      Samedi : {saturdayOf(p)}
                    </span>
                  )}
                </div>

                {hook && (
                  <p
                    tabIndex={0}
                    aria-label="Accroche (fais défiler pour tout lire)"
                    className="max-h-24 overflow-y-auto overscroll-contain rounded-md bg-muted/60 px-3 py-2 text-xs leading-relaxed text-foreground/80 [scrollbar-width:thin] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <span className="font-semibold">{hook.fromTest ? "Test appel raté · " : "Accroche de Scout · "}</span>
                    {hook.text}
                  </p>
                )}

                <div className="mt-auto flex flex-wrap gap-1.5 border-t pt-3">
                  {CARD_OUTCOMES.map((o) => (
                    <button
                      key={o.key}
                      type="button"
                      className={cn("rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors", OUTCOME_TONE[o.key])}
                      onClick={() => {
                        if (o.key === "rappeler" || o.key === "rdv") {
                          setWhen(`${addBusinessDaysYMD(todayYMD(), o.key === "rdv" ? 2 : 1)}T10:00`);
                          setMEmail(p.email ?? "");
                          setMNeed("");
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
          {queue.length > shown && (
            <button
              type="button"
              onClick={() => setShown((n) => n + PAGE)}
              className="rounded-lg border border-dashed p-4 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground sm:col-span-2 xl:col-span-3"
            >
              Afficher {Math.min(PAGE, queue.length - shown)} de plus · {queue.length - shown} restant{queue.length - shown > 1 ? "s" : ""} (ou lance le mode appel)
            </button>
          )}
        </div>
      )}

      <Dialog open={dateFor !== null} onOpenChange={(o) => !o && setDateFor(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{dateFor?.outcome === "rdv" ? "RDV Google Meet" : "Quand rappeler ?"}</DialogTitle>
            <DialogDescription>{dateFor?.prospect.company} · ajouté automatiquement à l&apos;agenda.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="call-when">Date et heure</Label>
            <Input id="call-when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
          </div>
          {dateFor?.outcome === "rdv" && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="call-email">Email du contact</Label>
                <Input id="call-email" type="email" value={mEmail} onChange={(e) => setMEmail(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="call-need">Besoin principal</Label>
                <Input id="call-need" value={mNeed} onChange={(e) => setMNeed(e.target.value)} placeholder="Appels manqués le midi, relance devis…" />
              </div>
            </>
          )}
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
