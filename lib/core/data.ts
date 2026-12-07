import { SECTORS } from "@/lib/agent/sectors";
import {
  ACTION_AGENT,
  AUTO_ACTIONS,
  DEFAULT_AGENT_SETTINGS,
  type AgentSettings,
  type Company,
  type EmailDraft,
  type TaskAction,
  type TeamPlan,
  type TeamSnapshot,
  type TeamTask,
} from "@/lib/agent/types";
import { addBusinessDaysYMD, addDaysYMD, monthKey, todayYMD, toYMD } from "@/lib/format";
import type { Interaction, Prospect, Settings, Stage } from "@/types/database";

/**
 * Cœur métier partagé entre le navigateur et le serveur (moteur n8n) :
 * forme des données et opérations pures `(données) => nouvelles données`.
 */
export type AppData = {
  version: number;
  prospects: Prospect[];
  interactions: Interaction[];
  settings: Settings;
  /** Brouillons d'emails préparés par Plume. */
  drafts: EmailDraft[];
  /** Plan du jour d'Atlas. */
  plan: TeamPlan | null;
};

export const AGENT_SOURCE = "Agent IA";

export const nowISO = () => new Date().toISOString();

export function agentSettings(settings: Settings): AgentSettings {
  return { ...DEFAULT_AGENT_SETTINGS, ...settings.agent };
}

function stageType(stages: Stage[], key: string) {
  return stages.find((s) => s.key === key)?.type ?? (key === "signe" ? "won" : key === "perdu" ? "lost" : "open");
}

/** Date de signature et raison de perte gérées automatiquement selon l'étape. */
export function applyStageRules(p: Prospect, stages: Stage[]): Prospect {
  const t = stageType(stages, p.stage);
  return {
    ...p,
    signed_at: t === "won" ? (p.signed_at ?? nowISO()) : null,
    lost_reason: t === "lost" ? p.lost_reason : null,
  };
}

export function patchProspect(d: AppData, id: string, fn: (p: Prospect) => Prospect): Prospect[] {
  return d.prospects.map((p) => (p.id === id ? applyStageRules({ ...fn(p), updated_at: nowISO() }, d.settings.stages) : p));
}

export function openStages(stages: Stage[]) {
  return stages.filter((s) => s.type === "open");
}

/* ---------------------------------------------------------------------------
 * Opérations des agents
 * ------------------------------------------------------------------------- */

/** Scout : ajoute au pipeline les entreprises choisies, sans doublon (SIREN ou nom + ville). */
export function addCompaniesOp(d: AppData, companies: Company[]): { data: AppData; count: number; duplicates: number } {
  let count = 0;
  let duplicates = 0;
  const key = (name: string, city: string | null) => `${name.trim().toLowerCase()}|${(city ?? "").trim().toLowerCase()}`;
  const sirens = new Set(d.prospects.map((p) => p.siren).filter(Boolean));
  const names = new Set(d.prospects.map((p) => key(p.company, p.city)));
  const now = nowISO();
  const firstStage = d.settings.stages.find((s) => s.type === "open")?.key ?? d.settings.stages[0].key;
  const created: Prospect[] = [];
  for (const c of companies) {
    if (sirens.has(c.siren) || names.has(key(c.name, c.city))) {
      duplicates++;
      continue;
    }
    const notes = [
      c.score != null ? `Score IA : ${c.score}/100 — ${c.reason ?? ""}` : null,
      c.idea ? `Idée d'automatisation : ${c.idea}` : null,
      c.hook ? `Accroche : ${c.hook}` : null,
      c.summary ? `Activité : ${c.summary}` : null,
      [c.headcount, c.revenue ? `CA ${c.revenue_year} : ${Math.round(c.revenue / 1000)} k€` : null, `SIREN ${c.siren}`]
        .filter(Boolean)
        .join(" · "),
      c.address,
    ].filter(Boolean);
    created.push({
      id: crypto.randomUUID(),
      user_id: "local",
      company: c.name,
      contact_name: c.leader?.name ?? null,
      job_title: c.leader?.role ?? null,
      email: c.email ?? null,
      phone: c.phone ?? null,
      linkedin_url: c.linkedin_url ?? null,
      website: c.website ?? null,
      city: c.city,
      sector: c.activity,
      source: AGENT_SOURCE,
      stage: firstStage,
      estimated_amount: 0,
      priority: c.score == null ? "moyenne" : c.score >= 75 ? "haute" : c.score >= 45 ? "moyenne" : "basse",
      next_follow_up: null,
      next_call_at: null,
      needs: notes.join("\n"),
      lost_reason: null,
      signed_at: null,
      is_demo: false,
      siren: c.siren,
      created_at: now,
      updated_at: now,
    });
    sirens.add(c.siren);
    names.add(key(c.name, c.city));
    count++;
  }
  if (!created.length) return { data: d, count, duplicates };
  const sources = d.settings.sources.includes(AGENT_SOURCE) ? d.settings.sources : [...d.settings.sources, AGENT_SOURCE];
  return {
    data: { ...d, prospects: [...created, ...d.prospects], settings: sources === d.settings.sources ? d.settings : { ...d.settings, sources } },
    count,
    duplicates,
  };
}

