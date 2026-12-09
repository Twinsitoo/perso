"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Ban, Copy, Globe, PhoneOutgoing, Star, TriangleAlert, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { hookFor, scoreOf } from "@/lib/agent/queues";
import { TEST_RESULTS, lastTests, testSlotOf } from "@/lib/core/test-call";
import { formatDateTime } from "@/lib/format";
import { CALL_STATUSES } from "@/lib/core/data";
import { isMicro } from "@/lib/core/score";
import { formatEUR } from "@/lib/format";
import { doNotCall, setCallStatus, type AppData } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { CallStatus, Prospect } from "@/types/database";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-[13px]">
      <span className="text-muted-foreground">{label}</span>
      <span className="truncate text-right font-medium">{children ?? <span className="font-normal text-muted-foreground">—</span>}</span>
    </div>
  );
}

/** Ciblage : score de priorité, offre suggérée, indicateurs de taille, statut d'appel et « ne plus appeler ». */
export function TargetingCard({ data, prospect: p }: { data: AppData; prospect: Prospect }) {
  const [confirm, setConfirm] = useState(false);
  const { score, offer, lines } = scoreOf(data, p);
  const blocked = p.call_status === "ne_plus_appeler";
  const risky = Boolean(p.mobile_perso) || isMicro(p);
  const test = lastTests(data.interactions).get(p.id);
  const hook = hookFor(data, p);
  const slot = testSlotOf(p);

  return (
    <Card>
      <CardHeader className="flex items-start justify-between">
        <CardTitle>Ciblage</CardTitle>
        <span className={cn("rounded border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap", offer === "infra" ? "border-primary/40 text-primary" : "text-muted-foreground")}>
          {offer === "infra" ? "Offre infra" : "Agent seul ~500 €"}
        </span>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-end gap-3">
          <span className="text-4xl leading-none font-semibold tabular-nums">{score}</span>
          <div className="flex-1 space-y-1.5 pb-1">
            <span className="text-[11px] text-muted-foreground">score de priorité / 100</span>
            <div className="h-1 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary" style={{ width: `${score}%` }} />
            </div>
          </div>
        </div>
        <ul className="space-y-1 text-[12px]">
          {lines.map((l) => (
            <li key={l.label} className="flex justify-between gap-2 text-muted-foreground">
              <span>{l.label}</span>
              <span className={cn("tabular-nums", l.points < 0 ? "text-red-500" : "text-foreground")}>{l.points > 0 && l.label !== "Départ" ? `+${l.points}` : l.points}</span>
            </li>
          ))}
        </ul>

        <div className="space-y-2 rounded-md border px-3 py-2.5">
          <p className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[12px]">
            <span className="flex items-center gap-1.5 font-medium">
              <PhoneOutgoing className="size-3.5 text-muted-foreground" />
              Test appel
            </span>
            {test ? (
              <span className={cn("font-medium", test.failed ? "text-primary" : "text-muted-foreground")}>
                {TEST_RESULTS.find((r) => r.key === test.result)?.label} · {formatDateTime(test.at)}
              </span>
            ) : (
              <span className="text-muted-foreground">pas encore fait{slot ? ` · ${slot.label}` : ""}</span>
            )}
          </p>
          {hook?.fromTest && (
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(hook.text);
                toast.success("Accroche copiée");
              }}
              className="group flex w-full items-start gap-2 text-left text-[13px] leading-snug"
              title="Copier l'accroche"
            >
              <span className="flex-1">« {hook.text} »</span>
              <Copy className="mt-0.5 size-3.5 shrink-0 text-muted-foreground group-hover:text-foreground" />
            </button>
          )}
        </div>

        {risky && (
          <div className="flex gap-2.5 rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2.5 text-[12px]">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-500" />
            <p>
              {p.mobile_perso ? "Numéro perso" : "Micro-entreprise / entrepreneur individuel"} : la personne peut être considérée comme un particulier.
              Appel possible, mais présente-toi clairement, parle de son activité pro et respecte tout refus.
            </p>
          </div>
        )}

        <div className="space-y-2 border-t pt-3">
          <Row label="Forme juridique">{p.legal_form}</Row>
          <Row label="Effectif">{p.headcount}</Row>
          <Row label="Établissements">{p.establishments}</Row>
          <Row label="CA">{p.revenue ? formatEUR(p.revenue) : null}</Row>
          <Row label="Google">
            {p.google_rating != null ? (
              <span className="inline-flex items-center gap-1">
                <Star className="size-3" />
                {p.google_rating.toFixed(1)} · {p.google_reviews ?? 0} avis
              </span>
            ) : null}
          </Row>
          <Row label="Site web">
            {p.website ? (
              <span className="inline-flex items-center gap-1">
                <Globe className="size-3" /> oui
              </span>
            ) : (
              "non"
            )}
          </Row>
          <Row label="Décideur">
            {p.contact_name ? (
              <span className="inline-flex items-center gap-1">
                <Users className="size-3" /> {p.contact_name}
              </span>
            ) : null}
          </Row>
          {p.address && <Row label="Adresse">{p.address}</Row>}
        </div>

        <div className="space-y-2 border-t pt-3">
          <label htmlFor="call-status" className="text-[12px] text-muted-foreground">
            Statut d&apos;appel
          </label>
          {blocked ? (
            <p className="flex items-center gap-2 rounded-md border border-red-500/30 px-3 py-2 text-[13px] text-red-500">
              <Ban className="size-4" /> Ne plus appeler (définitif)
            </p>
          ) : (
            <>
              <NativeSelect
                id="call-status"
                value={p.call_status ?? "a_appeler"}
                onChange={(e) => {
                  const v = e.target.value as CallStatus;
                  if (v === "ne_plus_appeler") setConfirm(true);
                  else setCallStatus(p.id, v);
                }}
              >
                {CALL_STATUSES.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.label}
                  </option>
                ))}
              </NativeSelect>
              <Button variant="outline" size="sm" className="w-full text-red-500 hover:text-red-500" onClick={() => setConfirm(true)}>
                <Ban />
                Ne plus appeler
              </Button>
            </>
          )}
        </div>
      </CardContent>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Ne plus jamais contacter {p.company} ?</AlertDialogTitle>
            <AlertDialogDescription>
              Le numéro et le nom passent sur la liste « ne plus appeler ». La fiche sort de toutes les files d&apos;appel et d&apos;email, et elle sera
              refusée si elle revient par un import. C&apos;est définitif.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                doNotCall(p.id, "Demande du prospect");
                toast.success(`${p.company} ne sera plus contacté`);
              }}
            >
              Confirmer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
