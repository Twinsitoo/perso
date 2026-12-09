"use client";

import { useSyncExternalStore } from "react";
import type { AppData } from "@/lib/core/data";
import { diffData, emptyDiff, isEmptyDiff, mergeDiff, type DataDiff } from "@/lib/core/diff";

/**
 * Synchronisation avec la base partagée (Supabase), quand elle est configurée sur le serveur.
 * - chaque modification locale part tout de suite (seules les lignes changées) ;
 * - toutes les 20 s, et au retour sur l'onglet, l'app récupère ce que n8n et les agents ont fait.
 * Sans Supabase, rien ne change : les données restent dans le navigateur.
 */

export type SyncSnapshot = {
  mode: "checking" | "local" | "cloud";
  status: "idle" | "syncing" | "error" | "locked";
  error: string | null;
  lastSync: string | null;
};

const PULL_MS = 20_000;

let snapshot: SyncSnapshot = { mode: "checking", status: "idle", error: null, lastSync: null };
const listeners = new Set<() => void>();
function emit(patch: Partial<SyncSnapshot>) {
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((l) => l());
}

const SERVER_SNAPSHOT = snapshot;
export function useSync(): SyncSnapshot {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => snapshot,
    () => SERVER_SNAPSHOT,
  );
}

export function syncMode() {
  return snapshot.mode;
}

export function isCloud() {
  return snapshot.mode === "cloud";
}

/* ---------- Lien avec le store (évite un import circulaire) ---------- */

let replaceLocal: ((d: AppData) => void) | null = null;
let readLocal: (() => AppData | null) | null = null;

export function onRemoteData(fn: (d: AppData) => void) {
  replaceLocal = fn;
}
export function registerReader(fn: () => AppData | null) {
  readLocal = fn;
}

function accessCode() {
  return readLocal?.()?.settings.agent?.access_code ?? "";
}

/* ---------- Envoi des changements ---------- */

let pending: DataDiff = emptyDiff();
let inFlight = false;
let localVersion = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

/** Sans le code d'accès : il reste sur cet appareil. */
function stripSecrets(d: DataDiff): DataDiff {
  if (!d.settings?.agent) return d;
  return { ...d, settings: { ...d.settings, agent: { ...d.settings.agent, access_code: "" } } };
}

/**
 * Tant que la base n'a pas été lue une première fois (code d'accès manquant, réseau…),
 * rien n'est envoyé : on ne sait pas encore si elle est vide (on y enverra tout) ou déjà remplie.
 */
let ready = false;

export function notifyLocalChange(prev: AppData, next: AppData) {
  localVersion++;
  if (snapshot.mode === "local") return;
  pending = mergeDiff(pending, diffData(prev, next));
  if (ready) void flush();
  else if (snapshot.mode === "cloud") void pull(); // ex. le code d'accès vient d'être saisi
}

async function flush() {
  if (!ready || inFlight || isEmptyDiff(pending)) return;
  inFlight = true;
  const batch = pending;
  pending = emptyDiff();
  emit({ status: "syncing" });
  try {
    const res = await fetch("/api/data", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-agent-code": accessCode() },
      body: JSON.stringify(stripSecrets(batch)),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(json.error ?? "Synchronisation impossible."), { status: res.status });
    emit({ status: "idle", error: null, lastSync: new Date().toISOString() });
  } catch (e) {
    pending = mergeDiff(batch, pending); // on réessaiera
    const status = (e as { status?: number }).status === 401 ? "locked" : "error";
    emit({ status, error: e instanceof Error ? e.message : "Synchronisation impossible." });
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = setTimeout(() => void flush(), 15_000);
  } finally {
    inFlight = false;
  }
  if (!isEmptyDiff(pending)) void flush();
}

/* ---------- Récupération des changements distants ---------- */

let lastPulled = "";
let pulling = false;

const BACKUP_KEY = "ronyia:data:avant-synchro";

