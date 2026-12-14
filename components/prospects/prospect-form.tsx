"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { PRIORITIES } from "@/lib/constants";
import { CALL_STATUSES } from "@/lib/core/data";
import { isoToParisLocal } from "@/lib/format";
import { getData, saveProspect } from "@/lib/store";
import { blocklistOf, duplicateIndex, isBlocked } from "@/lib/core/dnc";
import { fieldErrors, prospectSchema } from "@/lib/validation";
import { cn } from "@/lib/utils";
import type { Prospect, Settings } from "@/types/database";

function Field({
  label,
  name,
  error,
  className,
  children,
}: {
  label: string;
  name: string;
  error?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={name}>{label}</Label>
      {children}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

export function ProspectForm({ prospect, settings }: { prospect?: Prospect; settings: Settings }) {
  const router = useRouter();
  const [state, setState] = useState<{ error?: string; fieldErrors?: Record<string, string> }>();
  const [pending, setPending] = useState(false);
  const fe = state?.fieldErrors ?? {};
  const p = prospect;
  const sources = p?.source && !settings.sources.includes(p.source) ? [...settings.sources, p.source] : settings.sources;

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        const parsed = prospectSchema.safeParse(Object.fromEntries(new FormData(e.currentTarget)));
        if (!parsed.success) {
          setState({ error: "Certains champs sont à corriger.", fieldErrors: fieldErrors(parsed.error) });
          return;
        }
        const d = getData();
        if (!p && d) {
          if (isBlocked(blocklistOf(d.settings), parsed.data)) {
            setState({ error: "Cette entreprise est sur la liste « ne plus appeler » : création refusée." });
            return;
          }
          if (duplicateIndex(d.prospects).has(parsed.data) && !window.confirm("Une fiche avec ce numéro ou ce nom existe déjà. Créer quand même ?")) return;
        }
        setPending(true);
        const id = saveProspect(parsed.data, p?.id);
        toast.success(p ? "Prospect mis à jour" : "Prospect créé");
        router.push(`/prospects/${id}`);
      }}
    >
      {p && <input type="hidden" name="id" value={p.id} />}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Entreprise &amp; contact</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <Field label="Entreprise *" name="company" error={fe.company} className="sm:col-span-2">
                <Input id="company" name="company" defaultValue={p?.company} required placeholder="Ex : Horizon Immobilier" />
              </Field>
              <Field label="Nom du contact" name="contact_name" error={fe.contact_name}>
                <Input id="contact_name" name="contact_name" defaultValue={p?.contact_name ?? ""} />
              </Field>
              <Field label="Poste" name="job_title" error={fe.job_title}>
                <Input id="job_title" name="job_title" defaultValue={p?.job_title ?? ""} placeholder="Gérant, CEO…" />
              </Field>
              <Field label="Secteur" name="sector" error={fe.sector}>
                <Input id="sector" name="sector" defaultValue={p?.sector ?? ""} placeholder="BTP, Cabinet dentaire, Restaurant, Agences d&apos;intérim" />
              </Field>
              <Field label="Ville" name="city" error={fe.city}>
                <Input id="city" name="city" defaultValue={p?.city ?? ""} />
              </Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Coordonnées</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <Field label="Email" name="email" error={fe.email}>
                <Input id="email" name="email" type="email" defaultValue={p?.email ?? ""} />
              </Field>
              <Field label="Téléphone" name="phone" error={fe.phone}>
                <Input id="phone" name="phone" type="tel" defaultValue={p?.phone ?? ""} />
              </Field>
              <Field label="LinkedIn du gérant" name="linkedin_url" error={fe.linkedin_url}>
                <Input
                  id="linkedin_url"
                  name="linkedin_url"
                  defaultValue={p?.linkedin_url ?? ""}
                  placeholder="linkedin.com/in/…"
                />
              </Field>
              <Field label="Site web" name="website" error={fe.website}>
                <Input id="website" name="website" defaultValue={p?.website ?? ""} placeholder="exemple.fr" />
              </Field>
              <Field label="Lien vidéo démo (Loom)" name="video_url" error={fe.video_url} className="sm:col-span-2">
                <Input id="video_url" name="video_url" defaultValue={p?.video_url ?? ""} placeholder="loom.com/share/…" />
              </Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Ciblage</CardTitle>
              <CardDescription>Sert au score de priorité. Laisse vide ce que tu ne connais pas.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <Field label="Adresse" name="address" error={fe.address} className="sm:col-span-2">
                <Input id="address" name="address" defaultValue={p?.address ?? ""} placeholder="12 rue de la Paix 69002 Lyon" />
              </Field>
              <label className="flex items-center gap-2.5 rounded-md border px-3 py-2.5 text-sm sm:col-span-2">
                <input type="checkbox" name="mobile_perso" defaultChecked={Boolean(p?.mobile_perso)} className="size-4 accent-[var(--primary)]" />
                <span>
                  Le numéro est un <strong className="font-semibold">mobile perso</strong>
                  <span className="block text-xs text-muted-foreground">Zone à risque : la personne peut être considérée comme un particulier.</span>
                </span>
              </label>
              <Field label="Forme juridique" name="legal_form" error={fe.legal_form}>
                <Input id="legal_form" name="legal_form" list="legal-forms" defaultValue={p?.legal_form ?? ""} placeholder="SAS, SARL, Entrepreneur individuel…" />
                <datalist id="legal-forms">
                  {["SAS", "SASU", "SARL", "EURL", "SA", "SELARL", "SELAS", "SCM", "Entrepreneur individuel", "Micro-entreprise"].map((x) => (
                    <option key={x} value={x} />
                  ))}
                </datalist>
              </Field>
              <Field label="Effectif" name="headcount" error={fe.headcount}>
                <Input id="headcount" name="headcount" defaultValue={p?.headcount ?? ""} placeholder="10-19 salariés" />
              </Field>
              <Field label="Établissements" name="establishments" error={fe.establishments}>
                <Input id="establishments" name="establishments" inputMode="numeric" defaultValue={p?.establishments ?? ""} placeholder="1" />
              </Field>
              <Field label="Chiffre d'affaires (€)" name="revenue" error={fe.revenue}>
                <Input id="revenue" name="revenue" inputMode="decimal" defaultValue={p?.revenue ?? ""} placeholder="850000" />
              </Field>
              <Field label="Note Google" name="google_rating" error={fe.google_rating}>
                <Input id="google_rating" name="google_rating" inputMode="decimal" defaultValue={p?.google_rating ?? ""} placeholder="4.6" />
              </Field>
              <Field label="Nombre d'avis Google" name="google_reviews" error={fe.google_reviews}>
                <Input id="google_reviews" name="google_reviews" inputMode="numeric" defaultValue={p?.google_reviews ?? ""} placeholder="240" />
              </Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Besoins</CardTitle>
              <CardDescription>Automatisations envisagées, contexte, outils utilisés…</CardDescription>
            </CardHeader>
            <CardContent>
              <Textarea
                id="needs"
                name="needs"
                rows={6}
                defaultValue={p?.needs ?? ""}
                placeholder="Ex : relances automatiques des leads via n8n, agent IA de prise de RDV…"
              />
            </CardContent>
          </Card>
        </div>

        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Suivi commercial</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <Field label="Étape" name="stage" error={fe.stage}>
              <NativeSelect id="stage" name="stage" defaultValue={p?.stage ?? settings.stages[0]?.key}>
                {settings.stages.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Statut d'appel" name="call_status" error={fe.call_status}>
              <NativeSelect id="call_status" name="call_status" defaultValue={p?.call_status ?? "a_appeler"}>
                {CALL_STATUSES.filter((x) => x.key !== "ne_plus_appeler" || p?.call_status === "ne_plus_appeler").map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Priorité" name="priority" error={fe.priority}>
              <NativeSelect id="priority" name="priority" defaultValue={p?.priority ?? "moyenne"}>
                {PRIORITIES.map((x) => (
                  <option key={x.value} value={x.value}>
                    {x.label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Source" name="source" error={fe.source}>
              <NativeSelect id="source" name="source" defaultValue={p?.source ?? ""}>
                <option value="">—</option>
                {sources.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Montant estimé (€ HT)" name="estimated_amount" error={fe.estimated_amount}>
              <Input
                id="estimated_amount"
                name="estimated_amount"
                inputMode="decimal"
                defaultValue={p ? String(p.estimated_amount) : ""}
                placeholder="5000"
              />
            </Field>
            <Field label="Prochaine relance" name="next_follow_up" error={fe.next_follow_up}>
              <Input id="next_follow_up" name="next_follow_up" type="date" defaultValue={p?.next_follow_up ?? ""} />
            </Field>
            <Field label="Call / démo prévu" name="next_call_at" error={fe.next_call_at}>
              <Input
                id="next_call_at"
                name="next_call_at"
                type="datetime-local"
                defaultValue={isoToParisLocal(p?.next_call_at)}
              />
            </Field>
          </CardContent>
        </Card>
      </div>

      {state?.error && (
        <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{state.error}</p>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Link href={p ? `/prospects/${p.id}` : "/prospects"} className={buttonVariants({ variant: "outline", size: "lg" })}>
          Annuler
        </Link>
        <Button type="submit" size="lg" disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}
          {p ? "Enregistrer" : "Créer le prospect"}
        </Button>
      </div>
    </form>
  );
}
