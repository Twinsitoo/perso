"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { ArrowUpRight, Check, CheckCheck, Zap, Copy, Inbox, Loader2, Mail, PenLine, Send, Sparkles, Trash2, TriangleAlert, UserRound } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { InitialsAvatar } from "@/components/ui/initials-avatar";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/layout/page-header";
import { composeEmail, draftFor, sendDraft } from "@/lib/agent/client";
import { emailQueue } from "@/lib/agent/queues";
import type { EmailDraft } from "@/lib/agent/types";
import { addDaysYMD, formatDateTime, todayYMD, toYMD } from "@/lib/format";
import { agentSettings, deleteDraft, updateDraft, type AppData } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { Prospect } from "@/types/database";
import { useAgentStatus } from "./use-agent-status";
import { EmailExpress } from "./focus-modes";

type Tab = "drafts" | "queue" | "sent";

const wordCount = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

export function EmailsView({ data }: { data: AppData }) {
  const agent = agentSettings(data.settings);
  const status = useAgentStatus();
  const queue = emailQueue(data);
  const drafts = data.drafts.filter((d) => d.status === "draft");
  const sent = data.drafts.filter((d) => d.status === "sent").sort((a, b) => (b.sent_at ?? "").localeCompare(a.sent_at ?? ""));
  const prospects = new Map(data.prospects.map((p) => [p.id, p]));
  const nameOf = (d: EmailDraft) => prospects.get(d.prospect_id)?.company ?? d.to;
  const weekAgo = addDaysYMD(todayYMD(), -7);
  const sentWeek = sent.filter((d) => d.sent_at && toYMD(d.sent_at) >= weekAgo).length;

  const [tab, setTab] = useState<Tab>(drafts.length || !queue.length ? "drafts" : "queue");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [drafting, setDrafting] = useState<Set<string> | "batch" | null>(null);
  const [sending, setSending] = useState<Set<string>>(new Set());
  const [confirmIds, setConfirmIds] = useState<string[] | null>(null);
  const [express, setExpress] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).has("express"));
  // Toujours la version la plus récente des brouillons (corrections incluses)
  const confirm = confirmIds ? drafts.filter((d) => confirmIds.includes(d.id)) : null;
  const setConfirm = (list: EmailDraft[] | null) => setConfirmIds(list ? list.map((d) => d.id) : null);

  const chosen = drafts.filter((d) => selected.has(d.id));
  const list = tab === "drafts" ? drafts : tab === "sent" ? sent : [];
  const active =
    tab === "queue"
      ? null
      : (list.find((d) => d.id === activeId) ?? list[0] ?? null);
  const activeProspect = tab === "queue" ? (queue.find((p) => p.id === activeId) ?? queue[0] ?? null) : null;

  async function prepare(targets: Prospect[], batch = false) {
    if (!targets.length) return;
    setDrafting(batch ? "batch" : new Set(targets.map((p) => p.id)));
    try {
      const n = await draftFor(targets, agent);
      toast.success(`Plume a rédigé ${n} brouillon${n > 1 ? "s" : ""}`);
      setTab("drafts");
      setActiveId(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Rédaction impossible.");
    } finally {
      setDrafting(null);
    }
  }

  async function send(targets: EmailDraft[]) {
    setConfirm(null);
    setSending(new Set(targets.map((d) => d.id)));
    let ok = 0;
    for (const d of targets) {
      try {
        await sendDraft(d, agent);
        ok++;
      } catch (e) {
        toast.error(`${nameOf(d)} : ${e instanceof Error ? e.message : "échec"}`);
        if (e instanceof Error && /Gmail|configur|code/i.test(e.message)) break;
      } finally {
        setSending((s) => {
          const n = new Set(s);
          n.delete(d.id);
          return n;
        });
      }
    }
    setSending(new Set());
    setSelected(new Set());
    if (ok) toast.success(`${ok} email${ok > 1 ? "s" : ""} envoyé${ok > 1 ? "s" : ""} · Chrono a programmé les relances`);
  }

  const tabs: { key: Tab; label: string; count: number; icon: React.ElementType }[] = [
    { key: "drafts", label: "Brouillons", count: drafts.length, icon: PenLine },
    { key: "queue", label: "À rédiger", count: queue.length, icon: Inbox },
    { key: "sent", label: "Envoyés", count: sent.length, icon: CheckCheck },
  ];

  return (
    <div className="space-y-6">
      {express && <EmailExpress data={data} canSend={Boolean(status?.mail)} onClose={() => setExpress(false)} />}
      <PageHeader
        icon={PenLine}
        eyebrow="Plume · Emails"
        title="Boîte d'envoi"
        description="Plume écrit le premier email des prospects sans téléphone. Tu relis, tu ajustes, et ça part de ton Gmail."
        actions={
          <>
            <span
              className={cn(
                "inline-flex h-9 items-center gap-2 rounded-lg px-3 text-xs font-semibold",
                status?.mail
                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                  : "bg-muted text-muted-foreground",
              )}
            >
              <span className={cn("size-2 rounded-full", status?.mail ? "bg-emerald-500" : "bg-muted-foreground/40")} />
              {status === null ? "…" : status.mail ? "Gmail connecté" : "Gmail non configuré"}
            </span>
            <Button variant={drafts.length ? "outline" : "brand"} disabled={!status?.ai || drafting !== null || !queue.length} onClick={() => prepare(queue.slice(0, 10), true)}>
              {drafting === "batch" ? <Loader2 className="animate-spin" /> : <Sparkles />}
              {drafting === "batch" ? "Plume écrit…" : `Plume : rédiger ${Math.min(10, queue.length) || ""}`.trim()}
            </Button>
            {drafts.length > 0 && (
              <Button variant="brand" size="lg" onClick={() => setExpress(true)}>
                <Zap />
                Validation express ({drafts.length})
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-3 gap-3">
        <Counter tone="bg-primary/10 text-primary" icon={Inbox} value={queue.length} label="à rédiger" />
        <Counter tone="bg-primary/10 text-primary" icon={PenLine} value={drafts.length} label="à valider" />
        <Counter tone="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" icon={Send} value={sentWeek} label="envoyés · 7 j" />
      </div>

      {status && !status.mail && (
        <div className="flex items-start gap-3 rounded-lg border border-amber-500/25 bg-amber-500/[0.06] px-4 py-3 text-[13px] text-foreground [&>svg]:text-amber-500">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <p>
            Pour envoyer depuis ton Gmail, ajoute <code className="font-semibold">GMAIL_USER</code> et{" "}
            <code className="font-semibold">GMAIL_APP_PASSWORD</code> (mot de passe d&apos;application Google, voir le README). En attendant, Plume
            prépare les brouillons et tu peux les copier.
          </p>
        </div>
      )}

      {/* Client mail */}
      <section className=" grid overflow-hidden rounded-lg border bg-card lg:min-h-[560px] lg:grid-cols-[360px_minmax(0,1fr)]">
        {/* Liste */}
        <div className="flex min-h-0 flex-col border-b lg:border-r lg:border-b-0">
          <div className="flex gap-1 border-b p-2">
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => {
                  setTab(t.key);
                  setActiveId(null);
                }}
                className={cn(
                  "flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-1.5 py-2 text-[11px] font-semibold transition-all",
                  tab === t.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
                )}
              >
                <t.icon className="size-3.5" />
                {t.label}
                <span className={cn("rounded-full px-1.5 text-[10px] tabular-nums", tab === t.key ? "bg-white/25" : "bg-muted")}>{t.count}</span>
              </button>
            ))}
          </div>

          {tab === "drafts" && drafts.length > 0 && (
            <div className="flex items-center justify-between gap-2 border-b px-4 py-2">
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={chosen.length === drafts.length}
                  onChange={() => setSelected(chosen.length === drafts.length ? new Set() : new Set(drafts.map((d) => d.id)))}
                />
                Tout
              </label>
              <Button
                size="sm"
                disabled={!status?.mail || !chosen.length || sending.size > 0}
                onClick={() => (chosen.length > MAX_BATCH ? toast.error(`${MAX_BATCH} emails maximum à la fois : pas d'envoi de masse.`) : setConfirm(chosen))}
              >
                {sending.size > 0 ? <Loader2 className="animate-spin" /> : <Send />}
                Envoyer{chosen.length ? ` (${chosen.length})` : ""}
              </Button>
            </div>
          )}

          <div className="max-h-[520px] flex-1 overflow-y-auto p-2 lg:max-h-none">
            {tab === "queue" ? (
              queue.length === 0 ? (
                <EmptyList text="Personne à contacter par email. Les prospects avec un numéro sont dans ta liste d'appels." />
              ) : (
                queue.map((p) => (
                  <ListItem
                    key={p.id}
                    active={activeProspect?.id === p.id}
                    onClick={() => setActiveId(p.id)}
                    name={p.company}
                    line={p.contact_name ?? p.email ?? ""}
                    meta={p.sector ?? ""}
                  />
                ))
              )
            ) : list.length === 0 ? (
              <EmptyList
                text={
                  tab === "drafts"
                    ? "Aucun brouillon. Demande à Plume de rédiger, ou lance ta journée depuis l'onglet Agents."
                    : "Aucun email envoyé pour l'instant."
                }
              />
            ) : (
              list.map((d) => (
                <ListItem
                  key={d.id}
                  active={active?.id === d.id}
                  onClick={() => setActiveId(d.id)}
                  name={nameOf(d)}
                  line={d.subject}
                  meta={tab === "sent" ? formatDateTime(d.sent_at) : `${wordCount(d.body)} mots`}
                  sent={tab === "sent"}
                  busy={sending.has(d.id)}
                  checkbox={
                    tab === "drafts" ? (
                      <input
                        type="checkbox"
                        aria-label={`Sélectionner ${nameOf(d)}`}
                        className="size-4 accent-primary"
                        checked={selected.has(d.id)}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() =>
                          setSelected((s) => {
                            const n = new Set(s);
                            if (n.has(d.id)) n.delete(d.id);
                            else n.add(d.id);
                            return n;
                          })
                        }
                      />
                    ) : undefined
                  }
                />
              ))
            )}
          </div>
        </div>

        {/* Lecture / édition */}
        <div className="min-w-0 p-4 sm:p-6">
          {tab === "queue" ? (
            activeProspect ? (
              <QueuePane
                prospect={activeProspect}
                busy={drafting !== null}
                drafting={drafting instanceof Set && drafting.has(activeProspect.id)}
                aiReady={Boolean(status?.ai)}
                onDraft={() => prepare([activeProspect])}
              />
            ) : (
              <EmptyPane />
            )
          ) : active ? (
            tab === "drafts" ? (
              <DraftEditor
                key={active.id}
                draft={active}
                company={nameOf(active)}
                prospect={prospects.get(active.prospect_id)}
                signature={composeEmail("", agent).trim()}
                sending={sending.has(active.id)}
                canSend={Boolean(status?.mail) && sending.size === 0}
                onSend={() => setConfirm([active])}
              />
            ) : (
              <SentView draft={active} company={nameOf(active)} />
            )
          ) : (
            <EmptyPane />
          )}
        </div>
      </section>

      <Dialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              Envoyer {confirm?.length ?? 0} email{(confirm?.length ?? 0) > 1 ? "s" : ""} ?
            </DialogTitle>
            <DialogDescription>
              {confirm?.length === 1
                ? `L'email à ${nameOf(confirm[0])} (${confirm[0].to}) partira depuis ton Gmail.`
                : "Les emails sélectionnés partiront un par un depuis ton Gmail."}{" "}
              Un email envoyé ne peut pas être annulé. Une relance sera programmée dans 3 jours ouvrés.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(null)}>
              Annuler
            </Button>
            <Button variant="brand" onClick={() => confirm && send(confirm)}>
              <Send />
              Envoyer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Counter({ tone, icon: Icon, value, label }: { tone: string; icon: React.ElementType; value: number; label: string }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border bg-card px-4 py-3">
      <span className={cn("grid size-10 shrink-0 place-items-center rounded-lg", tone)}>
        <Icon className="size-5" />
      </span>
      <div>
        <p className="text-xl leading-none font-semibold tabular-nums">{value}</p>
        <p className="mt-1 text-[11px] text-muted-foreground">{label}</p>
      </div>
    </div>
  );
}

