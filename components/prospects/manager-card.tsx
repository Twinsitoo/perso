"use client";

import Link from "next/link";
import { Check, ExternalLink, Pencil, Search, ShieldCheck, TriangleAlert, UserRound, X } from "lucide-react";
import { reachOf, searchLinks } from "@/lib/core/reach";
import { managerCheckOf, oldManagerOf } from "@/lib/core/verify";
import { formatDate } from "@/lib/format";
import { VerifyManagersButton } from "./verify-managers";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { managerFacts } from "@/lib/core/manager";
import { standardOf } from "@/lib/core/data";
import { cn } from "@/lib/utils";
import type { Prospect } from "@/types/database";

/** Pastille « Gérant 4/6 » : combien des 6 données du gérant on a. */
export function ManagerBadge({ prospect, className }: { prospect: Prospect; className?: string }) {
  const facts = managerFacts(prospect);
  const have = facts.filter((f) => f.value).length;
  const missing = facts.filter((f) => !f.value).map((f) => f.label.toLowerCase());
  return (
    <span
      title={missing.length ? `Manque : ${missing.join(", ")}` : "Les 6 données du gérant sont là"}
      className={cn(
        "rounded border px-1.5 py-0.5 tabular-nums",
        have === facts.length ? "border-emerald-500/40 text-emerald-500" : have >= 4 ? "text-foreground" : "border-amber-500/40 text-amber-500",
        className,
      )}
    >
      Gérant {have}/{facts.length}
    </span>
  );
}

/** Les 6 données du gérant, pour l'appeler en direct sans passer par le secrétariat. */
export function ManagerFactsList({ prospect, compact = false }: { prospect: Prospect; compact?: boolean }) {
  return (
    <ul className={cn("grid gap-x-4 gap-y-1", compact ? "text-[12px] sm:grid-cols-2" : "text-[13px]")}>
      {managerFacts(prospect).map((f) => (
        <li key={f.key} className="flex min-w-0 items-center gap-2">
          {f.value ? <Check className="size-3.5 shrink-0 text-emerald-500" /> : <X className="size-3.5 shrink-0 text-muted-foreground/60" />}
          <span className="shrink-0 text-muted-foreground">{f.label}</span>
          <span className="ml-auto min-w-0 truncate text-right font-medium" title={f.value ?? undefined}>
            {f.value ? (
              f.href ? (
                <a href={f.href} target={f.href.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className="text-primary hover:underline">
                  {f.value}
                </a>
              ) : (
                f.value
              )
            ) : (
              <span className="font-normal text-muted-foreground">à trouver</span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Où en est la vérification du gérant au registre officiel. */
export function CheckLine({ prospect: p, compact = false }: { prospect: Prospect; compact?: boolean }) {
  const c = managerCheckOf(p);
  const old = oldManagerOf(p);
  const tone =
    c?.status === "ok" ? "text-emerald-600 dark:text-emerald-400" : c?.status === "change" ? "text-amber-600 dark:text-amber-400" : c?.status === "ferme" ? "text-red-500" : "text-muted-foreground";
  const text =
    c?.status === "ok"
      ? `Gérant confirmé au registre le ${formatDate(c.date)}`
      : c?.status === "change"
        ? `Gérant corrigé le ${formatDate(c.date)} : l'ancien n'est plus en poste`
        : c?.status === "ferme"
          ? `Entreprise fermée au registre (${formatDate(c.date)})`
          : c?.status === "inconnu"
            ? "Introuvable au registre : vérifie avant d'appeler"
            : "Gérant pas encore vérifié au registre";
  return (
    <div className={cn("space-y-0.5", compact ? "text-[11px]" : "text-[12px]")}>
      <p className={cn("flex items-center gap-1.5 font-medium", tone)}>
        {c?.status === "ok" ? <ShieldCheck className="size-3.5 shrink-0" /> : <TriangleAlert className="size-3.5 shrink-0" />}
        {text}
      </p>
      {old && <p className="text-muted-foreground">Ancien gérant : {old}</p>}
    </div>
  );
}

export function ManagerCard({ prospect: p }: { prospect: Prospect }) {
  const standard = standardOf(p);
  const r = reachOf(p);
  const dead = !r.phone || !r.manager;
  return (
    <Card>
      <CardHeader className="flex items-start justify-between">
        <CardTitle className="flex items-center gap-2">
          <UserRound className="size-4 text-muted-foreground" />
          Gérant
        </CardTitle>
        <ManagerBadge prospect={p} className="text-[11px] font-medium" />
      </CardHeader>
      <CardContent className="space-y-3">
        {dead && (
          <p className="flex gap-2 rounded-md border border-red-500/30 bg-red-500/5 px-3 py-2 text-[12px]">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-red-500" />
            <span>
              <span className="font-semibold text-red-500">Fiche morte</span> : {[!r.phone && "pas de numéro", !r.manager && "pas de nom du gérant"].filter(Boolean).join(" et ")}.
              Elle ne sort pas dans tes appels tant que ce n&apos;est pas trouvé.
            </span>
          </p>
        )}
        <CheckLine prospect={p} />
        <ManagerFactsList prospect={p} />
        <div className="space-y-1.5 border-t pt-3">
          <p className="flex items-center justify-between gap-2 text-[12px] font-medium">
            <span className="flex items-center gap-1.5">
              <Search className="size-3.5 text-muted-foreground" />
              Trouver le gérant et son numéro
            </span>
            <VerifyManagersButton prospects={[p]} label="Vérifier au registre" force />
            <Link href={`/prospects/${p.id}/modifier`} className="inline-flex items-center gap-1 text-primary hover:underline">
              <Pencil className="size-3" />
              Compléter
            </Link>
          </p>
          <div className="flex flex-wrap gap-1.5">
            {searchLinks(p).map((l) => (
              <a
                key={l.label}
                href={l.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium hover:bg-accent"
              >
                {l.label}
                <ExternalLink className="size-3 opacity-50" />
              </a>
            ))}
          </div>
        </div>
        <p className="text-[11px] text-muted-foreground">
          {standard ? `Standard en secours : ${standard}. ` : ""}Lynx cherche ce qui manque (registre, site, LinkedIn) ; FullEnrich tente le portable pro en dernier recours.
        </p>
      </CardContent>
    </Card>
  );
}
