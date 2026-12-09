"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { ArrowRight, Copy, Loader2, Phone, PartyPopper, Send, SkipForward, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InitialsAvatar } from "@/components/ui/initials-avatar";
import { composeEmail, sendDraft } from "@/lib/agent/client";
import { agentSettings, deleteDraft, updateDraft, type AppData } from "@/lib/store";
import { cn } from "@/lib/utils";

/* ---------- Coque plein écran ---------- */

export function Overlay({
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
          <span className={cn("grid size-9 place-items-center rounded-lg text-white", tone)}>
            {title.startsWith("Mode appel") ? <Phone className="size-4" /> : <Send className="size-4" />}
          </span>
          <div>
            <p className="text-[15px] font-semibold">{title}</p>
            <p className="text-xs text-muted-foreground tabular-nums">
              {Math.min(progress.index + 1, progress.total)} / {progress.total}
            </p>
          </div>
        </div>
        <div className="hidden h-2 flex-1 overflow-hidden rounded-full bg-muted sm:block sm:max-w-md">
          <div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${pct}%` }} />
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

export function Done({ title, lines, onClose, cta }: { title: string; lines: string[]; onClose: () => void; cta?: { href: string; label: string } }) {
  return (
    <div className=" mx-auto grid max-w-md place-items-center gap-4 py-16 text-center">
      <span className="grid size-16 place-items-center rounded-lg bg-primary text-primary-foreground">
        <PartyPopper className="size-8" />
      </span>
      <p className="text-2xl font-semibold">{title}</p>
      <ul className="space-y-1 text-[14px] text-muted-foreground">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <div className="flex gap-2">
        {cta && (
          <Link href={cta.href} onClick={onClose} className="inline-flex h-10 items-center gap-2 rounded-lg border bg-card px-4 text-sm font-semibold hover:bg-accent">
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

export function useKeys(handler: (e: KeyboardEvent) => void) {
  useEffect(() => {
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [handler]);
}

export const isTyping = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
};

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
    <Overlay title="Validation express" progress={{ index, total: ids.length }} onClose={onClose} tone="bg-primary">
      {finished ? (
        <Done
          title={sent ? "Emails partis !" : "Plus de brouillon à valider"}
          lines={[`${sent} envoyé${sent > 1 ? "s" : ""}`, ...(skipped ? [`${skipped} gardé${skipped > 1 ? "s" : ""} pour plus tard`] : []), ...(sent ? ["Chrono a programmé les relances à J+3."] : [])]}
          onClose={onClose}
          cta={{ href: "/prospects", label: "Passer aux appels" }}
        />
      ) : draft && value ? (
        <div key={draft.id} className=" mx-auto flex max-w-3xl flex-col gap-4">
          <div className="flex items-center gap-3">
            <InitialsAvatar name={company} className="size-12 rounded-lg text-sm" />
            <div className="min-w-0">
              <p className="text-xl font-semibold">{company}</p>
              <p className="truncate text-xs text-muted-foreground">Brouillon de Plume</p>
            </div>
          </div>
          <div className="overflow-hidden rounded-lg border bg-card">
            <label className="flex items-center gap-3 border-b px-5 py-2.5">
              <span className="w-12 text-xs font-semibold text-muted-foreground">À</span>
              <input className="min-w-0 flex-1 bg-transparent text-[13px] font-medium outline-none" value={value.to} onChange={(e) => set({ to: e.target.value })} />
            </label>
            <label className="flex items-center gap-3 border-b px-5 py-2.5">
              <span className="w-12 text-xs font-semibold text-muted-foreground">Objet</span>
              <input className="min-w-0 flex-1 bg-transparent text-[15px] font-semibold outline-none" value={value.subject} onChange={(e) => set({ subject: e.target.value })} />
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
            <p className="rounded-lg bg-amber-50 px-4 py-2 text-[13px] text-amber-900 dark:bg-amber-500/10 dark:text-amber-100">
              Gmail n&apos;est pas configuré : copie l&apos;email puis passe au suivant.
            </p>
          )}
        </div>
      ) : null}
    </Overlay>
  );
}
