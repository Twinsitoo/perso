"use client";

import { useSyncExternalStore } from "react";
import { draftFor, enrichProspects, fetchStatus, prospectAuto, type AgentStatus } from "@/lib/agent/client";
import { agentAddedToday, emailQueue, missingContacts, reserveCount } from "@/lib/agent/queues";
import { targetSectorKeys } from "@/lib/agent/sectors";
import { lastPlanHints, makePlan } from "@/lib/agent/team";
import type { AgentKey } from "@/lib/agent/types";
import { todayYMD } from "@/lib/format";
import { agentSettings, getData, runAgendaAgent, saveAgentSettings } from "@/lib/store";
import { flushNow, isCloud, syncMode } from "@/lib/sync";

/**
 * Pilote automatique : chaque agent a sa propre boucle et travaille dès qu'il a du travail,
 * sans attendre les autres ni un clic. Tourne tant que l'app est ouverte (un seul onglet à la fois).
 *
 *  Atlas  : plan du jour (briefing + tâches du fondateur), une fois par jour
 *  Chrono : agenda à jour toutes les 5 min
 *  Scout  : prospecte quand la réserve de prospects baisse (plafond journalier)
 *  Lynx   : cherche les coordonnées des nouveaux prospects dès qu'ils arrivent
 *  Plume  : rédige un brouillon dès qu'un prospect n'est joignable que par email
 */

export type AutoAgent = "chef" | "agenda" | "prospection" | "coordonnees" | "emails";
export const AUTO_AGENTS: AutoAgent[] = ["chef", "agenda", "prospection", "coordonnees", "emails"];

export type WorkerStatus = "off" | "paused" | "idle" | "working" | "error" | "blocked";
export type WorkerState = { status: WorkerStatus; message: string; lastRun: string | null; nextAt: number };
export type LogEntry = { id: string; at: string; agent: AgentKey; text: string; tone: "info" | "success" | "error" };

export type AutopilotSnapshot = {
  running: boolean;
  owner: boolean;
  enabled: boolean;
  /** "cloud" : les agents tournent sur le serveur (n8n + Supabase), l'app affiche leur état. */
  engine: "browser" | "cloud";
  /** Dernier passage de n8n (mode cloud). */
  n8nLastSeen: string | null;
  /** n8n est passé récemment : il pilote les agents. */
  n8nAlive: boolean;
  workers: Record<AutoAgent, WorkerState>;
  log: LogEntry[];
};

/* ---------- Limites (coût et prudence) ---------- */

const TICK_MS = 15_000;
// Pas de plafond journalier : Scout s'arrête à ton objectif de prospects du jour, Lynx et Plume traitent tout ce qui attend.
const LIMITS = { scoutRuns: Infinity, lynxPerDay: Infinity, plumePerDay: Infinity };
const COOLDOWN: Record<AutoAgent, number> = {
  chef: 60 * 60_000,
  agenda: 5 * 60_000,
  prospection: 3 * 60_000,
  coordonnees: 20_000,
  emails: 20_000,
};
const ERROR_BACKOFF = 10 * 60_000;

/* ---------- Mémoire persistante (par jour) ---------- */

const MEMORY_KEY = "ronyia:autopilot:v1";
const LOCK_KEY = "ronyia:autopilot:lock";

type Memory = {
  day: string;
  scoutRuns: number;
  sectorIndex: number;
  lynxDone: number;
  plumeDone: number;
  /** Prospects déjà passés chez Lynx / Plume (évite de les retenter en boucle). */
  lynxTried: string[];
  plumeTried: string[];
  log: LogEntry[];
};

function freshMemory(prev?: Memory): Memory {
  return {
    day: todayYMD(),
    scoutRuns: 0,
    sectorIndex: prev?.sectorIndex ?? 0,
    lynxDone: 0,
    plumeDone: 0,
    lynxTried: prev?.lynxTried.slice(-500) ?? [],
    plumeTried: [],
    log: prev?.log ?? [],
  };
}