/** Plume : enregistre les brouillons (remplace un brouillon non envoyé du même prospect). */
export function addDraftsOp(d: AppData, list: { prospect_id: string; to: string; subject: string; body: string }[]): AppData {
  if (!list.length) return d;
  const ids = new Set(list.map((x) => x.prospect_id));
  const now = nowISO();
  const created: EmailDraft[] = list.map((x) => ({ id: crypto.randomUUID(), ...x, status: "draft", created_at: now, sent_at: null }));
  return { ...d, drafts: [...created, ...d.drafts.filter((x) => !(x.status === "draft" && ids.has(x.prospect_id)))] };
}

export const SATURDAY_PREFIX = "Samedi : ";

/** Ajoute (ou remplace) la ligne « Samedi : … » dans les notes du prospect. */
export function withSaturday(needs: string | null, saturday: string | null | undefined): string | null {
  if (!saturday) return needs;
  const lines = (needs ?? "").split("\n").filter((l) => l && !l.startsWith(SATURDAY_PREFIX));
  return [...lines, SATURDAY_PREFIX + saturday].join("\n");
}

/** Le prospect est-il ouvert le samedi ? true / false, ou null si on ne sait pas encore. */
export function openOnSaturday(p: { needs: string | null }): boolean | null {
  const line = p.needs?.split("\n").find((l) => l.startsWith(SATURDAY_PREFIX));
  if (!line) return null;
  return line.slice(SATURDAY_PREFIX.length).startsWith("ouvert");
}

/* ---------- Contact direct du dirigeant ---------- */

export const DIRECT_PREFIX = "Contact direct : ";
export const STANDARD_PREFIX = "Standard : ";
export const NO_DIRECT = "aucun trouvé, passer par le standard";
export const GENERIC_EMAIL_PREFIX = "Email accueil : ";

/** Email de l'accueil quand l'email principal est celui du gérant. */
export function genericEmailOf(p: { needs: string | null }): string | null {
  return p.needs?.split("\n").find((l) => l.startsWith(GENERIC_EMAIL_PREFIX))?.slice(GENERIC_EMAIL_PREFIX.length) ?? null;
}

/** Contact direct du dirigeant trouvé par Lynx. null = cherché, rien trouvé. */
export type DirectContact = { phone: string | null; email: string | null; source: string | null } | null;

function setLine(needs: string | null, prefix: string, value: string): string {
  const lines = (needs ?? "").split("\n").filter((l) => l && !l.startsWith(prefix));
  return [...lines, prefix + value].join("\n");
}

/** Texte de la ligne « Contact direct : … », null si Lynx ne l'a pas encore cherché. */
export function directContactOf(p: { needs: string | null }): string | null {
  return p.needs?.split("\n").find((l) => l.startsWith(DIRECT_PREFIX))?.slice(DIRECT_PREFIX.length) ?? null;
}

/** true : on a une ligne directe ou un email du gérant ; false : rien trouvé ; null : pas encore cherché. */
export function hasDirectContact(p: { needs: string | null }): boolean | null {
  const v = directContactOf(p);
  return v === null ? null : v !== NO_DIRECT;
}

/** Numéro du standard quand le numéro principal est la ligne directe du gérant. */
export function standardOf(p: { needs: string | null }): string | null {
  return p.needs?.split("\n").find((l) => l.startsWith(STANDARD_PREFIX))?.slice(STANDARD_PREFIX.length) ?? null;
}

