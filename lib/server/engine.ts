import type { Prospect } from "@/types/database";
import { aiEnabled, analyseCompanies, apiErrorMessage, draftEmails, enrichCompany, findManager, planDay, redactKeys, searchContacts, type Enrichment } from "@/lib/agent/claude";
import { agentAddedToday, callQueue, hoursMissing, directMissing, directNotFound, emailQueue, managerQueue, missingContacts, prospectToCompany, reserveCount } from "@/lib/agent/queues";
import { SECTORS, sectorByKey, sizesFocus, targetSectorKeys } from "@/lib/agent/sectors";
import { parseDeps, zoneLabel } from "@/lib/core/zones";
import type { AgentKey, Company } from "@/lib/agent/types";
import {
  addCompaniesOp,
  addDraftsOp,
  agendaOp,
  EMAIL_REQUIRED_SINCE,
  reviveOlderWithoutEmailOp,
  agentSettings,
  applyEnrichmentOp,
  buildSnapshot,
  plural,
  setAsideIncompleteOp,
  toPlan,
  type AppData,
} from "@/lib/core/data";
import { todayYMD } from "@/lib/format";
import { loadData, mutate } from "@/lib/server/data";
import { canFullEnrich, fullEnrichEnabled, fullEnrichPerDay, readPhoneLookup, startPhoneLookup } from "@/lib/server/fullenrich";
import { findPhoneOnGoogle, placesEnabled } from "@/lib/server/places";
import { searchCompanies } from "@/lib/server/sirene";
import { insert, patch, removeWhere, selectAll, upsert } from "@/lib/server/supabase";

/**
 * Moteur des agents côté serveur. n8n l'appelle sur un planning (toutes les 5 min) :
 * chaque appel fait avancer UN agent s'il a du travail, même quand l'app est fermée.
 * Les données vivent dans Supabase ; l'app les récupère toute seule.
 */

export type EngineAgent = "chef" | "agenda" | "prospection" | "coordonnees" | "emails";
export const ENGINE_AGENTS: EngineAgent[] = ["chef", "agenda", "prospection", "coordonnees", "emails"];
export const isEngineAgent = (v: unknown): v is EngineAgent => ENGINE_AGENTS.includes(v as EngineAgent);

export type EngineStatus = "off" | "paused" | "idle" | "working" | "error" | "blocked";

// Pas de plafond journalier : Scout s'arrête à ton objectif de prospects du jour, Lynx et Plume traitent tout ce qui attend.
const LIMITS = { scoutRuns: Infinity, lynxPerDay: Infinity, plumePerDay: Infinity };
const COOLDOWN: Record<EngineAgent, number> = {
  chef: 60 * 60_000,
  agenda: 4 * 60_000,
  prospection: 3 * 60_000,
  coordonnees: 0,
  emails: 0,
};
const ERROR_BACKOFF = 10 * 60_000;
const LOCK_MS = 6 * 60_000;
/** Temps de travail max par appel (la fonction Vercel s'arrête à 300 s). */
const BUDGET_MS = 170_000;
/** Scout : pages du registre lues au plus par passage, et temps max (l'analyse d'une page prend ~20 s). */
const SCOUT_MAX_PAGES = 6;
const SCOUT_BUDGET_MS = 150_000;
/** Fiches cherchées en même temps par Lynx. */
const LYNX_PARALLEL = 5;
/** Marque, dans la mémoire de Lynx, les fiches dont il a déjà cherché les horaires. */
const HOURS_TAG = "h:";
const DIRECT_TAG = "d:";
/** Marque les fiches dont Lynx a déjà cherché le gérant (nom complet + LinkedIn). */
const MANAGER_TAG = "g:";
/** Marque les fiches déjà envoyées à FullEnrich (payant : une seule fois par fiche). */
const FULLENRICH_TAG = "f:";

type Memory = {
  day: string;
  runs: number;
  sectorIndex: number;
  done: number;
  tried: string[];
  /** Version des règles de Lynx : quand elles changent, il refait les fiches déjà vues. */
  rule?: number;
  /** Scout : prochaine page du registre à lire, par secteur. */
  pages?: Record<string, number>;
  /** Secteurs qu'Atlas a confiés à Scout. */
  hints?: { sector: string; count: number }[];
  /** Lynx : recherche FullEnrich en cours (résultat relu au passage suivant). */
  fe?: { id: string; at: string } | null;
  /** Lynx : fiches envoyées à FullEnrich aujourd'hui. */
  feSent?: number;
};

