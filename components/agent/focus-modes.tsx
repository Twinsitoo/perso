"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { ArrowRight, Check, Copy, Globe, Loader2, Phone, PartyPopper, Send, SkipForward, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InitialsAvatar } from "@/components/ui/initials-avatar";
import { LinkedinIcon } from "@/components/ui/linkedin-icon";
import { composeEmail, sendDraft } from "@/lib/agent/client";
import { callQueue } from "@/lib/agent/queues";
import { addBusinessDaysYMD, formatDate, formatTime, parisLocalToISO, todayYMD, toYMD } from "@/lib/format";
import { CALL_OUTCOMES, agentSettings, deleteDraft, logCall, updateDraft, type AppData, type CallOutcome } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { Prospect } from "@/types/database";

/* ---------- Coque plein écran ---------- */

function Overlay({
  title,
  progress,
  onClose,
  children,
  tone,
}: {
  title: string;
  progress: { index: number; total: number };
  onClose: () => void;
  children: React.ReactNode;
  tone: string;
}) {
  const pct = progress.total ? Math.round((Math.min(progress.index, progress.total) / progress.total) * 100) : 100;
  // Portail : l'écran reste plein écran même si un parent est animé (transform)
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);
  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col bg-background/95 backdrop-blur-md" role="dialog" aria-modal="true" aria-label={title}>
      <div className="flex items-center justify-between gap-4 border-b bg-card/80 px-4 py-3 sm:px-8">
        <div className="flex items-center gap-3">
          <span className={cn("grid size-9 place-items-center rounded-xl text-white", tone)}>
            {title.startsWith("Mode appel") ? <Phone className="size-4" /> : <Send className="size-4" />}
          </span>
          <div>
            <p className="text-[15px] font-bold">{title}</p>
            <p className="text-xs text-muted-foreground tabular-nums">
              {Math.min(progress.index + 1, progress.total)} / {progress.total}
            </p>
          </div>
        </div>
        <div className="hidden h-2 flex-1 overflow-hidden rounded-full bg-muted sm:block sm:max-w-md">
          <div className="h-full rounded-full bg-brand transition-all duration-500" style={{ width: `${pct}%` }} />
        </div>
        <Button variant="ghost" onClick={onClose}>
          <X />
          Fermer <kbd className="ml-1 hidden rounded border px-1 text-[10px] sm:inline">Échap</kbd>
        </Button>
      </div>
      <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8 sm:py-10">{children}</div>
    </div>,
    document.body,
  );
}

function Done({ title, lines, onClose, cta }: { title: string; lines: string[]; onClose: () => void; cta?: { href: string; label: string } }) {
  return (
    <div className="animate-fade-up mx-auto grid max-w-md place-items-center gap-4 py-16 text-center">
      <span className="grid size-16 place-items-center rounded-3xl bg-brand text-white shadow-lift">
        <PartyPopper className="size-8" />
      </span>
      <p className="text-2xl font-extrabold">{title}</p>
      <ul className="space-y-1 text-[14px] text-muted-foreground">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <div className="flex gap-2">
        {cta && (
          <Link href={cta.href} onClick={onClose} className="inline-flex h-10 items-center gap-2 rounded-xl border bg-card px-4 text-sm font-semibold hover:bg-accent">
            {cta.label}
            <ArrowRight className="size-4" />
          </Link>
        )}
        <Button variant="brand" size="lg" onClick={onClose}>
          Terminer
        </Button>
      </div>
    </div>
  );
}

function useKeys(handler: (e: KeyboardEvent) => void) {
  useEffect(() => {
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [handler]);
}

const isTyping = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
};

/* ---------- Mode appel : un prospect à la fois, on enchaîne ---------- */

const OUTCOME_STYLE: Record<CallOutcome, string> = {
  no_answer: "bg-muted text-foreground hover:bg-muted/70",
  talked: "bg-sky-500 text-white hover:bg-sky-600",
  callback: "bg-amber-400 text-amber-950 hover:bg-amber-500",
  meeting: "bg-emerald-500 text-white hover:bg-emerald-600",
  not_interested: "bg-red-100 text-red-700 hover:bg-red-200 dark:bg-red-500/20 dark:text-red-200",
};

function pick(p: Prospect, prefix: string) {
  return p.needs?.split("\n").find((l) => l.startsWith(prefix))?.slice(prefix.length) ?? null;
}

