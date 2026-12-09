"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { verifyManagers } from "@/lib/agent/client";
import { needsCheck } from "@/lib/core/verify";
import { todayYMD } from "@/lib/format";
import { agentSettings, getData } from "@/lib/store";
import type { Prospect } from "@/types/database";

/** Résumé lisible d'une vérification au registre. */
export function verifySummary(r: { ok: number; changed: number; closed: number; unknown: number }) {
  return [
    r.ok ? `${r.ok} gérant${r.ok > 1 ? "s" : ""} confirmé${r.ok > 1 ? "s" : ""}` : "",
    r.changed ? `${r.changed} gérant${r.changed > 1 ? "s" : ""} changé${r.changed > 1 ? "s" : ""} (fiche corrigée)` : "",
    r.closed ? `${r.closed} entreprise${r.closed > 1 ? "s" : ""} fermée${r.closed > 1 ? "s" : ""}` : "",
    r.unknown ? `${r.unknown} introuvable${r.unknown > 1 ? "s" : ""} au registre` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Vérifie au registre officiel (gratuit) le gérant de fiches qui ne l'ont pas été depuis 30 jours. */
export function VerifyManagersButton({ prospects, label = "Vérifier les gérants", force = false }: { prospects: Prospect[]; label?: string; force?: boolean }) {
  const [progress, setProgress] = useState<number | null>(null);
  const today = todayYMD();
  const todo = force ? prospects : prospects.filter((p) => p.contact_name && needsCheck(p, today));
  if (!todo.length && !force) return null;
  return (
    <Button
      variant="outline"
      disabled={progress !== null}
      title="Compare le nom du gérant avec les dirigeants actuels au registre officiel (gratuit, sans IA)"
      onClick={async () => {
        setProgress(0);
        try {
          const r = await verifyManagers(todo, agentSettings(getData()!.settings), setProgress);
          toast.success(verifySummary(r) || "Rien à vérifier");
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "Registre injoignable, réessaie.");
        } finally {
          setProgress(null);
        }
      }}
    >
      {progress !== null ? <Loader2 className="animate-spin" /> : <ShieldCheck />}
      {progress !== null ? `Vérification… ${progress}/${todo.length}` : `${label}${force ? "" : ` (${todo.length})`}`}
    </Button>
  );
}