function loadMemory(): Memory {
  try {
    const raw = window.localStorage.getItem(MEMORY_KEY);
    const m = raw ? (JSON.parse(raw) as Memory) : null;
    if (!m) return freshMemory();
    return m.day === todayYMD() ? m : freshMemory(m);
  } catch {
    return freshMemory();
  }
}

let memory: Memory | null = null;
function mem(): Memory {
  if (!memory) memory = loadMemory();
  if (memory.day !== todayYMD()) memory = freshMemory(memory);
  return memory;
}
function saveMemory() {
  try {
    window.localStorage.setItem(MEMORY_KEY, JSON.stringify(mem()));
  } catch {
    // stockage plein : la mémoire reste en RAM
  }
}

/* ---------- État observable ---------- */

const initialWorker = (): WorkerState => ({ status: "idle", message: "En attente", lastRun: null, nextAt: 0 });

let snapshot: AutopilotSnapshot = {
  running: false,
  owner: false,
  enabled: false,
  engine: "browser",
  n8nLastSeen: null,
  n8nAlive: false,
  workers: { chef: initialWorker(), agenda: initialWorker(), prospection: initialWorker(), coordonnees: initialWorker(), emails: initialWorker() },
  log: [],
};
const listeners = new Set<() => void>();

function emit(patch: Partial<AutopilotSnapshot>) {
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((l) => l());
}

function setWorker(key: AutoAgent, patch: Partial<WorkerState>) {
  emit({ workers: { ...snapshot.workers, [key]: { ...snapshot.workers[key], ...patch } } });
}

function log(agent: AgentKey, text: string, tone: LogEntry["tone"] = "info") {
  const m = mem();
  m.log = [{ id: crypto.randomUUID(), at: new Date().toISOString(), agent, text, tone }, ...m.log].slice(0, 60);
  saveMemory();
  emit({ log: m.log });
}

const SERVER_SNAPSHOT: AutopilotSnapshot = snapshot;

export function useAutopilot(): AutopilotSnapshot {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => snapshot,
    () => SERVER_SNAPSHOT,
  );
}

/* ---------- Un seul onglet pilote ---------- */

const TAB_ID = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random());