export async function pull() {
  if (snapshot.mode !== "cloud" || pulling || inFlight || (ready && !isEmptyDiff(pending))) return;
  pulling = true;
  let again = false;
  const version = localVersion;
  try {
    const res = await fetch("/api/data", { headers: { "x-agent-code": accessCode() }, cache: "no-store" });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      emit({ status: res.status === 401 ? "locked" : "error", error: json.error ?? "Base injoignable." });
      return;
    }
    const remote = json.data as AppData | null;
    const local = readLocal?.() ?? null;
    if (!ready) {
      ready = true;
      if (!remote) {
        // Base vide : on y envoie toutes les données de cet appareil
        if (local) pending = diffData(null, local);
        await flush();
        return;
      }
      // Base déjà remplie : on y ajoute ce qui a été fait ici en attendant, puis on la relit
      if (!isEmptyDiff(pending)) {
        await flush();
        again = true;
        return;
      }
      // Filet de sécurité : copie des prospects de cet appareil absents de la base
      const ids = new Set(remote.prospects.map((p) => p.id));
      if (local?.prospects.some((p) => !p.is_demo && !ids.has(p.id))) {
        try {
          window.localStorage.setItem(BACKUP_KEY, JSON.stringify(local));
        } catch {
          // stockage plein : tant pis pour la copie
        }
      }
    }
    if (!remote) return;
    if (version !== localVersion || !isEmptyDiff(pending) || inFlight) return; // modifié pendant le chargement : on attend le prochain tour
    const raw = JSON.stringify(remote);
    emit({ status: "idle", error: null, lastSync: new Date().toISOString() });
    if (raw === lastPulled) return;
    lastPulled = raw;
    const code = local?.settings.agent?.access_code ?? "";
    // Le code d'accès ne quitte jamais cet appareil : on le garde, même si la base n'a pas encore de réglages d'agent
    const merged: AppData = code
      ? { ...remote, settings: { ...remote.settings, agent: { ...(remote.settings.agent ?? local?.settings.agent), access_code: code } as NonNullable<AppData["settings"]["agent"]> } }
      : remote;
    replaceLocal?.(merged);
  } catch {
    emit({ status: "error", error: "Base injoignable, nouvel essai dans un instant." });
  } finally {
    pulling = false;
  }
  if (again) void pull();
}

/* ---------- Démarrage ---------- */

let started = false;

export async function startSync() {
  if (started || typeof window === "undefined") return;
  started = true;
  try {
    const res = await fetch("/api/agent/statut", { cache: "no-store" });
    const status = (await res.json()) as { cloud?: boolean };
    if (!status.cloud) {
      emit({ mode: "local" });
      return;
    }
  } catch {
    emit({ mode: "local" });
    return;
  }
  emit({ mode: "cloud" });
  await pull();
  setInterval(() => {
    if (document.visibilityState === "visible") void pull();
  }, PULL_MS);
  window.addEventListener("focus", () => void pull());
}

/** Attend que les changements faits ici soient bien enregistrés dans la base (max 8 s). */
export async function flushNow() {
  if (snapshot.mode !== "cloud") return;
  const until = Date.now() + 8000;
  void flush();
  while ((inFlight || (ready && !isEmptyDiff(pending))) && Date.now() < until) {
    await new Promise((r) => setTimeout(r, 150));
    if (!inFlight) void flush();
  }
}

/** Après avoir saisi le code d'accès : on retente tout de suite. */
export function retrySync() {
  void flush();
  void pull();
}

/* ---------------------------------------------------------------------------
 * Journal d'appels (table call_log, ajout seul) : une ligne par appel, jamais modifiée.
 * Si l'envoi échoue, la ligne attend dans le navigateur et repart au prochain appel.
 * ------------------------------------------------------------------------- */

export type CallLogEntry = {
  prospect_id: string;
  company: string;
  phone: string | null;
  outcome: string;
  objection: string | null;
  note: string | null;
  called_at: string;
};

const CALL_LOG_QUEUE = "twinia-call-log-queue";

export async function appendCallLog(entry: CallLogEntry) {
  if (typeof window === "undefined") return;
  let queue: CallLogEntry[] = [];
  try {
    queue = JSON.parse(localStorage.getItem(CALL_LOG_QUEUE) ?? "[]");
  } catch {}
  queue.push({ ...entry, id: crypto.randomUUID() } as CallLogEntry);
  localStorage.setItem(CALL_LOG_QUEUE, JSON.stringify(queue.slice(-500)));
  if (snapshot.mode !== "cloud") return;
  try {
    const res = await fetch("/api/call-log", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-agent-code": accessCode() },
      body: JSON.stringify({ entries: queue }),
    });
    if (res.ok) localStorage.removeItem(CALL_LOG_QUEUE);
  } catch {}
}