export type StateRow = {
  agent: EngineAgent;
  memory: Memory | null;
  status: EngineStatus;
  message: string;
  last_run: string | null;
  next_at: string | null;
  locked_until: string | null;
};

export type RunResult = { agent: EngineAgent; ran: boolean; status: EngineStatus; message: string; created?: number };

/** 2 = le téléphone est obligatoire (les fiches vues avant n'ont pas été cherchées pour leur numéro). */
const LYNX_RULE = 2;

function freshMemory(prev?: Memory | null): Memory {
  return { day: todayYMD(), runs: 0, sectorIndex: prev?.sectorIndex ?? 0, done: 0, tried: prev?.tried.slice(-500) ?? [], hints: [], fe: prev?.fe ?? null };
}

function currentMemory(row: StateRow | undefined, agent: EngineAgent): Memory {
  const m = row?.memory;
  if (!m || !Array.isArray(m.tried)) return { ...freshMemory(), rule: LYNX_RULE };
  if (agent === "coordonnees" && m.rule !== LYNX_RULE) return { ...m, tried: [], rule: LYNX_RULE };
  if (m.day === todayYMD()) return m;
  // Lynx garde la liste de ce qu'il a déjà tenté ; Plume repart de zéro chaque jour
  return agent === "coordonnees" ? { ...freshMemory(m), rule: LYNX_RULE } : { ...freshMemory(m), tried: [] };
}

async function readStates(): Promise<StateRow[]> {
  return selectAll<StateRow>("engine_state", "select=*");
}

async function writeState(agent: EngineAgent, values: Partial<StateRow>) {
  await patch("engine_state", `agent=eq.${agent}`, { ...values, updated_at: new Date().toISOString() });
}

async function log(agent: AgentKey, text: string, tone: "info" | "success" | "error") {
  await insert("agent_log", [{ agent, text, tone }]);
}

/** Dernier recours payant : fiches sans contact direct après la recherche gratuite, jamais envoyées. */
function fullEnrichCandidates(data: AppData, m: Memory) {
  return directNotFound(data).filter((p) => canFullEnrich(p) && !m.tried.includes(FULLENRICH_TAG + p.id));
}

/** Applique les mobiles trouvés par FullEnrich ; renvoie combien ont été trouvés. */
async function applyFullEnrich(rows: { id: string; phone: string | null }[]) {
  const found = rows.filter((r) => r.phone);
  if (found.length) {
    await mutate((d) => ({
      data: found.reduce((acc, r) => applyEnrichmentOp(acc, r.id, { direct: { phone: r.phone, email: null, source: "FullEnrich" } }), d),
      result: null,
    }));
  }
  return found.length;
}

/* ---------- Y a-t-il du travail ? ---------- */

type Check = { work: true } | { work: false; message: string; status: EngineStatus };

