"use client";

import { blockedIds, prospectToCompany } from "@/lib/agent/queues";
import type { ManagerCheckResult } from "@/lib/core/verify";
import type { AgentSettings, Company, EmailDraft, SearchResponse } from "@/lib/agent/types";
import { SECTORS, sectorByKey } from "@/lib/agent/sectors";
import { addCompaniesAsProspects, addDrafts, applyEnrichment, applyManagerChecks, getData, markDraftSent, updateDraft } from "@/lib/store";
import { twoSlots } from "@/lib/core/followup";
import type { Prospect } from "@/types/database";
import type { PlaceResult } from "@/lib/core/data";

/** Actions des agents côté navigateur : elles appellent les routes serveur puis mettent à jour les données locales. */

export async function postJSON<T>(url: string, body: unknown, code: string): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-agent-code": code },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "Erreur inattendue.");
  return json as T;
}

export type AgentStatus = { ai: boolean; mail: boolean; places?: boolean; access_code_required: boolean };

/** Import Google Maps : une page de 20 établissements (secteur + ville). */
export async function searchPlaces(input: { sector: string; city: string; keyword?: string; page?: string | null }, agent: AgentSettings) {
  return postJSON<{ places: PlaceResult[]; next: string | null }>("/api/places", input, agent.access_code);
}

export async function fetchStatus(): Promise<AgentStatus> {
  const res = await fetch("/api/agent/statut", { cache: "no-store" });
  return res.json();
}

/** Texte final envoyé : corps rédigé + signature + mention de désinscription (RGPD). */
export function composeEmail(body: string, agent: AgentSettings) {
  const signature = agent.signature.trim() || ["Cordialement,", agent.sender_name.trim()].filter(Boolean).join("\n");
  return `${body.trim()}\n\n${signature}\n\n—\n${UNSUBSCRIBE_LINE}`;
}

/** Ligne de désinscription présente dans chaque email (RGPD). */
export const UNSUBSCRIBE_LINE = "Vous ne souhaitez plus recevoir de message de ma part ? Répondez simplement « STOP ».";

/** Agent Emails : rédige les brouillons (par lots de 10). Renvoie le nombre de brouillons créés. */
export async function draftFor(prospects: Prospect[], agent: AgentSettings): Promise<number> {
  const withEmail = prospects.filter((p) => p.email);
  let count = 0;
  for (let i = 0; i < withEmail.length; i += 10) {
    const batch = withEmail.slice(i, i + 10);
    const { emails } = await postJSON<{ emails: { id: string; subject: string; body: string }[] }>(
      "/api/agent/emails",
      { items: batch.map((p) => ({ id: p.id, company: prospectToCompany(p) })), offer: agent.offer, sender_name: agent.sender_name },
      agent.access_code,
    );
    const byId = new Map(batch.map((p) => [p.id, p]));
    const drafts = emails
      .filter((e) => byId.has(e.id))
      .map((e) => ({ prospect_id: e.id, to: byId.get(e.id)!.email!, subject: e.subject, body: e.body }));
    addDrafts(drafts);
    count += drafts.length;
  }
  return count;
}

/** Envoie un brouillon validé depuis Gmail, puis met à jour le pipeline et l'agenda. */
export async function sendDraft(draft: EmailDraft, agent: AgentSettings) {
  // « Ne plus appeler » vaut aussi pour les emails : on refuse l'envoi
  const data = getData();
  if (data && blockedIds(data).has(draft.prospect_id)) throw new Error("Ce prospect est sur la liste « ne plus contacter » : email non envoyé.");
  await postJSON(
    "/api/agent/envoyer",
    { to: draft.to, subject: draft.subject, text: composeEmail(draft.body, agent), from_name: agent.sender_name },
    agent.access_code,
  );
  markDraftSent(draft.id);
}

/** Recherche web des coordonnées (2 en parallèle). Renvoie le nombre de fiches complétées. */
export async function enrichProspects(prospects: Prospect[], agent: AgentSettings, onError?: (p: Prospect, e: unknown) => void) {
  const queue = [...prospects];
  let found = 0;
  async function worker() {
    for (let p = queue.shift(); p; p = queue.shift()) {
      const prospect = p;
      try {
        const { enrichment } = await postJSON<{ enrichment: Parameters<typeof applyEnrichment>[1] }>(
          "/api/agent/enrichir",
          { company: prospectToCompany(prospect) },
          agent.access_code,
        );
        applyEnrichment(prospect.id, enrichment);
        if (enrichment.phone || enrichment.email) found++;
      } catch (e) {
        onError?.(prospect, e);
      }
    }
  }
  await Promise.all(Array.from({ length: 5 }, () => worker()));
  return found;
}