function claimLock(): boolean {
  try {
    const raw = window.localStorage.getItem(LOCK_KEY);
    const lock = raw ? (JSON.parse(raw) as { id: string; ts: number }) : null;
    const now = Date.now();
    if (!lock || lock.id === TAB_ID || now - lock.ts > 45_000) {
      window.localStorage.setItem(LOCK_KEY, JSON.stringify({ id: TAB_ID, ts: now }));
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

function releaseLock() {
  try {
    const raw = window.localStorage.getItem(LOCK_KEY);
    if (raw && (JSON.parse(raw) as { id: string }).id === TAB_ID) window.localStorage.removeItem(LOCK_KEY);
  } catch {
    // rien
  }
}

/* ---------- Les agents ---------- */

let status: AgentStatus | null = null;
let statusAt = 0;
const busy = new Set<AutoAgent>();

async function refreshStatus() {
  if (status && Date.now() - statusAt < 5 * 60_000) return status;
  try {
    status = await fetchStatus();
    statusAt = Date.now();
  } catch {
    // réseau indisponible : on garde la dernière valeur
  }
  return status;
}

const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? "s" : ""}`;

/** Scout ne cherche que si tu l'as demandé (« Lancer maintenant »), jamais tout seul. */
const requested = new Set<AutoAgent>();

type Check = { work: true } | { work: false; message: string; blocked?: boolean };

/** Y a-t-il du travail pour cet agent maintenant ? */
function check(key: AutoAgent): Check {
  const data = getData();
  if (!data) return { work: false, message: "Chargement…" };
  const agent = agentSettings(data.settings);
  const today = todayYMD();
  const ai = Boolean(status?.ai);
  const m = mem();

  if (key === "agenda") return { work: true };
  // Les agents IA ne travaillent QUE quand tu les lances : jamais tout seuls (crédits)
  if (!requested.has(key)) return { work: false, message: "En attente : clique « Lancer maintenant » pour le démarrer" };
  if (!ai) return { work: false, message: "IA non configurée", blocked: true };

  switch (key) {
    case "chef":
      return data.plan?.date === today ? { work: false, message: "Plan du jour établi" } : { work: true };
    case "prospection": {
      // Scout ne cherche plus tout seul : seulement via « Lancer maintenant »
      const addedToday = agentAddedToday(data);
      if (addedToday >= agent.daily_leads) return { work: false, message: `Objectif du jour atteint (${addedToday})` };
      if (m.scoutRuns >= LIMITS.scoutRuns) return { work: false, message: "Assez de recherches pour aujourd'hui" };
      const reserve = reserveCount(data);
      if (reserve >= agent.daily_leads * 2) return { work: false, message: `Réserve pleine (${reserve} à contacter)` };
      return { work: true };
    }
    case "coordonnees": {
      if (m.lynxDone >= LIMITS.lynxPerDay) return { work: false, message: "Plafond du jour atteint" };
      const todo = missingContacts(data).filter((p) => !m.lynxTried.includes(p.id));
      return todo.length ? { work: true } : { work: false, message: "Toutes les fiches sont à jour" };
    }
    case "emails": {
      if (m.plumeDone >= LIMITS.plumePerDay) return { work: false, message: "Plafond du jour atteint" };
      const todo = emailQueue(data).filter((p) => !m.plumeTried.includes(p.id));
      return todo.length ? { work: true } : { work: false, message: "Aucun email à rédiger" };
    }
  }
}

async function perform(key: AutoAgent): Promise<{ text: string; more: boolean }> {
  const data = getData();
  if (!data) return { text: "", more: false };
  const agent = agentSettings(data.settings);
  const m = mem();

  switch (key) {
    case "agenda": {
      const { scheduled, cleaned } = runAgendaAgent();
      const text =
        scheduled || cleaned ? `${plural(scheduled, "relance")} programmée${scheduled > 1 ? "s" : ""}${cleaned ? `, ${cleaned} nettoyée${cleaned > 1 ? "s" : ""}` : ""}` : "";
      return { text, more: false };
    }
    case "chef": {
      const plan = await makePlan({ humanOnly: true });
      return { text: `Plan du jour prêt : ${plural(plan.tasks.length, "tâche")} pour toi`, more: false };
    }
    case "prospection": {
      const addedToday = agentAddedToday(data);
      const keys = targetSectorKeys(agent.sectors);
      const hint = lastPlanHints[m.scoutRuns];
      const sector = hint && keys.includes(hint.sector) ? hint.sector : keys[m.sectorIndex % keys.length];
      m.sectorIndex++;
      m.scoutRuns++;
      requested.delete("prospection"); // une recherche par clic
      saveMemory();
      setWorker("prospection", { message: "Fouille le registre…" });
      const { added, sector: label } = await prospectAuto(agent, { sector, count: Math.max(1, agent.daily_leads - addedToday) });
      return {
        text: added.length
          ? `${plural(added.length, "prospect")} ajouté${added.length > 1 ? "s" : ""} (${label}) : ${added
              .slice(0, 3)
              .map((c) => c.name)
              .join(", ")}${added.length > 3 ? "…" : ""}`
          : `Rien d'assez prometteur en ${label}, je change de secteur`,
        more: false,
      };
    }
    case "coordonnees": {
      const list = missingContacts(data)
        .filter((p) => !m.lynxTried.includes(p.id))
        .slice(0, 4);
      m.lynxTried.push(...list.map((p) => p.id));
      m.lynxDone += list.length;
      saveMemory();
      setWorker("coordonnees", { message: `Cherche ${list.map((p) => p.company).join(", ")}…` });
      const found = await enrichProspects(list, agent);
      return { text: `Coordonnées trouvées pour ${found} sur ${list.length}`, more: true };
    }
    case "emails": {
      const list = emailQueue(data)
        .filter((p) => !m.plumeTried.includes(p.id))
        .slice(0, 5);
      m.plumeTried.push(...list.map((p) => p.id));
      m.plumeDone += list.length;
      saveMemory();
      setWorker("emails", { message: `Écrit à ${list.map((p) => p.company).join(", ")}…` });
      const n = await draftFor(list, agent);
      return { text: `${plural(n, "brouillon")} prêt${n > 1 ? "s" : ""} à valider`, more: true };
    }
  }
}