function ListItem({
  active,
  onClick,
  name,
  line,
  meta,
  sent,
  busy,
  checkbox,
}: {
  active: boolean;
  onClick: () => void;
  name: string;
  line: string;
  meta: string;
  sent?: boolean;
  busy?: boolean;
  checkbox?: React.ReactNode;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onClick())}
      className={cn(
        "relative mb-1 flex cursor-pointer items-start gap-3 rounded-lg px-3 py-2.5 transition-all",
        active ? "bg-accent ring-1 ring-primary/25" : "hover:bg-muted/60",
      )}
    >
      {active && <span className="absolute top-3 bottom-3 left-0 w-1 rounded-full bg-primary" />}
      {checkbox && <span className="pt-2.5">{checkbox}</span>}
      <InitialsAvatar name={name} className="size-9" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-[13px] font-semibold">{name}</p>
          {busy ? (
            <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" />
          ) : sent ? (
            <CheckCheck className="size-3.5 shrink-0 text-emerald-500" />
          ) : null}
        </div>
        <p className="truncate text-xs text-foreground/80">{line}</p>
        <p className="truncate text-[11px] text-muted-foreground">{meta}</p>
      </div>
    </div>
  );
}

function EmptyList({ text }: { text: string }) {
  return (
    <div className="grid place-items-center gap-2 px-6 py-14 text-center">
      <span className="grid size-12 place-items-center rounded-lg bg-primary/5 text-orange-500 dark:bg-orange-500/15">
        <Mail className="size-6" />
      </span>
      <p className="max-w-60 text-[13px] text-muted-foreground">{text}</p>
    </div>
  );
}