/** force = relance demandée par toi (« Lancer maintenant ») : pas de plafond ni d'objectif du jour. */
function check(agent: EngineAgent, data: AppData, m: Memory, force = false): Check {
  const s = agentSettings(data.settings);
  if (!s.autopilot && agent !== "agenda") return { work: false, status: "off", message: "Pilote automatique coupé" };
  if (s.autopilot_paused.includes(agent)) return { work: false, status: "paused", message: "En pause" };
  if (agent === "agenda") return { work: true };
  // Les agents IA ne travaillent QUE quand tu les lances (« Lancer maintenant ») : jamais de passage automatique (crédits)
  if (!force) return { work: false, status: "idle", message: "En attente : clique « Lancer maintenant » pour le démarrer" };
  if (!aiEnabled()) return { work: false, status: "blocked", message: "IA non configurée (ANTHROPIC_API_KEY)" };
  const today = todayYMD();

  switch (agent) {
    case "chef":
      return !force && data.plan?.date === today ? { work: false, status: "idle", message: "Plan du jour établi" } : { work: true };
    case "prospection": {
      // Scout ne cherche plus jamais tout seul (cron, n8n, app ouverte) : seulement à la demande
      if (!force) return { work: false, status: "idle", message: "Recherche manuelle : clique « Lancer maintenant » pour trouver de nouveaux prospects" };
      const added = agentAddedToday(data);
      if (added >= s.daily_leads) return { work: false, status: "idle", message: `Objectif du jour atteint (${added})` };
      if (m.runs >= LIMITS.scoutRuns) return { work: false, status: "idle", message: "Assez de recherches pour aujourd'hui" };
      const reserve = reserveCount(data);
      if (reserve >= s.daily_leads * 2) return { work: false, status: "idle", message: `Réserve pleine (${reserve} à contacter)` };
      return { work: true };
    }
    case "coordonnees": {
      if (!force && m.done >= LIMITS.lynxPerDay) return { work: false, status: "idle", message: "Plafond du jour atteint" };
      if (missingContacts(data).some((p) => !m.tried.includes(p.id))) return { work: true };
      if (directMissing(data).some((p) => !m.tried.includes(DIRECT_TAG + p.id))) return { work: true };
      if (managerQueue(data).some((p) => !m.tried.includes(MANAGER_TAG + p.id))) return { work: true };
      if (placesEnabled() && hoursMissing(data).some((p) => !m.tried.includes(HOURS_TAG + p.id))) return { work: true };
      if (fullEnrichEnabled() && (m.fe || ((m.feSent ?? 0) < fullEnrichPerDay() && fullEnrichCandidates(data, m).length))) return { work: true };
      return { work: false, status: "idle", message: "Toutes les fiches sont à jour" };
    }
    case "emails": {
      if (!force && m.done >= LIMITS.plumePerDay) return { work: false, status: "idle", message: "Plafond du jour atteint" };
      return emailQueue(data).some((p) => !m.tried.includes(p.id))
        ? { work: true }
        : { work: false, status: "idle", message: "Aucun email à rédiger" };
    }
  }
}

/* ---------- Le travail ---------- */

type Done = { text: string; created: number };