async function runWorker(key: AutoAgent) {
  busy.add(key);
  setWorker(key, { status: "working", message: "Au travail…" });
  try {
    const { text, more } = await perform(key);
    if (!more) requested.delete(key); // travail du clic terminé : il se rendort
    if (text) log(key, text, "success");
    setWorker(key, {
      status: "idle",
      message: text || "À jour",
      lastRun: new Date().toISOString(),
      nextAt: Date.now() + (more ? 5_000 : COOLDOWN[key]),
    });
  } catch (e) {
    requested.delete(key); // en cas d'erreur, il ne réessaie pas tout seul
    const msg = e instanceof Error ? e.message : "Erreur inattendue";
    log(key, msg, "error");
    setWorker(key, { status: "error", message: msg, lastRun: new Date().toISOString(), nextAt: Date.now() + ERROR_BACKOFF });
  } finally {
    busy.delete(key);
  }
}

async function tick() {
  const data = getData();
  if (!data || syncMode() === "checking") return; // on attend de savoir si les agents tournent sur le serveur
  const agent = agentSettings(data.settings);
  const enabled = agent.autopilot;
  const owner = claimLock();
  if (enabled !== snapshot.enabled || owner !== snapshot.owner) emit({ enabled, owner });
  if (isCloud()) {
    await cloudTick(enabled, owner);
    return;
  }
  if (snapshot.engine !== "browser") emit({ engine: "browser" });
  if (!owner) return;

  if (!enabled) {
    // Chrono garde l'agenda à jour même pilote coupé (pas d'IA, aucun coût)
    for (const k of AUTO_AGENTS) if (k !== "agenda" && !busy.has(k)) setWorker(k, { status: "off", message: "Pilote automatique coupé" });
  }
  await refreshStatus();

  for (const key of AUTO_AGENTS) {
    if (busy.has(key)) continue;
    if (!enabled && key !== "agenda") continue;
    if (agent.autopilot_paused.includes(key)) {
      if (snapshot.workers[key].status !== "paused") setWorker(key, { status: "paused", message: "En pause" });
      continue;
    }
    const w = snapshot.workers[key];
    const c = check(key);
    if (!c.work) {
      const st: WorkerStatus = c.blocked ? "blocked" : w.status === "error" && Date.now() < w.nextAt ? "error" : "idle";
      if (w.status !== st || (st !== "error" && w.message !== c.message)) setWorker(key, { status: st, message: st === "error" ? w.message : c.message });
      continue;
    }
    if (Date.now() < w.nextAt) continue;
    void runWorker(key); // chaque agent avance de son côté
  }
}

/* ---------- Mode cloud : les agents tournent sur le serveur ---------- */

/** Sans signe de n8n depuis ce délai, l'app ouverte déclenche elle-même le moteur. */
const N8N_SILENCE_MS = 12 * 60_000;
const cloudBusy = new Set<AutoAgent>();
/** Agents lancés à la main qui enchaînent leurs passages sur le serveur (affichés « au travail » entre deux passages). */
const chaining = new Set<AutoAgent>();
/** Passages max d'affilée pour un agent lancé à la main (sécurité). */
const MAX_PASSES = 30;

function code() {
  return getData()?.settings.agent?.access_code ?? "";
}

type EngineSnapshot = {
  workers: Record<AutoAgent, { status: WorkerStatus; message: string; lastRun: string | null; nextAt: string | null }>;
  log: LogEntry[];
  n8n_last_seen: string | null;
};