function EmptyPane() {
  return (
    <div className="grid h-full min-h-72 place-items-center text-center">
      <div className="space-y-3">
        <span className="mx-auto grid size-12 place-items-center rounded-lg border bg-card text-primary">
          <PenLine className="size-7" />
        </span>
        <p className="text-sm font-semibold">Plume attend ton feu vert</p>
        <p className="mx-auto max-w-72 text-[13px] text-muted-foreground">Sélectionne un email dans la liste pour le relire, le modifier et l&apos;envoyer.</p>
      </div>
    </div>
  );
}

function CopyAll({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          toast.error("Copie impossible");
        }
      }}
    >
      {done ? <Check /> : <Copy />}
      {done ? "Copié" : "Copier"}
    </Button>
  );
}

function DraftEditor({
  draft,
  company,
  prospect,
  signature,
  sending,
  canSend,
  onSend,
}: {
  draft: EmailDraft;
  company: string;
  prospect: Prospect | undefined;
  signature: string;
  sending: boolean;
  canSend: boolean;
  onSend: () => void;
}) {
  const [to, setTo] = useState(draft.to);
  const [subject, setSubject] = useState(draft.subject);
  const [body, setBody] = useState(draft.body);
  const save = () => {
    if (to !== draft.to || subject !== draft.subject || body !== draft.body) updateDraft(draft.id, { to, subject, body });
  };
  const words = wordCount(body);
  const wordsOk = words >= 60 && words <= 140;

  return (
    <div className=" mx-auto flex max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <InitialsAvatar name={company} className="size-11 rounded-lg text-sm" />
          <div className="min-w-0">
            <Link href={`/prospects/${draft.prospect_id}`} className="inline-flex items-center gap-1 text-[15px] font-semibold hover:text-primary">
              {company}
              <ArrowUpRight className="size-3.5" />
            </Link>
            <p className="truncate text-xs text-muted-foreground">
              {[prospect?.contact_name, prospect?.job_title, prospect?.city].filter(Boolean).join(" · ") || "Brouillon de Plume"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground hover:text-red-600"
            onClick={() => {
              deleteDraft(draft.id);
              toast.success("Brouillon supprimé");
            }}
            aria-label="Supprimer le brouillon"
          >
            <Trash2 />
          </Button>
          <CopyAll text={`${subject}\n\n${composeBody(body, signature)}`} />
          {canSend ? (
            <Button variant="brand" disabled={sending || !to.trim()} onClick={() => (save(), onSend())}>
              {sending ? <Loader2 className="animate-spin" /> : <Send />}
              Envoyer
            </Button>
          ) : (
            <a
              href={`mailto:${to.trim().replace(/[?&#\s]/g, "")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(composeBody(body, signature))}`}
              onClick={save}
              className={buttonVariants({ variant: "brand" })}
              title="Ouvre l'email prêt dans ta messagerie (Gmail n'est pas branché sur l'app)"
            >
              <Send />
              Ouvrir dans ma messagerie
            </a>
          )}
        </div>
      </div>

      {/* Feuille d'email */}
      <div className="overflow-hidden rounded-lg border bg-card">
        <div className="space-y-0 border-b">
          <label className="flex items-center gap-3 border-b px-5 py-2.5">
            <span className="w-12 text-xs font-semibold text-muted-foreground">À</span>
            <input
              aria-label="Destinataire"
              className="min-w-0 flex-1 bg-transparent text-[13px] font-medium outline-none"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              onBlur={save}
            />
          </label>
          <label className="flex items-center gap-3 px-5 py-2.5">
            <span className="w-12 text-xs font-semibold text-muted-foreground">Objet</span>
            <input
              aria-label="Objet"
              className="min-w-0 flex-1 bg-transparent text-[14px] font-semibold outline-none"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              onBlur={save}
            />
          </label>
        </div>
        <Textarea
          aria-label="Message"
          rows={11}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onBlur={save}
          className="resize-y rounded-none border-0 bg-transparent px-5 py-4 text-[14px] leading-relaxed shadow-none focus-visible:ring-0"
        />
        <div className="border-t border-dashed bg-muted/30 px-5 py-3">
          <p className="text-[13px] whitespace-pre-line text-muted-foreground">{signature}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <span
          className={cn(
            "rounded-full px-2.5 py-1 font-semibold",
            wordsOk ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : "bg-amber-500/10 text-amber-600 dark:text-amber-400",
          )}
        >
          {words} mots {wordsOk ? "· longueur idéale" : words < 60 ? "· un peu court" : "· un peu long"}
        </span>
        <span className="rounded-full bg-muted px-2.5 py-1 font-semibold text-muted-foreground">Mention « STOP » ajoutée automatiquement</span>
        <span className="rounded-full bg-muted px-2.5 py-1 font-semibold text-muted-foreground">Relance auto à J+3 ouvrés</span>
      </div>
    </div>
  );
}

/** Même texte que celui envoyé par Gmail (la « signature » reçue contient déjà la ligne de désinscription). */
function composeBody(body: string, signature: string) {
  return `${body.trim()}\n\n${signature}`;
}

/** Envois groupés plafonnés : jamais d'envoi de masse. */
const MAX_BATCH = 10;

function SentView({ draft, company }: { draft: EmailDraft; company: string }) {
  return (
    <div className=" mx-auto flex max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <InitialsAvatar name={company} className="size-11 rounded-lg text-sm" />
          <div>
            <Link href={`/prospects/${draft.prospect_id}`} className="inline-flex items-center gap-1 text-[15px] font-semibold hover:text-primary">
              {company}
              <ArrowUpRight className="size-3.5" />
            </Link>
            <p className="text-xs text-muted-foreground">{draft.to}</p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
          <CheckCheck className="size-3.5" />
          Envoyé {formatDateTime(draft.sent_at)}
        </span>
      </div>
      <div className="overflow-hidden rounded-lg border bg-card">
        <p className="border-b px-5 py-3 text-[14px] font-semibold">{draft.subject}</p>
        <p className="px-5 py-4 text-[14px] leading-relaxed whitespace-pre-line">{draft.body}</p>
      </div>
    </div>
  );
}

function QueuePane({
  prospect: p,
  busy,
  drafting,
  aiReady,
  onDraft,
}: {
  prospect: Prospect;
  busy: boolean;
  drafting: boolean;
  aiReady: boolean;
  onDraft: () => void;
}) {
  const lines = (p.needs ?? "").split("\n").filter(Boolean);
  const pick = (prefix: string) => lines.find((l) => l.startsWith(prefix))?.slice(prefix.length);
  const hook = pick("Accroche : ");
  const idea = pick("Idée d'automatisation : ");
  return (
    <div className=" mx-auto flex max-w-2xl flex-col gap-4">
      <div className="flex items-center gap-3">
        <InitialsAvatar name={p.company} className="size-12 rounded-lg text-sm" />
        <div className="min-w-0">
          <Link href={`/prospects/${p.id}`} className="inline-flex items-center gap-1 text-[15px] font-semibold hover:text-primary">
            {p.company}
            <ArrowUpRight className="size-3.5" />
          </Link>
          <p className="truncate text-xs text-muted-foreground">{[p.sector, p.city].filter(Boolean).join(" · ")}</p>
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-[13px]">
          <UserRound className="size-4 text-muted-foreground" />
          {p.contact_name ?? "Dirigeant inconnu"}
        </div>
        <div className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-[13px]">
          <Mail className="size-4 text-orange-500" />
          <span className="truncate">{p.email}</span>
        </div>
      </div>
      {idea && (
        <div className="rounded-lg bg-amber-50 px-4 py-3 text-[13px] dark:bg-amber-500/10">
          <p className="mb-0.5 text-[11px] font-semibold tracking-wide text-amber-700 uppercase dark:text-amber-300">Idée d&apos;automatisation</p>
          {idea}
        </div>
      )}
      {hook && (
        <div className="rounded-lg bg-primary/5 px-4 py-3 text-[13px]">
          <p className="mb-0.5 text-[11px] font-semibold tracking-wide text-orange-700 uppercase dark:text-orange-300">Accroche de Scout</p>
          {hook}
        </div>
      )}
      <Button variant="brand" size="lg" className="w-fit" disabled={!aiReady || busy} onClick={onDraft}>
        {drafting ? <Loader2 className="animate-spin" /> : <Sparkles />}
        {drafting ? "Plume écrit…" : "Plume, rédige cet email"}
      </Button>
    </div>
  );
}