async function perform(agent: EngineAgent, data: AppData, m: Memory, saveMemory: () => Promise<void>, force = false): Promise<Done> {
  const s = agentSettings(data.settings);
  const started = Date.now();

  switch (agent) {
    case "agenda": {
      // diagnostic temporaire (des chiffres seulement, aucune donnée de prospect)
      {
        const type = new Map(data.settings.stages.map((x) => [x.key, x.type]));
        const real = data.prospects.filter((p) => !p.is_demo);
        const count = (f: (p: Prospect) => boolean) => real.filter(f).length;
        const reasons: Record<string, number> = {};
        for (const p of real) if (p.lost_reason) reasons[p.lost_reason] = (reasons[p.lost_reason] ?? 0) + 1;
        console.log(
          "[diag]",
          JSON.stringify({
            total: real.length,
            demo: data.prospects.length - real.length,
            open: count((p) => type.get(p.stage) === "open"),
            openWithPhone: count((p) => type.get(p.stage) === "open" && Boolean(p.phone)),
            lost: count((p) => type.get(p.stage) === "lost"),
            lostWithPhone: count((p) => type.get(p.stage) === "lost" && Boolean(p.phone)),
            oldLostWithPhone: count((p) => type.get(p.stage) === "lost" && Boolean(p.phone) && p.created_at < EMAIL_REQUIRED_SINCE),
            reasons,
            callQueue: callQueue(data).length,
            stages: data.settings.stages.map((x) => `${x.key}:${x.type}`),
          }),
        );
      }
      const { scheduled, cleaned, revivedCount } = await mutate((d) => {
        const revived = reviveOlderWithoutEmailOp(d); // réparation : anciens prospects écartés à tort faute d'email
        const r = agendaOp(revived.data);
        return { data: r.data, result: { ...r, revivedCount: revived.count } };
      });
      return {
        text: revivedCount ? `${plural(revivedCount, "prospect")} remis en cours (écartés à tort faute d'email)` : scheduled || cleaned ? `${plural(scheduled, "relance")} programmée${scheduled > 1 ? "s" : ""}${cleaned ? `, ${cleaned} nettoyée${cleaned > 1 ? "s" : ""}` : ""}` : "",
        created: scheduled,
      };
    }

    case "chef": {
      const res = await planDay(
        buildSnapshot(data, { to_call: callQueue(data).length, to_email: emailQueue(data).length, missing_contacts: missingContacts(data).length }),
      );
      const plan = toPlan(res, true);
      await mutate((d) => ({ data: { ...d, plan }, result: null }));
      m.hints = res.tasks.filter((t) => t.action === "prospecter" && t.sector).map((t) => ({ sector: t.sector, count: t.count }));
      return { text: `Plan du jour prêt : ${plural(plan.tasks.length, "tâche")} pour toi`, created: plan.tasks.length };
    }

    case "prospection": {
      const today = todayYMD();
      const added = agentAddedToday(data);
      const keys = targetSectorKeys(s.sectors);
      const chef = (await readStates()).find((r) => r.agent === "chef")?.memory;
      const hint = chef?.day === today ? chef.hints?.[m.runs] : undefined;
      const sectorKey = hint && keys.includes(hint.sector) ? hint.sector : keys[m.sectorIndex % keys.length];
      const sector = sectorByKey(sectorKey) ?? SECTORS[0];
      m.sectorIndex++;
      m.runs++;
      await saveMemory();

      // Scout enchaîne les pages du registre jusqu'à atteindre l'objectif (ou le temps imparti),
      // et reprend la fois suivante là où il s'était arrêté dans ce secteur.
      const target = force ? s.daily_leads : Math.max(1, s.daily_leads - added);
      const known = new Set(data.prospects.map((p) => p.siren).filter(Boolean));
      m.pages ??= {};
      // une page par secteur, zone et tailles : changer de zone ou de tailles repart du début du registre
      const deps = parseDeps(s.departement);
      const sizeTag = sizesFocus(s.sizes) ? `#${s.sizes.join(",")}` : "";
      const pageKey = (deps.length ? `${sector.key}@${deps.join(",")}` : sector.key) + sizeTag;
      const best: Company[] = [];
      let pagesRead = 0;
      let exhausted = false;
      while (best.length < target && pagesRead < SCOUT_MAX_PAGES && Date.now() - started < SCOUT_BUDGET_MS) {
        const page = m.pages[pageKey] ?? 1;
        // dans la zone choisie (toute la France par défaut), entreprises déjà installées avec un dirigeant identifié
        const search = await searchCompanies({
          secteur: sector.key,
          departement: deps.join(","),
          established: true,
          tailles: s.sizes,
          page,
        });
        if (!search.ok) {
          if (pagesRead || search.status === 429) break; // registre saturé : on garde ce qu'on a, nouvel essai au prochain passage
          throw new Error(search.error);
        }
        pagesRead++;
        const last = page >= search.body.total_pages;
        m.pages[pageKey] = last ? 1 : page + 1; // fin du registre : on repartira du début
        await saveMemory();
        // on n'analyse (et ne paie) que les entreprises qui ne sont pas déjà dans le CRM
        const companies = search.body.companies.filter((c) => !known.has(c.siren));
        if (companies.length) {
          const analyses = await analyseCompanies(companies, s.offer, sizesFocus(s.sizes));
          const bySiren = new Map(analyses.map((a) => [a.siren, a]));
          const good = companies
            .map((c) => ({ ...c, ...(bySiren.get(c.siren) ?? {}) }))
            .filter((c) => (c.score ?? 0) >= 55);
          for (const c of good) known.add(c.siren);
          best.push(...good);
        }
        if (last) {
          exhausted = true;
          break;
        }
      }
      best.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
      const kept = best.slice(0, target);
      const { count } = await mutate((d) => {
        const r = addCompaniesOp(d, kept);
        return { data: r.data, result: r };
      });
      const tail = exhausted ? ` · tout le registre a été lu en ${sector.label} (${zoneLabel(s.departement)})` : "";
      return {
        text: count
          ? `${plural(count, "prospect")} ajouté${count > 1 ? "s" : ""} (${sector.label}, ${plural(pagesRead, "page")} lue${pagesRead > 1 ? "s" : ""}) : ${kept
              .slice(0, 3)
              .map((c) => c.name)
              .join(", ")}${count > 3 ? "…" : ""}${tail}`
          : !pagesRead
          ? "Registre des entreprises saturé, nouvel essai au prochain passage"
          : `Rien d'assez prometteur en ${sector.label} (${plural(pagesRead, "page")} lue${pagesRead > 1 ? "s" : ""})${tail}`,
        created: count,
      };
    }

    case "coordonnees": {
      let tried = 0;
      let found = 0;
      let setAside = 0;
      let current = data;
      while (Date.now() - started < BUDGET_MS && (force || m.done < LIMITS.lynxPerDay)) {
        const list = missingContacts(current)
          .filter((p) => !m.tried.includes(p.id))
          .slice(0, LYNX_PARALLEL);
        if (!list.length) break;
        m.tried.push(...list.map((p) => p.id));
        m.done += list.length;
        tried += list.length;
        await saveMemory();
        const results: { id: string; e: Enrichment }[] = [];
        const settled: string[] = []; // fiches réellement cherchées (hors panne de l'IA)
        const queue = [...list];
        const worker = async () => {
          for (let p = queue.shift(); p; p = queue.shift()) {
            try {
              results.push({ id: p.id, e: await enrichCompany(prospectToCompany(p)) });
              settled.push(p.id);
            } catch (e) {
              if (e instanceof Error && e.message === "no-result") settled.push(p.id);
              else console.error("lynx", p.company, redactKeys(e instanceof Error ? e.message : String(e)));
            }
          }
        };
        await Promise.all(Array.from({ length: LYNX_PARALLEL }, () => worker()));
        // panne de l'IA : ces fiches seront retentées plus tard au lieu d'être oubliées
        const failed = list.map((p) => p.id).filter((id) => !settled.includes(id));
        if (failed.length) {
          m.tried = m.tried.filter((id) => !failed.includes(id));
          await saveMemory();
          if (failed.length === list.length) throw new Error("Lynx n'a pas pu joindre l'IA, nouvel essai au prochain passage.");
        }
        const removed = await mutate((d) => {
          const enriched = results.reduce((acc, r) => applyEnrichmentOp(acc, r.id, r.e), d);
          const r = setAsideIncompleteOp(enriched, settled);
          return { data: r.data, result: r.count };
        });
        setAside += removed;
        found += settled.length - removed; // fiches gardées : numéro ET email
        current = (await loadData()) ?? current;
      }

      // Puis le contact direct du gérant pour les prospects qui n'ont que le standard
      let directTried = 0;
      let directFound = 0;
      while (Date.now() - started < BUDGET_MS && (force || m.done < LIMITS.lynxPerDay)) {
        const list = directMissing(current)
          .filter((p) => !m.tried.includes(DIRECT_TAG + p.id))
          .slice(0, LYNX_PARALLEL);
        if (!list.length) break;
        m.tried.push(...list.map((p) => DIRECT_TAG + p.id));
        m.done += list.length;
        await saveMemory();
        const results: { id: string; e: Enrichment }[] = [];
        await Promise.all(
          list.map(async (p) => {
            try {
              results.push({ id: p.id, e: await searchContacts(prospectToCompany(p), p.phone) });
            } catch (e) {
              if (e instanceof Error && e.message === "no-result") results.push({ id: p.id, e: { website: null, phone: null, email: null, linkedin_url: null, summary: null, direct: null } });
              else {
                console.error("lynx direct", p.company, redactKeys(e instanceof Error ? e.message : String(e)));
                m.tried = m.tried.filter((t) => t !== DIRECT_TAG + p.id); // panne : on réessaiera
              }
            }
          }),
        );
        await saveMemory();
        if (!results.length) throw new Error("Lynx n'a pas pu joindre l'IA, nouvel essai au prochain passage.");
        directTried += results.length;
        directFound += results.filter((r) => r.e.direct).length;
        await mutate((d) => ({ data: results.reduce((acc, r) => applyEnrichmentOp(acc, r.id, r.e), d), result: null }));
        current = (await loadData()) ?? current;
      }

      // Puis le gérant lui-même (nom complet, fonction, profil LinkedIn) pour les fiches déjà en place
      let managerTried = 0;
      let managerFound = 0;
      while (Date.now() - started < BUDGET_MS && (force || m.done < LIMITS.lynxPerDay)) {
        const list = managerQueue(current)
          .filter((p) => !m.tried.includes(MANAGER_TAG + p.id))
          .slice(0, LYNX_PARALLEL);
        if (!list.length) break;
        m.tried.push(...list.map((p) => MANAGER_TAG + p.id));
        m.done += list.length;
        await saveMemory();
        const results: { id: string; manager: Enrichment["manager"] }[] = [];
        await Promise.all(
          list.map(async (p) => {
            try {
              results.push({ id: p.id, manager: await findManager(prospectToCompany(p)) });
            } catch (e) {
              if (e instanceof Error && e.message === "no-result") results.push({ id: p.id, manager: null });
              else {
                console.error("lynx gérant", p.company, redactKeys(e instanceof Error ? e.message : String(e)));
                m.tried = m.tried.filter((t) => t !== MANAGER_TAG + p.id); // panne : on réessaiera
              }
            }
          }),
        );
        await saveMemory();
        if (!results.length) throw new Error("Lynx n'a pas pu joindre l'IA, nouvel essai au prochain passage.");
        managerTried += results.length;
        managerFound += results.filter((r) => r.manager?.linkedin).length;
        await mutate((d) => ({
          data: results.reduce((acc, r) => applyEnrichmentOp(acc, r.id, { manager: r.manager }), d),
          result: null,
        }));
        current = (await loadData()) ?? current;
      }

      // Dernier recours payant : le mobile du gérant via FullEnrich (téléphone seulement, débité si trouvé)
      let feSent = 0;
      let feFound = 0;
      if (fullEnrichEnabled()) {
        try {
          if (m.fe) {
            const rows = await readPhoneLookup(m.fe.id);
            if (rows) {
              feFound += await applyFullEnrich(rows);
              m.fe = null;
            } else if (Date.now() - Date.parse(m.fe.at) > 86_400_000) m.fe = null; // abandon après 24 h
            await saveMemory();
          }
          const quota = fullEnrichPerDay() - (m.feSent ?? 0);
          const list = m.fe || quota <= 0 ? [] : fullEnrichCandidates((await loadData()) ?? current, m).slice(0, Math.min(quota, 25));
          if (list.length) {
            const id = await startPhoneLookup(list);
            m.fe = { id, at: new Date().toISOString() };
            m.tried.push(...list.map((p) => FULLENRICH_TAG + p.id));
            m.feSent = (m.feSent ?? 0) + list.length;
            feSent = list.length;
            await saveMemory();
            // Le résultat arrive souvent en moins d'une minute : on l'attend si le temps le permet
            while (m.fe && Date.now() - started < BUDGET_MS - 25_000) {
              await new Promise((r) => setTimeout(r, 20_000));
              const rows = await readPhoneLookup(m.fe.id);
              if (rows) {
                feFound += await applyFullEnrich(rows);
                m.fe = null;
                await saveMemory();
              }
            }
          }
          current = (await loadData()) ?? current;
        } catch (e) {
          console.error("lynx fullenrich", redactKeys(e instanceof Error ? e.message : String(e)));
        }
      }

      // Puis les horaires du samedi des prospects qui ont déjà un numéro (Google Maps seulement, sans IA)
      let hoursChecked = 0;
      let openSaturday = 0;
      if (placesEnabled()) {
        while (Date.now() - started < BUDGET_MS && (force || m.done < LIMITS.lynxPerDay)) {
          const list = hoursMissing(current)
            .filter((p) => !m.tried.includes(HOURS_TAG + p.id))
            .slice(0, LYNX_PARALLEL * 2);
          if (!list.length) break;
          m.tried.push(...list.map((p) => HOURS_TAG + p.id));
          m.done += list.length;
          await saveMemory();
          const found = await Promise.all(list.map(async (p) => ({ id: p.id, g: await findPhoneOnGoogle(prospectToCompany(p)) })));
          const known = found.filter((x) => x.g?.saturday);
          hoursChecked += list.length;
          openSaturday += known.filter((x) => x.g!.saturday!.startsWith("ouvert")).length;
          if (known.length) {
            await mutate((d) => ({
              data: known.reduce((acc, x) => applyEnrichmentOp(acc, x.id, { saturday: x.g!.saturday }), d),
              result: null,
            }));
          }
          current = (await loadData()) ?? current;
        }
      }

      const parts = [
        tried ? `Numéro + email trouvés pour ${found} sur ${tried}${setAside ? ` · ${setAside} écarté${setAside > 1 ? "s" : ""} (sans numéro ou sans email)` : ""}` : "",
        directTried ? `Contact direct du gérant trouvé pour ${directFound} sur ${directTried}` : "",
        managerTried ? `LinkedIn du gérant trouvé pour ${managerFound} sur ${managerTried}` : "",
        feSent || feFound ? `FullEnrich : ${feFound} mobile${feFound > 1 ? "s" : ""} de gérant trouvé${feFound > 1 ? "s" : ""}${feSent ? ` (${feSent} demandé${feSent > 1 ? "s" : ""})` : ""}` : "",
        hoursChecked ? `Horaires vérifiés pour ${hoursChecked} : ${openSaturday} ouvert${openSaturday > 1 ? "s" : ""} le samedi` : "",
      ].filter(Boolean);
      return { text: parts.join(" · "), created: found + directFound + feFound + openSaturday };
    }

    case "emails": {
      let created = 0;
      let current = data;
      while (Date.now() - started < BUDGET_MS && (force || m.done < LIMITS.plumePerDay)) {
        const list = emailQueue(current)
          .filter((p) => p.email && !m.tried.includes(p.id))
          .slice(0, 5);
        if (!list.length) break;
        m.tried.push(...list.map((p) => p.id));
        m.done += list.length;
        await saveMemory();
        const emails = await draftEmails(
          list.map((p) => ({ id: p.id, company: prospectToCompany(p) })),
          s.offer,
          s.sender_name,
        );
        const byId = new Map(list.map((p) => [p.id, p]));
        const drafts = emails
          .filter((e) => byId.has(e.id))
          .map((e) => ({ prospect_id: e.id, to: byId.get(e.id)!.email!, subject: e.subject, body: e.body }));
        await mutate((d) => ({ data: addDraftsOp(d, drafts), result: null }));
        created += drafts.length;
        current = (await loadData()) ?? current;
      }
      return { text: created ? `${plural(created, "brouillon")} prêt${created > 1 ? "s" : ""} à valider` : "", created };
    }
  }
}