async function fetchEngine(): Promise<EngineSnapshot | null> {
  try {
    const res = await fetch("/api/engine/status", { headers: { "x-agent-code": code() }, cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as EngineSnapshot;
  } catch {
    return null;
  }
}

function applyEngine(e: EngineSnapshot) {
  const workers = { ...snapshot.workers };
  for (const k of AUTO_AGENTS) {
    const w = e.workers[k];
    if (!w) continue;
    workers[k] = {
      status: cloudBusy.has(k) || chaining.has(k) ? "working" : w.status,
      message: (cloudBusy.has(k) || chaining.has(k)) && w.status !== "working" ? "Au travail…" : w.message,
      lastRun: w.lastRun,
      nextAt: w.nextAt ? Date.parse(w.nextAt) : 0,
    };
  }
  const n8nAlive = Boolean(e.n8n_last_seen && Date.now() - Date.parse(e.n8n_last_seen) < N8N_SILENCE_MS);
  emit({ engine: "cloud", workers, log: e.log, n8nLastSeen: e.n8n_last_seen, n8nAlive });
}

export type RunResult = { agent: AutoAgent; ran: boolean; message: string; error?: boolean; created?: number };

const inFlight = new Map<AutoAgent, Promise<RunResult | null>>();

/**
 * Un passage automatique en cours ne doit pas avaler ta relance :
 * « Lancer maintenant » attend qu'il finisse, puis part quand même (sans limites).
 */
async function runOnServer(key: AutoAgent, force: boolean): Promise<RunResult | null> {
  const running = inFlight.get(key);
  if (running) {
    if (!force) return { agent: key, ran: false, message: "Déjà au travail" };
    await running.catch(() => null);
  }
  const p = callServer(key, force);
  inFlight.set(key, p);
  try {
    return await p;
  } finally {
    if (inFlight.get(key) === p) inFlight.delete(key);
  }
}

async function callServer(key: AutoAgent, force: boolean): Promise<RunResult | null> {
  cloudBusy.add(key);
  setWorker(key, { status: "working", message: "Au travail…" });
  try {
    const res = await fetch(`/api/engine/run?agent=${key}${force ? "&force=1" : ""}`, {
      method: "POST",
      headers: { "x-agent-code": code(), "x-trigger": "app" },
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return { agent: key, ran: false, message: json.error ?? "Le serveur n'a pas répondu.", error: true };
    return { agent: key, ran: Boolean(json.ran), message: json.message ?? "", error: json.status === "error" || json.status === "blocked", created: typeof json.created === "number" ? json.created : undefined };
  } catch {
    return { agent: key, ran: false, message: "Serveur injoignable.", error: true };
  } finally {
    cloudBusy.delete(key);
    const e = await fetchEngine();
    if (e) applyEngine(e);
  }
}

async function cloudTick(enabled: boolean, owner: boolean) {
  const e = await fetchEngine();
  if (!e) {
    if (snapshot.engine !== "cloud") emit({ engine: "cloud" });
    return;
  }
  applyEngine(e);
  // n8n s'en occupe : l'app se contente d'afficher
  if (snapshot.n8nAlive || !owner) return;
  for (const key of AUTO_AGENTS) {
    // Les agents IA ne travaillent que sur « Lancer maintenant » : seul Chrono (agenda, sans IA) passe tout seul
    if (key !== "agenda" || chaining.has(key)) continue;
    const w = snapshot.workers[key];
    if (cloudBusy.has(key) || ["working", "off", "paused", "blocked"].includes(w.status)) continue;
    if (w.nextAt && Date.now() < w.nextAt) continue;
    void runOnServer(key, false);
  }
}

/* ---------- Commandes ---------- */

let timer: ReturnType<typeof setInterval> | null = null;

export function startAutopilot() {
  if (timer || typeof window === "undefined") return;
  memory = loadMemory();
  emit({ running: true, log: memory.log });
  void tick();
  timer = setInterval(() => void tick(), TICK_MS);
  window.addEventListener("beforeunload", releaseLock);
}

/**
 * Agent lancé à la main sur le serveur : il enchaîne ses passages tant qu'il a du travail
 * (Scout jusqu'à son objectif du jour, Lynx jusqu'à la dernière fiche…), puis se met en veille.
 */
async function chainOnServer(key: AutoAgent): Promise<RunResult | null> {
  chaining.add(key);
  let last: RunResult | null = null;
  let lastWork: RunResult | null = null;
  let empty = 0;
  try {
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      const r = await runOnServer(key, true);
      if (!r) break;
      last = r;
      if (r.ran) lastWork = r;
      if (!r.ran || r.error) break;
      // Scout : une fournée par clic (sinon il enchaînerait des centaines de fiches)
      if (key === "prospection" && (r.created ?? 0) > 0) break;
      // Scout qui ne trouve plus rien deux passages de suite : inutile d'enchaîner les pages vides
      empty = key === "prospection" && r.created === 0 ? empty + 1 : 0;
      if (empty >= 2) break;
    }
  } finally {
    chaining.delete(key);
    const e = await fetchEngine();
    if (e) applyEngine(e);
  }
  if (!last) return null;
  // Résumé : le dernier passage qui a travaillé dit ce qui a été fait, sinon pourquoi rien n'a été fait
  return last.error || !lastWork ? last : lastWork;
}

/** Relance tout de suite un agent (ou tous), sans attendre son délai. En mode serveur, renvoie ce que chacun a fait. */
export async function runNow(key?: AutoAgent): Promise<RunResult[]> {
  // « Tout lancer » : Scout cherche d'abord, puis Lynx complète ses fiches, puis Plume écrit ; Atlas et Chrono en parallèle
  const keys = key ? [key] : AUTO_AGENTS;
  if (isCloud()) {
    await flushNow(); // le serveur doit voir les derniers réglages (pilote activé, secteurs…)
    const chain: AutoAgent[] = ["prospection", "coordonnees", "emails"];
    const inChain = keys.filter((k) => chain.includes(k)).sort((a, b) => chain.indexOf(a) - chain.indexOf(b));
    const others = keys.filter((k) => !chain.includes(k));
    for (const k of inChain) {
      chaining.add(k); // affichés « au travail » pendant qu'ils attendent leur tour
      setWorker(k, { status: "working", message: "En file : démarre après l'agent précédent" });
    }
    const parallel = Promise.all(others.map((k) => runOnServer(k, true)));
    const results: (RunResult | null)[] = [];
    for (const k of inChain) results.push(await chainOnServer(k));
    results.push(...(await parallel));
    return results.filter((r): r is RunResult => r !== null);
  }
  for (const k of keys) requested.add(k);
  const workers = { ...snapshot.workers };
  for (const k of keys) workers[k] = { ...workers[k], nextAt: 0 };
  emit({ workers });
  void tick();
  return [];
}

/** Après « Vider les prospects » : compteurs du jour à zéro, ici et sur le serveur. Le journal est gardé. */
export async function resetAgentCounters(): Promise<boolean> {
  memory = { ...freshMemory(mem()), lynxTried: [], plumeTried: [] };
  saveMemory();
  if (!isCloud()) return true;
  try {
    const res = await fetch("/api/engine/reset", { method: "POST", headers: { "x-agent-code": code() } });
    return res.ok;
  } catch {
    return false;
  }
}

export function setAutopilot(on: boolean) {
  saveAgentSettings({ autopilot: on });
  if (!isCloud()) log("chef", on ? "Pilote automatique activé" : "Pilote automatique coupé", "info");
  if (on) runNow();
  else void tick();
}

export function togglePause(key: AutoAgent) {
  const data = getData();
  if (!data) return;
  const paused = agentSettings(data.settings).autopilot_paused;
  const next = paused.includes(key) ? paused.filter((k) => k !== key) : [...paused, key];
  saveAgentSettings({ autopilot_paused: next });
  if (!next.includes(key)) setWorker(key, { status: "idle", message: "Reprise…", nextAt: 0 });
  void tick();
}