/**
 * Agent Prospection en autonomie : cherche dans la zone choisie (toute la France par défaut) et le secteur donné,
 * fait noter les entreprises par l'IA et ajoute les meilleures au pipeline.
 */
export async function prospectAuto(
  agent: AgentSettings,
  { sector, count, minScore = 55 }: { sector?: string; count: number; minScore?: number },
): Promise<{ added: Company[]; sector: string }> {
  const s = sectorByKey(sector ?? "") ?? sectorByKey(agent.sectors[0] ?? "") ?? SECTORS[0];
  const page = 1 + Math.floor(Math.random() * 3); // varie les pages d'un jour à l'autre
  const params = new URLSearchParams({
    secteur: s.key,
    established: "1",
    departement: agent.departement,
    tailles: agent.sizes.join(","),
    page: String(page),
  });
  const res = await fetch(`/api/entreprises?${params}`);
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? "Recherche impossible.");
  // on n'analyse (et ne paie) que les entreprises qui ne sont pas déjà dans le CRM
  const known = new Set((getData()?.prospects ?? []).map((p) => p.siren).filter(Boolean));
  const companies = (json as SearchResponse).companies.filter((c) => !known.has(c.siren));
  if (!companies.length) return { added: [], sector: s.label };

  const { analyses } = await postJSON<{ analyses: { siren: string; score: number; reason: string; idea: string; hook: string }[] }>(
    "/api/agent/analyser",
    { companies, offer: agent.offer, sizes: agent.sizes },
    agent.access_code,
  );
  const bySiren = new Map(analyses.map((a) => [a.siren, a]));
  const best = companies
    .map((c) => ({ ...c, ...(bySiren.get(c.siren) ?? {}) }))
    .filter((c) => (c.score ?? 0) >= minScore)
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    .slice(0, count);
  const result = addCompaniesAsProspects(best);
  return { added: result.ok ? best.slice(0, result.value.count) : [], sector: s.label };
}

/**
 * Plume réécrit l'email de suivi d'un « envoyez-moi un mail » (IA). Le brouillon n'est remplacé
 * que s'il n'a pas été modifié ni envoyé entre-temps. Rien n'est envoyé : Rony relit toujours.
 */
export async function personalizeFollowUp(draftId: string, problem: string | null, agent: AgentSettings) {
  const data = getData();
  const draft = data?.drafts.find((x) => x.id === draftId && x.status === "draft");
  const p = draft && data?.prospects.find((x) => x.id === draft.prospect_id);
  if (!draft || !p) return false;
  const email = await postJSON<{ subject: string; body: string }>(
    "/api/agent/relance",
    {
      company: p.company,
      contact_name: p.contact_name,
      sector: p.sector,
      city: p.city,
      problem,
      video_url: p.video_url ?? null,
      slots: twoSlots(),
      sender_name: agent.sender_name,
      draft: draft.body,
    },
    agent.access_code,
  );
  const now = getData()?.drafts.find((x) => x.id === draftId);
  if (!now || now.status !== "draft" || now.body !== draft.body || now.subject !== draft.subject) return false;
  updateDraft(draftId, { subject: email.subject, body: email.body });
  return true;
}

/**
 * Vérifie au registre officiel (gratuit, sans IA) que le gérant des fiches est toujours en poste,
 * et corrige les fiches dont le gérant a changé. Par paquets de 20.
 */
export async function verifyManagers(list: Prospect[], agent: AgentSettings, onProgress?: (done: number) => void) {
  const total = { ok: 0, changed: 0, closed: 0, unknown: 0 };
  for (let i = 0; i < list.length; i += 20) {
    const batch = list.slice(i, i + 20).map((p) => ({ id: p.id, siren: p.siren ?? null, company: p.company, city: p.city, contact_name: p.contact_name }));
    const { results } = await postJSON<{ results: ManagerCheckResult[] }>("/api/gerant/verifier", { prospects: batch }, agent.access_code);
    const r = applyManagerChecks(results);
    total.ok += r.ok;
    total.changed += r.changed;
    total.closed += r.closed;
    total.unknown += results.length - r.ok - r.changed - r.closed;
    onProgress?.(Math.min(list.length, i + 20));
  }
  return total;
}
