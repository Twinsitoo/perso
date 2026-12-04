"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Check, Loader2, Mail, PenLine, Send, Trash2 } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/layout/page-header";
import { composeEmail, draftFor, sendDraft } from "@/lib/agent/client";
import { emailQueue } from "@/lib/agent/queues";
import type { EmailDraft } from "@/lib/agent/types";
import { formatDateTime } from "@/lib/format";
import { agentSettings, deleteDraft, updateDraft, type AppData } from "@/lib/store";
import { cn } from "@/lib/utils";
import { useAgentStatus } from "./use-agent-status";

export function EmailsView({ data }: { data: AppData }) {
  const agent = agentSettings(data.settings);
  const status = useAgentStatus();
  const queue = emailQueue(data);
  const drafts = data.drafts.filter((d) => d.status === "draft");
  const sent = data.drafts.filter((d) => d.status === "sent").sort((a, b) => (b.sent_at ?? "").localeCompare(a.sent_at ?? ""));
  const names = new Map(data.prospects.map((p) => [p.id, p.company]));

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [drafting, setDrafting] = useState(false);
  const [sending, setSending] = useState<Set<string>>(new Set());
  const [confirmIds, setConfirmIds] = useState<string[] | null>(null);
  // Toujours la version la plus récente des brouillons (corrections incluses)
  const confirm = confirmIds ? drafts.filter((d) => confirmIds.includes(d.id)) : null;
  const setConfirm = (list: EmailDraft[] | null) => setConfirmIds(list ? list.map((d) => d.id) : null);

  const chosen = drafts.filter((d) => selected.has(d.id));

  async function prepare() {
    setDrafting(true);
    try {
      const n = await draftFor(queue.slice(0, 10), agent);
      toast.success(`${n} brouillon${n > 1 ? "s" : ""} préparé${n > 1 ? "s" : ""}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Rédaction impossible.");
    } finally {
      setDrafting(false);
    }
  }

  async function send(list: EmailDraft[]) {
    setConfirm(null);
    setSending(new Set(list.map((d) => d.id)));
    let ok = 0;
    for (const d of list) {
      try {
        await sendDraft(d, agent);
        ok++;
      } catch (e) {
        toast.error(`${names.get(d.prospect_id) ?? d.to} : ${e instanceof Error ? e.message : "échec"}`);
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
    if (ok) toast.success(`${ok} email${ok > 1 ? "s" : ""} envoyé${ok > 1 ? "s" : ""} · relances programmées dans l'agenda`);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Agent Emails"
        description="L'IA rédige le premier email pour les prospects sans téléphone. Tu relis, tu ajustes, tu envoies depuis ton Gmail."
        actions={
          <span className={cn("inline-flex items-center gap-1.5 text-xs", status?.mail ? "text-foreground" : "text-muted-foreground")}>
            <span className={cn("size-1.5 rounded-full", status?.mail ? "bg-emerald-500" : "bg-muted-foreground/40")} />
            {status === null ? "…" : status.mail ? "Gmail connecté" : "Gmail non configuré"}
          </span>
        }
      />

      {/* File d'attente */}
      <div className="flex flex-col gap-3 rounded-lg border bg-card p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-medium">
            {queue.length} prospect{queue.length > 1 ? "s" : ""} à contacter par email
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Nouveaux prospects avec une adresse email mais sans numéro de téléphone. Ceux qui ont un numéro sont dans la liste
            d&apos;appels (onglet Prospects).
          </p>
        </div>
        <Button disabled={!status?.ai || drafting || !queue.length} onClick={prepare}>
          {drafting ? <Loader2 className="animate-spin" /> : <PenLine />}
          Préparer {Math.min(10, queue.length) || ""} brouillon{Math.min(10, queue.length) > 1 ? "s" : ""}
        </Button>
      </div>

      {status && !status.mail && (
        <p className="rounded-lg border border-dashed px-4 py-3 text-[13px] text-muted-foreground">
          Pour envoyer depuis ton Gmail, ajoute <code className="text-foreground">GMAIL_USER</code> et{" "}
          <code className="text-foreground">GMAIL_APP_PASSWORD</code> (mot de passe d&apos;application Google, voir le README). En
          attendant, tu peux préparer et copier les brouillons.
        </p>
      )}

      {/* Brouillons */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">
            Brouillons <span className="font-normal text-muted-foreground">· {drafts.length}</span>
          </h2>
          {drafts.length > 0 && (
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSelected(chosen.length === drafts.length ? new Set() : new Set(drafts.map((d) => d.id)))}
              >
                {chosen.length === drafts.length ? "Tout désélectionner" : "Tout sélectionner"}
              </Button>
              <Button size="sm" disabled={!status?.mail || !chosen.length || sending.size > 0} onClick={() => setConfirm(chosen)}>
                {sending.size > 0 ? <Loader2 className="animate-spin" /> : <Send />}
                Envoyer la sélection{chosen.length ? ` (${chosen.length})` : ""}
              </Button>
            </div>
          )}
        </div>

        {drafts.length === 0 ? (
          <p className="rounded-lg border bg-card px-5 py-8 text-center text-[13px] text-muted-foreground">
            Aucun brouillon. Clique sur « Préparer les brouillons » ou lance ta journée depuis l&apos;onglet Équipe.
          </p>
        ) : (
          drafts.map((d) => (
            <DraftCard
              key={d.id}
              draft={d}
              company={names.get(d.prospect_id) ?? d.to}
              signature={composeEmail("", agent).trim()}
              checked={selected.has(d.id)}
              sending={sending.has(d.id)}
              canSend={Boolean(status?.mail) && sending.size === 0}
              onToggle={() =>
                setSelected((s) => {
                  const n = new Set(s);
                  if (n.has(d.id)) n.delete(d.id);
                  else n.add(d.id);
                  return n;
                })
              }
              onSend={() => setConfirm([d])}
            />
          ))
        )}
      </section>

      {/* Envoyés */}
      {sent.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold">
            Envoyés <span className="font-normal text-muted-foreground">· {sent.length}</span>
          </h2>
          <div className="overflow-hidden rounded-lg border bg-card">
            {sent.slice(0, 30).map((d, i) => (
              <Link
                key={d.id}
                href={`/prospects/${d.prospect_id}`}
                className={cn("flex items-center gap-3 px-5 py-2.5 text-[13px] hover:bg-accent/60", i > 0 && "border-t")}
              >
                <Check className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="w-40 shrink-0 truncate font-medium">{names.get(d.prospect_id) ?? d.to}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{d.subject}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{formatDateTime(d.sent_at)}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <Dialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              Envoyer {confirm?.length ?? 0} email{(confirm?.length ?? 0) > 1 ? "s" : ""} ?
            </DialogTitle>
            <DialogDescription>
              {confirm?.length === 1
                ? `L'email à ${names.get(confirm[0].prospect_id) ?? confirm[0].to} (${confirm[0].to}) partira depuis ton Gmail.`
                : "Les emails sélectionnés partiront un par un depuis ton Gmail."}{" "}
              Un email envoyé ne peut pas être annulé. Une relance sera programmée dans 3 jours ouvrés.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(null)}>
              Annuler
            </Button>
            <Button onClick={() => confirm && send(confirm)}>
              <Send />
              Envoyer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DraftCard({
  draft,
  company,
  signature,
  checked,
  sending,
  canSend,
  onToggle,
  onSend,
}: {
  draft: EmailDraft;
  company: string;
  signature: string;
  checked: boolean;
  sending: boolean;
  canSend: boolean;
  onToggle: () => void;
  onSend: () => void;
}) {
  const [to, setTo] = useState(draft.to);
  const [subject, setSubject] = useState(draft.subject);
  const [body, setBody] = useState(draft.body);
  const save = () => {
    if (to !== draft.to || subject !== draft.subject || body !== draft.body) updateDraft(draft.id, { to, subject, body });
  };

  return (
    <div className={cn("rounded-lg border bg-card p-5", checked && "border-foreground/30")}>
      <div className="flex items-start gap-3">
        <input type="checkbox" aria-label={`Sélectionner ${company}`} className="mt-1 size-4 accent-primary" checked={checked} onChange={onToggle} />
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link href={`/prospects/${draft.prospect_id}`} className="text-sm font-medium hover:underline">
              {company}
            </Link>
            <div className="flex items-center gap-1.5">
              <Button variant="ghost" size="sm" onClick={() => deleteDraft(draft.id)} aria-label="Supprimer le brouillon">
                <Trash2 />
              </Button>
              <Button size="sm" disabled={!canSend || sending} onClick={() => (save(), onSend())}>
                {sending ? <Loader2 className="animate-spin" /> : <Send />}
                Envoyer
              </Button>
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-[1fr_2fr]">
            <div className="relative">
              <Mail className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input aria-label="Destinataire" className="pl-8" value={to} onChange={(e) => setTo(e.target.value)} onBlur={save} />
            </div>
            <Input aria-label="Objet" value={subject} onChange={(e) => setSubject(e.target.value)} onBlur={save} />
          </div>
          <Textarea aria-label="Message" rows={7} value={body} onChange={(e) => setBody(e.target.value)} onBlur={save} />
          <p className="text-xs whitespace-pre-line text-muted-foreground">{signature}</p>
        </div>
      </div>
    </div>
  );
}
