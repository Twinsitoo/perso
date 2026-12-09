"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Check, Copy, Globe, Phone, SkipForward, TriangleAlert, UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LinkedinIcon } from "@/components/ui/linkedin-icon";
import { CheckLine, ManagerBadge } from "@/components/prospects/manager-card";
import { verifySummary } from "@/components/prospects/verify-managers";
import { needsCheck } from "@/lib/core/verify";
import { PERSON_LINKEDIN } from "@/lib/core/data";
import { Done, Overlay, isTyping, useKeys } from "./focus-modes";
import { callQueue, scoreOf } from "@/lib/agent/queues";
import { isMobile } from "@/lib/core/reach";
import { CALL_OUTCOMES, DEFAULT_DAILY_GOAL, MAX_NO_ANSWER, callTiming, dayCounters, nextRetry, type CallOutcome } from "@/lib/core/calls";
import { callStatusLabel } from "@/lib/core/data";
import { SECTOR_SHORT, isMicro, targetSectorOf } from "@/lib/core/score";
import { objectionsOf, renderObjection, renderScript } from "@/lib/core/scripts";
import { TEST_RESULTS, lastTests } from "@/lib/core/test-call";
import { addBusinessDaysYMD, formatDate, formatTime, isoToParisLocal, parisLocalToISO, todayYMD, toYMD } from "@/lib/format";
import { agentSettings, logCall, markNotManager, setDailyCallGoal, type AppData } from "@/lib/store";
import { personalizeFollowUp, verifyManagers } from "@/lib/agent/client";
import { useAgentStatus } from "./use-agent-status";
import { cn } from "@/lib/utils";
import type { Prospect } from "@/types/database";

/* ---------- Mode session d'appels : un prospect à la fois, script + objections + 7 résultats ---------- */

const OUTCOME_TONE: Record<CallOutcome, string> = {
  pas_decroche: "hover:bg-muted",
  barrage: "hover:bg-muted",
  pas_interesse: "hover:border-red-500/50",
  envoyez_mail: "hover:bg-muted",
  rappeler: "hover:border-amber-500/50",
  rdv: "border-emerald-500/50 bg-emerald-500/10 hover:bg-emerald-500/20",
  ne_plus_appeler: "text-red-500 hover:border-red-500/50",
};

const NEEDS_FORM: CallOutcome[] = ["barrage", "envoyez_mail", "rappeler", "rdv", "ne_plus_appeler"];

function reasonOf(p: Prospect) {
  const today = todayYMD();
  if (p.next_call_at && toYMD(p.next_call_at) <= today) return `Rappel prévu ${toYMD(p.next_call_at) === today ? `à ${formatTime(p.next_call_at)}` : "en retard"}`;
  if (p.next_follow_up && p.next_follow_up < today) return `Relance en retard (${formatDate(p.next_follow_up)})`;
  if (p.next_follow_up === today) return "Relance du jour";
  return "Premier appel";
}

function Counter({ label, value, sub }: { label: string; value: number; sub?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{label}</p>
      <p className="text-lg leading-tight font-semibold tabular-nums">
        {value}
        {sub}
      </p>
    </div>
  );
}