/* ---------- Point d'entrée ---------- */

async function ensureRows() {
  await insert(
    "engine_state",
    ENGINE_AGENTS.map((agent) => ({ agent, status: "idle", message: "En attente" })),
    { ignoreDuplicates: true },
  );
}

/**
 * Après « Vider les prospects » : les compteurs du jour et les fiches déjà tentées repartent de zéro,
 * pour que les agents se remettent au travail. Scout garde sa page dans le registre (il ne retrouve pas
 * les mêmes entreprises) et Lynx garde la trace des envois FullEnrich (payants).
 */
export async function resetEngineCounters() {
  await ensureRows();
  const rows = await readStates();
  await Promise.all(
    rows.map((row) => {
      const m = row.memory;
      const memory = m
        ? { ...m, day: todayYMD(), runs: 0, done: 0, feSent: 0, hints: [], tried: (m.tried ?? []).filter((t) => t.startsWith(FULLENRICH_TAG)) }
        : null;
      return writeState(row.agent, { memory, status: "idle", message: "Prêt : prospects vidés", next_at: null, locked_until: null });
    }),
  );
}

/** Note le passage de n8n (l'app sait alors qu'elle n'a pas à prendre le relais). */
export async function markTrigger(trigger: string) {
  await upsert("app_state", [{ key: `trigger:${trigger}`, value: { at: new Date().toISOString() }, updated_at: new Date().toISOString() }], "key");
}

