"use client";

import { Cloud, CloudOff, Loader2, Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useAutopilot } from "@/lib/agent/autopilot";
import { retrySync, useSync } from "@/lib/sync";
import { cn } from "@/lib/utils";

function ago(iso: string | null) {
  if (!iso) return null;
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  const h = Math.round(min / 60);
  return h < 48 ? `il y a ${h} h` : `il y a ${Math.round(h / 24)} j`;
}

/** État de la base partagée (Supabase) et du moteur n8n. */
export function CloudCard() {
  const sync = useSync();
  const auto = useAutopilot();
  const cloud = sync.mode === "cloud";
  const n8n = auto.n8nAlive;

  return (
    <Card id="cloud" className="scroll-mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Workflow className="size-4 text-primary" />
          Base partagée &amp; n8n
        </CardTitle>
        <CardDescription>
          Avec Supabase et n8n, tes agents travaillent 24 h/24 sur le serveur, même app fermée, et tes données te suivent sur
          tous tes appareils.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-[13px]">
        <Row
          ok={cloud}
          icon={cloud ? Cloud : CloudOff}
          title={sync.mode === "checking" ? "Vérification…" : cloud ? "Base Supabase connectée" : "Données uniquement dans ce navigateur"}
          detail={
            cloud
              ? sync.status === "locked"
                ? "Code d'accès manquant ou faux : renseigne-le dans Équipe d'agents IA."
                : sync.status === "error"
                  ? (sync.error ?? "Synchronisation en échec, nouvel essai automatique.")
                  : `Synchronisé ${ago(sync.lastSync) ?? "…"}`
              : "Ajoute SUPABASE_URL et SUPABASE_SECRET_KEY sur le serveur (README → « Supabase + n8n »)."
          }
          busy={sync.status === "syncing"}
          warn={cloud && (sync.status === "error" || sync.status === "locked")}
        />
        {cloud && (
          <Row
            ok={Boolean(n8n)}
            icon={Workflow}
            title={n8n ? "n8n pilote les agents" : auto.n8nLastSeen ? "n8n silencieux" : "n8n pas encore branché"}
            detail={
              n8n
                ? `Dernier passage ${ago(auto.n8nLastSeen)}.`
                : `${auto.n8nLastSeen ? `Dernier passage ${ago(auto.n8nLastSeen)}. ` : ""}En attendant, l'app ouverte fait tourner les agents sur le serveur. Importe n8n/ronyia-moteur.json dans n8n pour le 24 h/24.`
            }
            warn={!n8n}
          />
        )}
        {cloud && (sync.status === "error" || sync.status === "locked") && (
          <Button variant="outline" size="sm" onClick={retrySync}>
            Réessayer maintenant
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

function Row({
  ok,
  warn,
  busy,
  icon: Icon,
  title,
  detail,
}: {
  ok: boolean;
  warn?: boolean;
  busy?: boolean;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  detail: string;
}) {
  return (
    <div className="flex items-start gap-3 rounded-xl border bg-background/60 p-3">
      <span
        className={cn(
          "grid size-8 shrink-0 place-items-center rounded-lg",
          warn
            ? "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-200"
            : ok
              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
              : "bg-muted text-muted-foreground",
        )}
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Icon className="size-4" />}
      </span>
      <div className="min-w-0">
        <p className="font-semibold">{title}</p>
        <p className="text-muted-foreground">{detail}</p>
      </div>
    </div>
  );
}