export function CallMode({ data, onClose }: { data: AppData; onClose: () => void }) {
  // File figée au lancement : portables (06/07) d'abord, puis score décroissant, puis rappel programmé le plus ancien
  const [ids] = useState(() =>
    callQueue(data)
      .map((p) => ({ p, m: isMobile(p.phone) ? 1 : 0, s: scoreOf(data, p).score }))
      .sort((a, b) => b.m - a.m || b.s - a.s || (a.p.next_call_at ?? "9").localeCompare(b.p.next_call_at ?? "9"))
      .map((x) => x.p.id),
  );
  const [index, setIndex] = useState(0);
  const [pending, setPending] = useState<CallOutcome | null>(null);
  const [when, setWhen] = useState("");
  const [email, setEmail] = useState("");
  const [need, setNeed] = useState("");
  const [problem, setProblem] = useState("");
  const status = useAgentStatus();
  const [note, setNote] = useState("");
  const [objection, setObjection] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [tally, setTally] = useState<Partial<Record<CallOutcome, number>>>({});
  const [editGoal, setEditGoal] = useState(false);
  const [notManager, setNotManager] = useState<string | null>(null);
  const noteRef = useRef<HTMLInputElement>(null);

  // Avant d'appeler : vérifie au registre (gratuit) que les gérants de la session sont toujours en poste
  useEffect(() => {
    const today = todayYMD();
    const todo = ids.map((id) => data.prospects.find((x) => x.id === id)).filter((x): x is Prospect => Boolean(x?.contact_name && needsCheck(x, today)));
    if (!todo.length) return;
    verifyManagers(todo, agentSettings(data.settings))
      .then((r) => {
        if (r.changed || r.closed) toast.warning(verifySummary(r));
      })
      .catch(() => null);
    // une seule fois, au lancement de la session
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const byId = new Map(data.prospects.map((p) => [p.id, p]));
  const p = index < ids.length ? byId.get(ids[index]) : undefined;
  const finished = index >= ids.length;
  const counters = dayCounters(data.interactions);
  const goal = data.settings.daily_call_goal ?? DEFAULT_DAILY_GOAL;
  const objections = objectionsOf(data.settings);
  const test = p ? (lastTests(data.interactions).get(p.id) ?? null) : null;
  const script = p ? renderScript(data.settings, p, test) : [];
  const timing = p ? callTiming(p.sector) : null;

  function next() {
    setPending(null);
    setNotManager(null);
    setCopied(false);
    setNote("");
    setObjection(null);
    setIndex((i) => i + 1);
  }

  function record(outcome: CallOutcome) {
    if (!p) return;
    const at = parisLocalToISO(when);
    const res = logCall(p.id, {
      outcome,
      at: outcome === "rappeler" || outcome === "barrage" ? at : null,
      note,
      objection,
      email: outcome === "envoyez_mail" ? email : null,
      problem: outcome === "envoyez_mail" ? problem.trim() || null : null,
      meeting: outcome === "rdv" && at ? { at, email: email.trim() || null, need: need.trim() || null } : null,
    });
    if (!res.ok) return toast.error(res.error);
    if (res.value.cold) toast(`${p.company} : ${MAX_NO_ANSWER} appels sans réponse, passé en « froid »`);
    if (outcome === "rdv") toast.success(`RDV pris avec ${p.company}`);
    if (outcome === "envoyez_mail" && res.value.draftId) {
      const company = p.company;
      const draftId = res.value.draftId;
      toast.success(`Email de suivi pour ${company} prêt dans Emails · rappel prévu à J+2`);
      // Plume personnalise le brouillon en arrière-plan (jamais envoyé sans relecture)
      if (status?.ai) void personalizeFollowUp(draftId, problem.trim() || note.trim() || null, agentSettings(data.settings)).catch(() => null);
    }
    setTally((t) => ({ ...t, [outcome]: (t[outcome] ?? 0) + 1 }));
    next();
  }

  function choose(outcome: CallOutcome) {
    if (!p) return;
    if (!NEEDS_FORM.includes(outcome)) return record(outcome);
    const attempts = p.call_attempts ?? 0;
    if (outcome === "rappeler") setWhen(`${addBusinessDaysYMD(todayYMD(), 1)}T10:00`);
    if (outcome === "barrage") setWhen(isoToParisLocal(nextRetry(p, attempts)));
    if (outcome === "rdv") setWhen(`${addBusinessDaysYMD(todayYMD(), 2)}T10:00`);
    setEmail(p.email ?? "");
    setNeed("");
    setProblem(note);
    setPending(outcome);
  }

  useKeys((e) => {
    if (e.key === "Escape") {
      if (pending) return setPending(null);
      return onClose();
    }
    if (finished) return;
    if (pending && e.key === "Enter") {
      e.preventDefault();
      return record(pending);
    }
    if (isTyping(e)) return;
    const n = Number(e.key);
    // preventDefault : la touche ne doit pas s'écrire dans le champ qui s'ouvre
    if (n >= 1 && n <= CALL_OUTCOMES.length) {
      e.preventDefault();
      return choose(CALL_OUTCOMES[n - 1].key);
    }
    if (e.key.toLowerCase() === "n") {
      e.preventDefault();
      return noteRef.current?.focus();
    }
    if (e.key === "ArrowRight" || e.key.toLowerCase() === "s") {
      e.preventDefault();
      return next();
    }
  });

  if (!p && !finished) queueMicrotask(next);

  const total = Object.values(tally).reduce((s, n) => s + (n ?? 0), 0);
  const sc = p ? scoreOf(data, p) : null;
  const sector = p ? targetSectorOf(p.sector) : null;
  const chosen = objections.find((o) => o.label === objection) ?? null;

  return (
    <Overlay title="Mode appel" progress={{ index, total: ids.length }} onClose={onClose} tone="bg-primary">
      <div className="mx-auto mb-5 flex max-w-6xl flex-wrap items-end gap-x-8 gap-y-3 rounded-lg border bg-card px-5 py-3">
        <div className="min-w-0">
          <p className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">Appels aujourd&apos;hui</p>
          <p className="flex items-baseline gap-1 text-lg leading-tight font-semibold tabular-nums">
            {counters.calls}
            <span className="text-[13px] font-normal text-muted-foreground">/</span>
            {editGoal ? (
              <input
                autoFocus
                defaultValue={goal}
                inputMode="numeric"
                aria-label="Objectif d'appels du jour"
                className="w-14 rounded border bg-background px-1 text-[13px]"
                onBlur={(e) => {
                  const v = Number(e.target.value);
                  if (v > 0) setDailyCallGoal(v);
                  setEditGoal(false);
                }}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              />
            ) : (
              <button type="button" className="text-[13px] font-normal text-muted-foreground hover:text-foreground" title="Changer l'objectif" onClick={() => setEditGoal(true)}>
                {goal}
              </button>
            )}
          </p>
          <div className="mt-1 h-1 w-36 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${Math.min(100, (counters.calls / goal) * 100)}%` }} />
          </div>
        </div>
        <Counter label="Décrochés" value={counters.answered} />
        <Counter label="Conversations" value={counters.conversations} />
        <Counter label="RDV" value={counters.meetings} />
        {timing && (
          <p className={cn("ml-auto max-w-sm text-[12px]", timing.good ? "text-emerald-500" : "text-muted-foreground")}>
            {timing.good ? "Bon créneau pour ce secteur. " : "Créneau conseillé : "}
            {timing.good ? (timing.bestDay ? "" : "Mardi-jeudi restent les meilleurs jours.") : timing.advice}
          </p>
        )}
      </div>

      {finished ? (
        <Done
          title={total ? "Session d'appels terminée" : "Plus personne à appeler"}
          lines={[
            `${total} appel${total > 1 ? "s" : ""} notés dans cette session`,
            ...CALL_OUTCOMES.filter((o) => tally[o.key]).map((o) => `${o.label} : ${tally[o.key]}`),
            ...(total ? ["Rappels reprogrammés automatiquement dans l'agenda."] : []),
          ]}
          onClose={onClose}
          cta={{ href: "/agenda", label: "Voir l'agenda" }}
        />
      ) : p && sc ? (
        <div key={p.id} className="mx-auto grid max-w-6xl gap-5 xl:grid-cols-[1fr_1.15fr_0.85fr]">
          {/* Fiche */}
          <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-medium">
                {sector && <span className="rounded border px-1.5 py-0.5 tracking-[0.08em] text-muted-foreground uppercase">{SECTOR_SHORT[sector]}</span>}
                <span className={cn("rounded border px-1.5 py-0.5", sc.offer === "infra" ? "border-primary/40 text-primary" : "text-muted-foreground")}>
                  {sc.offer === "infra" ? "Offre infra" : "Agent seul"}
                </span>
                <span className="rounded border px-1.5 py-0.5 text-muted-foreground tabular-nums">Score {sc.score}</span>
                <span className="rounded border px-1.5 py-0.5 text-muted-foreground">{reasonOf(p)}</span>
                <ManagerBadge prospect={p} />
              </div>
              <p className="text-2xl font-semibold tracking-tight">{p.company}</p>
              <p className="text-sm text-muted-foreground">
                {[p.contact_name, p.job_title, p.city].filter(Boolean).join(" · ") || "Dirigeant non identifié"}
              </p>
              <CheckLine prospect={p} compact />
              <p className="text-[12px] text-muted-foreground">
                {callStatusLabel(p.call_status)}
                {p.call_attempts ? ` · ${p.call_attempts} essai${p.call_attempts > 1 ? "s" : ""} sans réponse` : ""}
              </p>
            </div>

            <a
              href={`tel:${p.phone!.replace(/[^\d+]/g, "")}`}
              className="flex items-center justify-between gap-3 rounded-lg bg-primary px-5 py-4 text-primary-foreground hover:bg-primary/90"
            >
              <span className="font-mono text-2xl font-medium tracking-wide tabular-nums">{p.phone}</span>
              <span className="grid size-10 place-items-center rounded-full bg-white/20">
                <Phone className="size-5" />
              </span>
            </a>

            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  await navigator.clipboard.writeText(p.phone!).catch(() => null);
                  setCopied(true);
                }}
              >
                {copied ? <Check /> : <Copy />}
                {copied ? "Copié" : "Copier"}
              </Button>
              {p.website && (
                <a href={p.website} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium hover:bg-accent">
                  <Globe className="size-3.5" />
                  Site
                </a>
              )}
              {p.linkedin_url && (
                <a href={p.linkedin_url} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium hover:bg-accent">
                  <LinkedinIcon className="size-3.5" />
                  {PERSON_LINKEDIN.test(p.linkedin_url) ? "LinkedIn du gérant" : "LinkedIn"}
                </a>
              )}
              <Link href={`/prospects/${p.id}`} className="inline-flex h-8 items-center rounded-md border px-3 text-xs font-medium hover:bg-accent">
                Fiche
              </Link>
              <button
                type="button"
                onClick={() => setNotManager((v) => (v === null ? "" : null))}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-amber-500/40 px-3 text-xs font-medium text-amber-600 hover:bg-amber-500/10 dark:text-amber-400"
              >
                <UserX className="size-3.5" />
                Plus le gérant
              </button>
            </div>
            {notManager !== null && (
              <form
                className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/5 p-2.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  const res = markNotManager(p.id, notManager);
                  if (!res.ok) return toast.error(res.error);
                  toast.success(notManager.trim() ? `Gérant mis à jour : ${notManager.trim()}` : "Ancien gérant retiré : la fiche attend le nom du nouveau");
                  setNotManager(null);
                }}
              >
                <Input
                  autoFocus
                  value={notManager}
                  onChange={(e) => setNotManager(e.target.value)}
                  placeholder="Nom du nouveau gérant (si on te l'a donné)"
                  className="h-8 min-w-0 flex-1 text-xs"
                />
                <Button type="submit" size="sm">
                  Enregistrer
                </Button>
              </form>
            )}

            {test && (
              <p className="text-[12px] text-muted-foreground">
                Test appel : <span className={cn("font-medium", test.failed ? "text-primary" : "text-foreground")}>{TEST_RESULTS.find((r) => r.key === test.result)?.label}</span> le{" "}
                {formatDate(test.at)} à {formatTime(test.at)}
              </p>
            )}
            {(p.mobile_perso || isMicro(p)) && (
              <p className="flex gap-2 rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[12px]">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-amber-500" />
                {p.mobile_perso ? "Numéro perso" : "Micro-entreprise / EI"} : présente-toi clairement, parle de son activité pro, respecte tout refus.
              </p>
            )}
          </div>

          {/* Script + objections */}
          <div className="space-y-4">
            <div className="rounded-lg border bg-card">
              <p className="border-b px-4 py-2 text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">
                Script {sector ? SECTOR_SHORT[sector] : ""} · 45 s, objectif RDV
              </p>
              <ol className="space-y-2.5 px-4 py-3">
                {script.map((s, i) => (
                  <li key={i} className={cn("flex gap-3 text-[14px] leading-relaxed", s.fromTest && "rounded-md bg-primary/10 px-2 py-1.5 -mx-2")}>
                    <span className="mt-0.5 w-4 shrink-0 text-[11px] font-semibold text-muted-foreground tabular-nums">{i + 1}</span>
                    <span>{s.text}</span>
                  </li>
                ))}
              </ol>
            </div>

            <div className="rounded-lg border bg-card">
              <p className="border-b px-4 py-2 text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">Objection</p>
              <div className="flex flex-wrap gap-1.5 px-4 py-3">
                {objections.map((o) => (
                  <button
                    key={o.label}
                    type="button"
                    onClick={() => setObjection(objection === o.label ? null : o.label)}
                    className={cn(
                      "rounded-md border px-2.5 py-1 text-[12px] transition-colors",
                      objection === o.label ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              {chosen && <p className="border-t px-4 py-3 text-[14px] leading-relaxed">{renderObjection(chosen, p)}</p>}
            </div>
          </div>

          {/* Résultat */}
          <div className="space-y-2">
            <p className="text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">Résultat</p>
            {CALL_OUTCOMES.map((o, i) => (
              <button
                key={o.key}
                type="button"
                onClick={() => choose(o.key)}
                title={o.hint}
                className={cn(
                  "flex w-full items-center justify-between rounded-md border px-4 py-2.5 text-left text-[14px] font-medium transition-colors",
                  OUTCOME_TONE[o.key],
                  pending === o.key && "ring-2 ring-primary",
                )}
              >
                {o.label}
                <kbd className="rounded border px-1.5 text-[11px] text-muted-foreground">{i + 1}</kbd>
              </button>
            ))}

            {pending && (
              <div className="space-y-2 rounded-md border bg-card p-3">
                {(pending === "rappeler" || pending === "barrage" || pending === "rdv") && (
                  <label className="block space-y-1">
                    <span className="text-[12px] font-medium">
                      {pending === "rdv" ? "Date du Google Meet" : pending === "barrage" ? "Quand le patron est joignable ?" : "Quand rappeler ?"}
                    </span>
                    <Input type="datetime-local" autoFocus value={when} onChange={(e) => setWhen(e.target.value)} />
                  </label>
                )}
                {(pending === "envoyez_mail" || pending === "rdv") && (
                  <label className="block space-y-1">
                    <span className="text-[12px] font-medium">Email du contact</span>
                    <Input type="email" autoFocus={pending === "envoyez_mail"} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="prenom@entreprise.fr" />
                  </label>
                )}
                {pending === "envoyez_mail" && (
                  <label className="block space-y-1">
                    <span className="text-[12px] font-medium">Problème évoqué (repris dans l&apos;email)</span>
                    <Input value={problem} onChange={(e) => setProblem(e.target.value)} placeholder="Appels manqués le midi, devis non relancés…" />
                  </label>
                )}
                {pending === "rdv" && (
                  <label className="block space-y-1">
                    <span className="text-[12px] font-medium">Besoin principal</span>
                    <Input value={need} onChange={(e) => setNeed(e.target.value)} placeholder="Appels manqués le midi, relance devis…" />
                  </label>
                )}
                {pending === "ne_plus_appeler" && <p className="text-[12px] text-muted-foreground">Définitif : numéro et nom ajoutés à la liste « ne plus appeler ».</p>}
                <Button className="w-full" onClick={() => record(pending)}>
                  <Check />
                  Valider et suivant <kbd className="ml-1 rounded border border-white/40 px-1 text-[10px]">Entrée</kbd>
                </Button>
              </div>
            )}

            <Input
              ref={noteRef}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Note rapide (touche N)"
              className="mt-2"
              onKeyDown={(e) => e.key === "Escape" && (e.target as HTMLInputElement).blur()}
            />
            <Button variant="ghost" className="w-full" onClick={next}>
              <SkipForward />
              Passer <kbd className="ml-1 rounded border px-1 text-[10px]">→</kbd>
            </Button>
          </div>
        </div>
      ) : null}
    </Overlay>
  );
}
