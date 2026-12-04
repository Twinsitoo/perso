"use client";

import { draftFor, enrichProspects, postJSON, prospectAuto } from "@/lib/agent/client";
import { callQueue, emailQueue, missingContacts } from "@/lib/agent/queues";
import { SECTORS } from "@/lib/agent/sectors";
import { ACTION_AGENT, AUTO_ACTIONS, type TaskAction, type TeamPlan, type TeamSnapshot, type TeamTask } from "@/lib/agent/types";
import { addDaysYMD, monthKey, todayYMD, toYMD } from "@/lib/format";
import { agentSettings, getData, runAgendaAgent, savePlan, updateTask, type AppData } from "@/lib/store";

/** Chef d'équipe côté navigateur : photographie du pipeline, plan du jour, exécution des tâches des agents. */

const WEEKDAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

export function buildSnapshot(data: AppData): TeamSnapshot {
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
    zone: agent.postal_code ? `code postal ${agent.postal_code}` : agent.departement ? `département ${agent.departement}` : "non renseignée",
    offer: agent.offer,
    daily_leads: agent.daily_leads,
    sectors: SECTORS.filter((s) => sectorKeys.includes(s.key)).map((s) => ({
      key: s.key,
      label: s.label,
      in_pipeline: data.prospects.filter((p) => p.sector === s.label).length,
    })),
    pipeline: data.settings.stages.map((s) => ({ stage: s.label, count: data.prospects.filter((p) => p.stage === s.key).length })),
    to_call: callQueue(data).length,
    to_email: emailQueue(data).length,
    missing_contacts: missingContacts(data).length,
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

/**
 * Atlas établit le plan du jour et l'enregistre.
 * En pilote automatique, les tâches des agents sont prises en charge par leurs boucles :
 * on ne garde dans le plan que celles du fondateur.
 */
export async function makePlan({ humanOnly = false }: { humanOnly?: boolean } = {}): Promise<TeamPlan> {
  const data = getData();
  if (!data) throw new Error("Données non chargées.");
  const agent = agentSettings(data.settings);
  const res = await postJSON<{ briefing: string; tasks: { action: TaskAction; title: string; detail: string; sector: string; count: number }[] }>(
    "/api/agent/chef",
    buildSnapshot(data),
    agent.access_code,
  );
  const plan: TeamPlan = {
    date: todayYMD(),
    briefing: res.briefing,
    created_at: new Date().toISOString(),
    tasks: res.tasks.filter((t) => !humanOnly || !AUTO_ACTIONS.includes(t.action)).map<TeamTask>((t) => ({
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
  savePlan(plan);
  lastPlanHints = res.tasks.filter((t) => t.action === "prospecter" && t.sector).map((t) => ({ sector: t.sector, count: t.count }));
  return plan;
}

/** Secteurs qu'Atlas a confiés à Scout dans son dernier plan. */
export let lastPlanHints: { sector: string; count: number }[] = [];

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

/** Exécute une tâche d'agent ; renvoie le compte rendu affiché sous la tâche. */
async function execute(task: TeamTask): Promise<string> {
  const data = getData();
  if (!data) throw new Error("Données non chargées.");
  const agent = agentSettings(data.settings);
  switch (task.action) {
    case "mettre_a_jour_agenda": {
      const { scheduled, cleaned } = runAgendaAgent();
      return scheduled || cleaned
        ? `${plural(scheduled, "relance")} programmée${scheduled > 1 ? "s" : ""}${cleaned ? `, ${cleaned} nettoyée${cleaned > 1 ? "s" : ""}` : ""}.`
        : "Agenda déjà à jour.";
    }
    case "prospecter": {
      const count = Math.min(25, Math.max(1, task.count || agent.daily_leads));
      const { added, sector } = await prospectAuto(agent, { sector: task.sector ?? undefined, count });
      if (!added.length) return `Aucune entreprise assez prometteuse trouvée (${sector}).`;
      return `${plural(added.length, "prospect")} ajouté${added.length > 1 ? "s" : ""} (${sector}) : ${added
        .slice(0, 3)
        .map((c) => c.name)
        .join(", ")}${added.length > 3 ? "…" : ""}`;
    }
    case "trouver_coordonnees": {
      const list = missingContacts(data).slice(0, Math.min(10, Math.max(1, task.count || 5)));
      if (!list.length) return "Tous les nouveaux prospects ont déjà des coordonnées.";
      const found = await enrichProspects(list, agent);
      return `Coordonnées trouvées pour ${found} sur ${list.length}.`;
    }
    case "rediger_emails": {
      const list = emailQueue(data).slice(0, Math.min(10, Math.max(1, task.count || 10)));
      if (!list.length) return "Aucun prospect à contacter par email.";
      const n = await draftFor(list, agent);
      return `${plural(n, "brouillon")} prêt${n > 1 ? "s" : ""} à valider dans Emails.`;
    }
    default:
      return "";
  }
}

/** Fait tourner les tâches automatiques du plan, dans l'ordre. */
export async function runPlan(onProgress?: (task: TeamTask) => void) {
  const plan = getData()?.plan;
  if (!plan) return;
  for (const task of plan.tasks) {
    if (!task.auto || task.status === "done") continue;
    updateTask(task.id, { status: "running", result: null });
    onProgress?.(task);
    try {
      const result = await execute(task);
      updateTask(task.id, { status: "done", result });
    } catch (e) {
      updateTask(task.id, { status: "error", result: e instanceof Error ? e.message : "Échec." });
    }
  }
}