/** Lynx : coordonnées trouvées (ne remplace jamais une valeur déjà saisie, sauf par la ligne directe du gérant). */
export function applyEnrichmentOp(
  d: AppData,
  prospectId: string,
  e: {
    website?: string | null;
    phone?: string | null;
    email?: string | null;
    linkedin_url?: string | null;
    summary?: string | null;
    saturday?: string | null;
    /** absent : pas cherché ; null : cherché sans résultat */
    direct?: DirectContact;
  },
): AppData {
  return {
    ...d,
    prospects: patchProspect(d, prospectId, (p) => {
      let needs = withSaturday(
        e.summary && !p.needs?.includes("Activité : ") ? [p.needs, `Activité : ${e.summary}`].filter(Boolean).join("\n") : p.needs,
        e.saturday,
      );
      let phone = p.phone ?? e.phone ?? null;
      let email = p.email ?? e.email ?? null;
      let priority = p.priority;
      if (e.direct !== undefined) {
        const dc = e.direct;
        const found = Boolean(dc && (dc.phone || dc.email));
        if (dc?.phone && dc.phone !== phone) {
          // la ligne du gérant devient le numéro à appeler, le standard reste noté en secours
          if (phone) needs = setLine(needs, STANDARD_PREFIX, phone);
          phone = dc.phone;
        }
        if (dc?.email && dc.email !== email) {
          // l'email du gérant devient l'email principal, celui de l'accueil reste noté
          const generic = email ?? e.email ?? null;
          if (generic && generic !== dc.email) needs = setLine(needs, GENERIC_EMAIL_PREFIX, generic);
          email = dc.email;
        }
        const label = found
          ? [dc!.phone ? `ligne ${dc!.phone}` : null, dc!.email ? `email ${dc!.email}` : null, dc!.source ? `(${dc!.source})` : null].filter(Boolean).join(" · ")
          : NO_DIRECT;
        needs = setLine(needs, DIRECT_PREFIX, label);
        if (found) priority = "haute";
      }
      return {
        ...p,
        website: p.website ?? e.website ?? null,
        phone,
        email,
        priority,
        linkedin_url: p.linkedin_url ?? e.linkedin_url ?? null,
        needs,
      };
    }),
  };
}

/** Motifs posés sur les prospects écartés (ils passent en « Perdu », rien n'est supprimé). */
export const NO_PHONE_REASON = "Pas de numéro trouvé";
export const NO_EMAIL_REASON = "Pas d'email trouvé";

/**
 * L'email n'est obligatoire que pour les leads ajoutés après la mise en place de la règle :
 * les prospects plus anciens qui ont un numéro restent appelables.
 */
export const EMAIL_REQUIRED_SINCE = "2026-12-07T12:35:00Z";

export function emailRequired(p: { created_at: string }) {
  return p.created_at >= EMAIL_REQUIRED_SINCE;
}

/** Remet en cours les anciens prospects écartés à tort faute d'email (ils avaient un numéro). */
export function reviveOlderWithoutEmailOp(d: AppData): { data: AppData; count: number } {
  const first = d.settings.stages.find((s) => s.type === "open")?.key;
  const targets = d.prospects.filter((p) => p.lost_reason === NO_EMAIL_REASON && p.phone && !emailRequired(p));
  if (!first || !targets.length) return { data: d, count: 0 };
  let prospects = d.prospects;
  for (const t of targets) {
    prospects = patchProspect({ ...d, prospects }, t.id, (p) => ({ ...p, stage: first, lost_reason: null }));
  }
  return { data: { ...d, prospects }, count: targets.length };
}

/**
 * Lynx n'a pas trouvé de numéro ou d'email : le prospect passe en « Perdu » avec un motif clair.
 * Rien n'est supprimé, on peut le remettre en cours à la main.
 */
export function setAsideIncompleteOp(d: AppData, ids: string[]): { data: AppData; count: number } {
  const lost = d.settings.stages.find((s) => s.type === "lost")?.key;
  if (!lost || !ids.length) return { data: d, count: 0 };
  const targets = new Set(d.prospects.filter((p) => ids.includes(p.id) && (!p.phone || (!p.email && emailRequired(p)))).map((p) => p.id));
  if (!targets.size) return { data: d, count: 0 };
  let prospects = d.prospects;
  for (const id of targets) {
    prospects = patchProspect({ ...d, prospects }, id, (p) => ({
      ...p,
      stage: lost,
      lost_reason: p.phone ? NO_EMAIL_REASON : NO_PHONE_REASON,
      next_follow_up: null,
      next_call_at: null,
    }));
  }
  return { data: { ...d, prospects }, count: targets.size };
}

