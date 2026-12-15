import { SECTORS, normalizeSizes } from "@/lib/agent/sectors";
import { zoneLabel } from "@/lib/core/zones";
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
import type { CallStatus, Interaction, Prospect, Settings, Stage } from "@/types/database";
import { blocklistOf, dncEntry, duplicateIndex, isBlocked } from "@/lib/core/dnc";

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
  const a = { ...DEFAULT_AGENT_SETTINGS, ...settings.agent };
  return { ...a, sizes: normalizeSizes(a.sizes) };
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

/** Scout : ajoute au pipeline les entreprises choisies, sans doublon (SIREN, téléphone, nom + ville) ni entreprise « ne plus appeler ». */
export function addCompaniesOp(d: AppData, companies: Company[]): { data: AppData; count: number; duplicates: number } {
  let count = 0;
  let duplicates = 0;
  const sirens = new Set(d.prospects.map((p) => p.siren).filter(Boolean));
  const dupes = duplicateIndex(d.prospects);
  const blocked = blocklistOf(d.settings);
  const now = nowISO();
  const firstStage = d.settings.stages.find((s) => s.type === "open")?.key ?? d.settings.stages[0].key;
  const created: Prospect[] = [];
  for (const c of companies) {
    if (sirens.has(c.siren) || dupes.has({ phone: c.phone, company: c.name, city: c.city }) || isBlocked(blocked, { phone: c.phone, company: c.name })) {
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
      address: [c.address, c.postal_code, c.city].filter(Boolean).join(" ") || null,
      legal_form: c.legal_form ?? null,
      establishments: c.establishments ?? null,
      headcount: c.headcount,
      revenue: c.revenue,
      call_status: "a_appeler",
      call_attempts: 0,
      created_at: now,
      updated_at: now,
    });
    sirens.add(c.siren);
    dupes.add({ phone: c.phone, company: c.name, city: c.city });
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

/* ---------------------------------------------------------------------------
 * Ciblage : statut d'appel, liste « ne plus appeler », import Google Maps
 * ------------------------------------------------------------------------- */

export const CALL_STATUSES: { key: CallStatus; label: string }[] = [
  { key: "a_appeler", label: "À appeler" },
  { key: "pas_decroche", label: "Pas décroché" },
  { key: "barrage", label: "Barrage" },
  { key: "rappeler", label: "Rappeler" },
  { key: "pas_interesse", label: "Pas intéressé" },
  { key: "envoyez_mail", label: "« Envoyez un mail »" },
  { key: "rdv", label: "RDV pris" },
  { key: "ne_plus_appeler", label: "Ne plus appeler" },
  { key: "froid", label: "Froid" },
];

export function callStatusLabel(s: CallStatus | null | undefined) {
  return CALL_STATUSES.find((x) => x.key === (s ?? "a_appeler"))?.label ?? "À appeler";
}

/** « Ne plus appeler » : statut posé, relances annulées, numéro et nom ajoutés à la liste de blocage. Définitif. */
export function doNotCallOp(d: AppData, id: string, reason?: string | null): AppData {
  const p = d.prospects.find((x) => x.id === id);
  if (!p) return d;
  const list = d.settings.do_not_call ?? [];
  return {
    ...d,
    settings: { ...d.settings, do_not_call: [...list, dncEntry(p, reason)] },
    prospects: patchProspect(d, id, (x) => ({ ...x, call_status: "ne_plus_appeler", next_call_at: null, next_follow_up: null })),
  };
}

/** Établissement trouvé sur Google Maps (Places API). */
export type PlaceResult = {
  place_id: string;
  name: string;
  address: string | null;
  city: string | null;
  phone: string | null;
  website: string | null;
  rating: number | null;
  reviews: number | null;
};

/** Ajoute des établissements Google Maps au pipeline, sans doublon ni entreprise « ne plus appeler ». */
export function addPlacesOp(d: AppData, places: PlaceResult[], sector: string, source = "Google Maps"): { data: AppData; count: number; skipped: number } {
  const dupes = duplicateIndex(d.prospects);
  const blocked = blocklistOf(d.settings);
  const firstStage = d.settings.stages.find((s) => s.type === "open")?.key ?? d.settings.stages[0].key;
  const now = nowISO();
  const created: Prospect[] = [];
  let skipped = 0;
  for (const pl of places) {
    const x = { phone: pl.phone, company: pl.name, address: pl.address, city: pl.city, google_place_id: pl.place_id };
    if (dupes.has(x) || isBlocked(blocked, x)) {
      skipped++;
      continue;
    }
    dupes.add(x);
    created.push({
      id: crypto.randomUUID(),
      user_id: "local",
      company: pl.name,
      contact_name: null,
      job_title: null,
      email: null,
      phone: pl.phone,
      linkedin_url: null,
      website: pl.website,
      city: pl.city,
      sector,
      source,
      stage: firstStage,
      estimated_amount: 0,
      priority: "moyenne",
      next_follow_up: null,
      next_call_at: null,
      needs: null,
      lost_reason: null,
      signed_at: null,
      is_demo: false,
      siren: null,
      address: pl.address,
      google_rating: pl.rating,
      google_reviews: pl.reviews,
      google_place_id: pl.place_id,
      call_status: "a_appeler",
      call_attempts: 0,
      created_at: now,
      updated_at: now,
    });
  }
  if (!created.length) return { data: d, count: 0, skipped };
  const sources = d.settings.sources.includes(source) ? d.settings.sources : [...d.settings.sources, source];
  return { data: { ...d, prospects: [...created, ...d.prospects], settings: { ...d.settings, sources } }, count: created.length, skipped };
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

/** Profil LinkedIn d'une personne (pas une page entreprise). */
export const PERSON_LINKEDIN = /^https?:\/\/([a-z]+\.)?linkedin\.com\/in\/[^/?#\s]+/i;
export const COMPANY_LINKEDIN = /^https?:\/\/([a-z]+\.)?linkedin\.com\/company\//i;
export const COMPANY_LINKEDIN_PREFIX = "LinkedIn entreprise : ";

/** Le gérant trouvé par Lynx (absent = pas cherché). */
export type ManagerInfo = { name: string | null; role: string | null; linkedin: string | null };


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
    /** Gérant : nom, fonction, profil LinkedIn personnel. */
    manager?: ManagerInfo | null;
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
      // LinkedIn de la fiche = profil du GÉRANT ; la page entreprise reste notée à part
      let linkedin = p.linkedin_url ?? null;
      const person = e.manager?.linkedin && PERSON_LINKEDIN.test(e.manager.linkedin) ? e.manager.linkedin : null;
      const company = e.linkedin_url && COMPANY_LINKEDIN.test(e.linkedin_url) ? e.linkedin_url : null;
      if (person && !(linkedin && PERSON_LINKEDIN.test(linkedin))) {
        if (linkedin && COMPANY_LINKEDIN.test(linkedin)) needs = setLine(needs, COMPANY_LINKEDIN_PREFIX, linkedin);
        linkedin = person;
      }
      if (company && linkedin !== company && !needs?.includes(COMPANY_LINKEDIN_PREFIX)) {
        if (linkedin) needs = setLine(needs, COMPANY_LINKEDIN_PREFIX, company);
        else linkedin = company;
      }
      // nom et fonction du gérant : complétés seulement s'ils manquent ou sont incomplets
      const known = (p.contact_name ?? "").trim().split(/\s+/).filter(Boolean).length;
      const name = e.manager?.name?.trim();
      const contact_name = name && name.split(/\s+/).length >= 2 && known < 2 ? name : p.contact_name;
      return {
        ...p,
        website: p.website ?? e.website ?? null,
        phone,
        email,
        priority,
        contact_name,
        job_title: p.job_title || e.manager?.role?.trim() || null,
        linkedin_url: linkedin,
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

/** Depuis la phase 1 (prospection 100 % téléphone), l'email n'est plus obligatoire : c'est un bonus. */
export function emailRequired(p: { created_at: string }) {
  void p;
  return false;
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

/** Écarte (étape « Perdu », rien n'est supprimé) les fiches en cours choisies, avec un motif par fiche. */
export function setAsideOp(d: AppData, reasons: Map<string, string>): { data: AppData; count: number } {
  const lost = d.settings.stages.find((s) => s.type === "lost")?.key;
  if (!lost || !reasons.size) return { data: d, count: 0 };
  let prospects = d.prospects;
  let count = 0;
  for (const [id, reason] of reasons) {
    if (!prospects.some((p) => p.id === id)) continue;
    prospects = patchProspect({ ...d, prospects }, id, (p) => ({ ...p, stage: lost, lost_reason: reason, next_follow_up: null, next_call_at: null }));
    count++;
  }
  return { data: { ...d, prospects }, count };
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
    zone: zoneLabel(agent.departement),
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