function reasonOf(p: Prospect) {
  const today = todayYMD();
  if (p.next_call_at && toYMD(p.next_call_at) <= today) return `Rappel prévu ${toYMD(p.next_call_at) === today ? `à ${formatTime(p.next_call_at)}` : "en retard"}`;
  if (p.next_follow_up && p.next_follow_up < today) return `Relance en retard (${formatDate(p.next_follow_up)})`;
  if (p.next_follow_up === today) return "Relance du jour";
  return "Premier appel";
}

export function CallMode({ data, onClose }: { data: AppData; onClose: () => void }) {
  const [ids] = useState(() => callQueue(data).map((p) => p.id));
  const [index, setIndex] = useState(0);
  const [pending, setPending] = useState<CallOutcome | null>(null);
  const [when, setWhen] = useState("");
  const [tally, setTally] = useState<Partial<Record<CallOutcome, number>>>({});
  const [copied, setCopied] = useState(false);

  const byId = new Map(data.prospects.map((p) => [p.id, p]));
  const p = index < ids.length ? byId.get(ids[index]) : undefined;
  const finished = index >= ids.length;

  function next() {
    setPending(null);
    setCopied(false);
    setIndex((i) => i + 1);
  }

  function record(outcome: CallOutcome, at?: string | null) {
    if (!p) return;
    const res = logCall(p.id, outcome, { at });
    if (!res.ok) return toast.error(res.error);
    setTally((t) => ({ ...t, [outcome]: (t[outcome] ?? 0) + 1 }));
    next();
  }

  function choose(outcome: CallOutcome) {
    if (outcome === "callback" || outcome === "meeting") {
      setWhen(`${addBusinessDaysYMD(todayYMD(), outcome === "meeting" ? 2 : 1)}T10:00`);
      setPending(outcome);
    } else record(outcome);
  }

  function confirmDate() {
    const iso = parisLocalToISO(when);
    if (!iso || !pending) return toast.error("Date invalide.");
    record(pending, iso);
  }

  useKeys((e) => {
    if (e.key === "Escape") return onClose();
    if (finished) return;
    if (pending && e.key === "Enter") {
      e.preventDefault();
      return confirmDate();
    }
    if (isTyping(e)) return;
    const n = Number(e.key);
    // preventDefault : la touche ne doit pas être tapée dans le champ date qui s'ouvre
    if (n >= 1 && n <= CALL_OUTCOMES.length) {
      e.preventDefault();
      return choose(CALL_OUTCOMES[n - 1].key);
    }
    if (e.key === "ArrowRight" || e.key.toLowerCase() === "s") {
      e.preventDefault();
      return next();
    }
  });

  if (!p && !finished) {
    // Prospect supprimé entre-temps : on passe au suivant au prochain rendu
    queueMicrotask(next);
  }

  const hook = p ? pick(p, "Accroche : ") : null;
  const idea = p ? pick(p, "Idée d'automatisation : ") : null;
  const total = Object.values(tally).reduce((s, n) => s + (n ?? 0), 0);

  return (
    <Overlay title="Mode appel" progress={{ index, total: ids.length }} onClose={onClose} tone="bg-gradient-to-br from-amber-400 to-orange-500">
      {finished ? (
        <Done
          title={total ? "Session d'appels terminée !" : "Plus personne à appeler"}
          lines={[
            `${total} appel${total > 1 ? "s" : ""} notés`,
            ...CALL_OUTCOMES.filter((o) => tally[o.key]).map((o) => `${o.label} : ${tally[o.key]}`),
            ...(total ? ["Chrono a mis l'agenda à jour."] : []),
          ]}
          onClose={onClose}
          cta={{ href: "/emails", label: "Valider les emails" }}
        />
      ) : p ? (
        <div key={p.id} className="animate-fade-up mx-auto grid max-w-4xl gap-6 lg:grid-cols-[1.1fr_1fr]">
          <div className="space-y-5">
            <div className="flex items-start gap-4">
              <InitialsAvatar name={p.company} className="size-16 rounded-3xl text-lg" />
              <div className="min-w-0">
                <p className="text-2xl font-extrabold tracking-tight">{p.contact_name ?? p.company}</p>
                <p className="text-sm text-muted-foreground">{[p.contact_name ? p.company : null, p.job_title, p.city].filter(Boolean).join(" · ")}</p>
                <span className="mt-2 inline-block rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-semibold">{reasonOf(p)}</span>
              </div>
            </div>

            <a
              href={`tel:${p.phone!.replace(/[^\d+]/g, "")}`}
              className="flex items-center justify-between gap-3 rounded-3xl bg-gradient-to-r from-amber-400 to-orange-500 px-6 py-5 text-white shadow-lift transition-transform hover:-translate-y-0.5"
            >
              <span className="text-3xl font-extrabold tracking-wide tabular-nums">{p.phone}</span>
              <span className="grid size-12 place-items-center rounded-full bg-white/25">
                <Phone className="size-6" />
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
                {copied ? "Copié" : "Copier le numéro"}
              </Button>
              {p.website && (
                <a href={p.website} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-xl border bg-card px-3 text-xs font-semibold hover:bg-accent">
                  <Globe className="size-3.5" />
                  Site
                </a>
              )}
              {p.linkedin_url && (
                <a href={p.linkedin_url} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-xl border bg-card px-3 text-xs font-semibold hover:bg-accent">
                  <LinkedinIcon className="size-3.5" />
                  LinkedIn
                </a>
              )}
              <Link href={`/prospects/${p.id}`} className="inline-flex h-8 items-center rounded-xl border bg-card px-3 text-xs font-semibold hover:bg-accent">
                Fiche complète
              </Link>
            </div>

            {hook && (
              <div className="rounded-2xl bg-violet-50 px-4 py-3 dark:bg-violet-500/10">
                <p className="mb-1 text-[11px] font-bold tracking-wide text-violet-700 uppercase dark:text-violet-300">Ton accroche</p>
                <p className="text-[15px] leading-relaxed">{hook}</p>
              </div>
            )}
            {idea && (
              <div className="rounded-2xl bg-amber-50 px-4 py-3 dark:bg-amber-500/10">
                <p className="mb-1 text-[11px] font-bold tracking-wide text-amber-700 uppercase dark:text-amber-300">Automatisation à proposer</p>
                <p className="text-[14px]">{idea}</p>
              </div>
            )}
          </div>

          <div className="space-y-3">
            <p className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">Résultat de l&apos;appel</p>
            {CALL_OUTCOMES.map((o, i) => (
              <button
                key={o.key}
                type="button"
                onClick={() => choose(o.key)}
                className={cn(
                  "flex w-full items-center justify-between rounded-2xl px-5 py-4 text-left text-[15px] font-bold transition-all hover:-translate-y-0.5",
                  OUTCOME_STYLE[o.key],
                  pending === o.key && "ring-4 ring-primary/40",
                )}
              >
                {o.label}
                <kbd className="rounded-lg bg-black/10 px-2 py-0.5 text-xs font-bold">{i + 1}</kbd>
              </button>
            ))}
            {pending && (
              <div className="animate-fade-up space-y-2 rounded-2xl border bg-card p-4">
                <label htmlFor="cm-when" className="text-[13px] font-semibold">
                  {pending === "meeting" ? "Date du rendez-vous" : "Quand rappeler ?"}
                </label>
                <input
                  id="cm-when"
                  type="datetime-local"
                  autoFocus
                  value={when}
                  onChange={(e) => setWhen(e.target.value)}
                  className="h-10 w-full rounded-xl border bg-background px-3 text-sm"
                />
                <Button variant="brand" className="w-full" onClick={confirmDate}>
                  <Check />
                  Valider et suivant <kbd className="ml-1 rounded border border-white/40 px-1 text-[10px]">Entrée</kbd>
                </Button>
              </div>
            )}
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

/* ---------- Validation express des emails ---------- */

export function EmailExpress({ data, canSend, onClose }: { data: AppData; canSend: boolean; onClose: () => void }) {
  const agent = agentSettings(data.settings);
  const [ids] = useState(() => data.drafts.filter((d) => d.status === "draft").map((d) => d.id));
  const [index, setIndex] = useState(0);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(0);
  const [skipped, setSkipped] = useState(0);
  const [edits, setEdits] = useState<Record<string, { subject: string; body: string; to: string }>>({});

  const draft = index < ids.length ? data.drafts.find((d) => d.id === ids[index] && d.status === "draft") : undefined;
  const finished = index >= ids.length;
  const company = draft ? (data.prospects.find((p) => p.id === draft.prospect_id)?.company ?? draft.to) : "";
  const value = draft ? (edits[draft.id] ?? { subject: draft.subject, body: draft.body, to: draft.to }) : null;

  if (!draft && !finished) queueMicrotask(() => setIndex((i) => i + 1));

  function set(patch: Partial<{ subject: string; body: string; to: string }>) {
    if (!draft || !value) return;
    setEdits((e) => ({ ...e, [draft.id]: { ...value, ...patch } }));
  }

  function persist() {
    if (!draft || !value) return null;
    if (value.subject !== draft.subject || value.body !== draft.body || value.to !== draft.to) updateDraft(draft.id, value);
    return { ...draft, ...value };
  }

  async function send() {
    if (!canSend || sending) return;
    const d = persist();
    if (!d) return;
    setSending(true);
    try {
      await sendDraft(d, agent);
      setSent((n) => n + 1);
      setIndex((i) => i + 1);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Envoi impossible.");
    } finally {
      setSending(false);
    }
  }

  function skip() {
    persist();
    setSkipped((n) => n + 1);
    setIndex((i) => i + 1);
  }

  function remove() {
    if (!draft) return;
    deleteDraft(draft.id);
    setIndex((i) => i + 1);
  }

  async function copy() {
    if (!value) return;
    await navigator.clipboard.writeText(`${value.subject}\n\n${composeEmail(value.body, agent)}`).catch(() => null);
    toast.success("Email copié");
  }

  useKeys((e) => {
    if (e.key === "Escape") return onClose();
    if (finished) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key === "Enter") {
      e.preventDefault();
      void send();
    } else if (mod && e.key === "ArrowRight") {
      e.preventDefault();
      skip();
    } else if (!isTyping(e) && e.key === "ArrowRight") skip();
  });

  return (
    <Overlay title="Validation express" progress={{ index, total: ids.length }} onClose={onClose} tone="bg-gradient-to-br from-rose-400 to-orange-400">
      {finished ? (
        <Done
          title={sent ? "Emails partis !" : "Plus de brouillon à valider"}
          lines={[`${sent} envoyé${sent > 1 ? "s" : ""}`, ...(skipped ? [`${skipped} gardé${skipped > 1 ? "s" : ""} pour plus tard`] : []), ...(sent ? ["Chrono a programmé les relances à J+3."] : [])]}
          onClose={onClose}
          cta={{ href: "/prospects", label: "Passer aux appels" }}
        />
      ) : draft && value ? (
        <div key={draft.id} className="animate-fade-up mx-auto flex max-w-3xl flex-col gap-4">
          <div className="flex items-center gap-3">
            <InitialsAvatar name={company} className="size-12 rounded-2xl text-sm" />
            <div className="min-w-0">
              <p className="text-xl font-extrabold">{company}</p>
              <p className="truncate text-xs text-muted-foreground">Brouillon de Plume</p>
            </div>
          </div>
          <div className="overflow-hidden rounded-2xl border bg-card shadow-lift">
            <label className="flex items-center gap-3 border-b px-5 py-2.5">
              <span className="w-12 text-xs font-semibold text-muted-foreground">À</span>
              <input className="min-w-0 flex-1 bg-transparent text-[13px] font-medium outline-none" value={value.to} onChange={(e) => set({ to: e.target.value })} />
            </label>
            <label className="flex items-center gap-3 border-b px-5 py-2.5">
              <span className="w-12 text-xs font-semibold text-muted-foreground">Objet</span>
              <input className="min-w-0 flex-1 bg-transparent text-[15px] font-bold outline-none" value={value.subject} onChange={(e) => set({ subject: e.target.value })} />
            </label>
            <textarea
              aria-label="Message"
              rows={12}
              value={value.body}
              onChange={(e) => set({ body: e.target.value })}
              className="block w-full resize-y bg-transparent px-5 py-4 text-[15px] leading-relaxed outline-none"
            />
            <p className="border-t border-dashed bg-muted/30 px-5 py-3 text-[13px] whitespace-pre-line text-muted-foreground">
              {composeEmail("", agent).trim()}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-2">
              <Button variant="ghost" className="text-muted-foreground hover:text-red-600" onClick={remove}>
                <Trash2 />
                Supprimer
              </Button>
              <Button variant="outline" onClick={copy}>
                <Copy />
                Copier
              </Button>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={skip}>
                <SkipForward />
                Plus tard <kbd className="ml-1 rounded border px-1 text-[10px]">Ctrl →</kbd>
              </Button>
              <Button variant="brand" size="lg" disabled={!canSend || sending} onClick={() => void send()}>
                {sending ? <Loader2 className="animate-spin" /> : <Send />}
                Envoyer et suivant <kbd className="ml-1 rounded border border-white/40 px-1 text-[10px]">Ctrl Entrée</kbd>
              </Button>
            </div>
          </div>
          {!canSend && (
            <p className="rounded-xl bg-amber-50 px-4 py-2 text-[13px] text-amber-900 dark:bg-amber-500/10 dark:text-amber-100">
              Gmail n&apos;est pas configuré : copie l&apos;email puis passe au suivant.
            </p>
          )}
        </div>
      ) : null}
    </Overlay>
  );
}