export async function runAgent(agent: EngineAgent, { force = false }: { force?: boolean } = {}): Promise<RunResult> {
  await ensureRows();
  const data = await loadData();
  if (!data) return { agent, ran: false, status: "blocked", message: "Base vide : ouvre l'app une fois pour y envoyer tes données." };

  const row = (await readStates()).find((r) => r.agent === agent);
  const m = currentMemory(row, agent);
  const now = Date.now();
  const lockedUntil = row?.locked_until ? Date.parse(row.locked_until) : 0;
  if (lockedUntil > now) return { agent, ran: false, status: "working", message: row?.message || "Déjà au travail" };

  const c = check(agent, data, m, force);
  if (!c.work) {
    if (row?.status !== c.status || row?.message !== c.message) {
      // Une erreur récente reste affichée jusqu'à la fin de sa pause
      const keepError = row?.status === "error" && row.next_at && Date.parse(row.next_at) > now && c.status === "idle";
      if (!keepError) await writeState(agent, { status: c.status, message: c.message, memory: m });
    }
    return { agent, ran: false, status: c.status, message: c.message };
  }
  if (!force && row?.next_at && Date.parse(row.next_at) > now) {
    return { agent, ran: false, status: row.status, message: row.message };
  }

  // Verrou : un seul passage à la fois par agent (n8n + app + autre appareil)
  const nowIso = new Date(now).toISOString();
  const claimed = await patch<StateRow>(
    "engine_state",
    `agent=eq.${agent}&or=(locked_until.is.null,locked_until.lt.${encodeURIComponent(nowIso)})`,
    { locked_until: new Date(now + LOCK_MS).toISOString(), status: "working", message: "Au travail…", memory: m, updated_at: nowIso },
  );
  if (!claimed.length) return { agent, ran: false, status: "working", message: "Déjà au travail" };

  try {
    const { text, created } = await perform(agent, data, m, () => writeState(agent, { memory: m }), force);
    if (text) await log(agent, text, "success");
    await writeState(agent, {
      status: "idle",
      message: text || "À jour",
      memory: m,
      last_run: new Date().toISOString(),
      next_at: new Date(Date.now() + COOLDOWN[agent]).toISOString(),
      locked_until: null,
    });
    return { agent, ran: true, status: "idle", message: text || "À jour", created };
  } catch (e) {
    const msg = redactKeys(e instanceof Error && !/^[A-Z]\w+Error$/.test(e.name) ? e.message : apiErrorMessage(e));
    console.error("engine", agent, redactKeys(e instanceof Error ? `${e.name}: ${e.message}` : String(e)));
    await log(agent, msg, "error").catch(() => null);
    await writeState(agent, {
      status: "error",
      message: msg,
      memory: m,
      last_run: new Date().toISOString(),
      next_at: new Date(Date.now() + ERROR_BACKOFF).toISOString(),
      locked_until: null,
    }).catch(() => null);
    return { agent, ran: false, status: "error", message: msg };
  }
}