/**
 * Chrono : programme une relance pour chaque prospect en cours qui n'en a pas,
 * et nettoie l'agenda des prospects signés ou perdus.
 */
export function agendaOp(d: AppData): { data: AppData; scheduled: number; cleaned: number } {
  let scheduled = 0;
  let cleaned = 0;
  const today = todayYMD();
  const nowIso = nowISO();
  const first = openStages(d.settings.stages)[0]?.key;
  const type = new Map(d.settings.stages.map((s) => [s.key, s.type]));
  const prospects = d.prospects.map((p) => {
    const t = type.get(p.stage) ?? "open";
    if (t !== "open") {
      if (p.next_follow_up || p.next_call_at) {
        cleaned++;
        return { ...p, next_follow_up: null, next_call_at: null, updated_at: nowIso };
      }
      return p;
    }
    const hasCall = p.next_call_at && Date.parse(p.next_call_at) > Date.now();
    if (p.stage !== first && !p.next_follow_up && !hasCall) {
      scheduled++;
      return { ...p, next_follow_up: addBusinessDaysYMD(today, 3), updated_at: nowIso };
    }
    return p;
  });
  return { data: scheduled || cleaned ? { ...d, prospects } : d, scheduled, cleaned };
}

/* ---------------------------------------------------------------------------
 * Atlas : photographie du pipeline et plan du jour
 * ------------------------------------------------------------------------- */

const WEEKDAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

export function buildSnapshot(data: AppData, queues: { to_call: number; to_email: number; missing_contacts: number }): TeamSnapshot {
  const agent = agentSettings(data.settings);
  const today = todayYMD();
  const weekAgo = addDaysYMD(today, -7);
  const [y, m, d] = today.split("-").map(Number);
  const open = new Set(data.settings.stages.filter((s) => s.type === "open").map((s) => s.key));
  const won = data.settings.stages.find((s) => s.type === "won")?.key;
  const wonMonth = data.prospects.filter((p) => p.stage === won && p.signed_at && monthKey(p.signed_at) === today.slice(0, 7));
  const sectorKeys = agent.sectors.length ? agent.sectors : SECTORS.map((s) => s.key);

  return {
    date: today,
    weekday: WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()],
    zone: "toute la France",
    offer: agent.offer,
    daily_leads: agent.daily_leads,
    sectors: SECTORS.filter((s) => sectorKeys.includes(s.key)).map((s) => ({
      key: s.key,
      label: s.label,
      in_pipeline: data.prospects.filter((p) => p.sector === s.label).length,
    })),
    pipeline: data.settings.stages.map((s) => ({ stage: s.label, count: data.prospects.filter((p) => p.stage === s.key).length })),
    ...queues,
    drafts_waiting: data.drafts.filter((x) => x.status === "draft").length,
    overdue_follow_ups: data.prospects.filter((p) => open.has(p.stage) && p.next_follow_up && p.next_follow_up < today).length,
    added_last_7_days: data.prospects.filter((p) => toYMD(p.created_at) >= weekAgo).length,
    emails_sent_last_7_days: data.drafts.filter((x) => x.sent_at && toYMD(x.sent_at) >= weekAgo).length,
    calls_last_7_days: data.interactions.filter((i) => i.type === "call" && toYMD(i.occurred_at) >= weekAgo).length,
    month: {
      deals: wonMonth.length,
      deals_goal: data.settings.monthly_goal_deals,
      revenue: wonMonth.reduce((s, p) => s + p.estimated_amount, 0),
      revenue_goal: data.settings.monthly_goal_revenue,
    },
  };
}

export type PlannerTask = { action: TaskAction; title: string; detail: string; sector: string; count: number };

/** Transforme la réponse d'Atlas en plan du jour (sans les tâches des agents si humanOnly). */
export function toPlan(res: { briefing: string; tasks: PlannerTask[] }, humanOnly: boolean): TeamPlan {
  return {
    date: todayYMD(),
    briefing: res.briefing,
    created_at: nowISO(),
    tasks: res.tasks
      .filter((t) => !humanOnly || !AUTO_ACTIONS.includes(t.action))
      .map<TeamTask>((t) => ({
        id: crypto.randomUUID(),
        action: t.action,
        sector: t.sector || null,
        count: t.count,
        agent: ACTION_AGENT[t.action],
        title: t.title,
        detail: t.detail,
        auto: AUTO_ACTIONS.includes(t.action),
        status: "todo",
        result: null,
      })),
  };
}

export const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? "s" : ""}`;