export type EngineSnapshot = {
  workers: Record<EngineAgent, { status: EngineStatus; message: string; lastRun: string | null; nextAt: string | null }>;
  log: { id: string; at: string; agent: AgentKey; text: string; tone: "info" | "success" | "error" }[];
  n8n_last_seen: string | null;
};

export async function engineSnapshot(): Promise<EngineSnapshot> {
  const [rows, log, kv] = await Promise.all([
    readStates(),
    selectAll<EngineSnapshot["log"][number]>("agent_log", "select=id,at,agent,text,tone&order=at.desc&limit=60"),
    selectAll<{ key: string; value: { at?: string } }>("app_state", "select=key,value&key=eq.trigger:n8n"),
  ]);
  const now = Date.now();
  const workers = Object.fromEntries(
    ENGINE_AGENTS.map((a) => {
      const r = rows.find((x) => x.agent === a);
      const stale = r?.status === "working" && (!r.locked_until || Date.parse(r.locked_until) < now);
      return [
        a,
        {
          status: (stale ? "idle" : (r?.status ?? "idle")) as EngineStatus,
          message: stale ? "En attente" : (r?.message ?? "En attente"),
          lastRun: r?.last_run ?? null,
          nextAt: r?.next_at ?? null,
        },
      ];
    }),
  ) as EngineSnapshot["workers"];
  return { workers, log, n8n_last_seen: kv[0]?.value?.at ?? null };
}

/** Garde le journal léger (30 jours). */
export async function pruneLog() {
  const limit = new Date(Date.now() - 30 * 86_400_000).toISOString();
  await removeWhere("agent_log", `at=lt.${encodeURIComponent(limit)}`);
}
