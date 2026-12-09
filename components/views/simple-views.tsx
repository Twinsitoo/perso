"use client";

import Link from "next/link";
import { CalendarCheck, CalendarDays, Columns3, Plus, Radar, Settings2, Trophy, Users, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { runAgendaAgent } from "@/lib/store";
import { PageHeader } from "@/components/layout/page-header";
import { WithData } from "@/components/layout/app-shell";
import { AgendaView } from "@/components/agenda/agenda-view";
import { AgentView } from "@/components/agent/agent-view";
import { EmailsView } from "@/components/agent/emails-view";
import { CallList } from "@/components/agent/call-list";
import { TestNowPanel } from "@/components/prospects/test-now-panel";
import { AgentsView } from "@/components/agent/agents-view";
import { PlacesImport } from "@/components/prospects/places-import";
import { KanbanBoard } from "@/components/pipeline/kanban-board";
import { ProspectForm } from "@/components/prospects/prospect-form";
import { ProspectsTable } from "@/components/prospects/prospects-table";
import { CloudCard } from "@/components/settings/cloud-card";
import { AgentSettingsCard, CallScriptsCard, DemoDataCard, BackupCard, DoNotCallCard, GoalsForm, ScoringCard, SourcesEditor, StagesEditor } from "@/components/settings/settings-forms";
import { formatEUR } from "@/lib/format";

export function PipelineView() {
  return (
    <WithData>
      {({ settings, prospects }) => {
        const openKeys = new Set(settings.stages.filter((s) => s.type === "open").map((s) => s.key));
        const open = prospects.filter((p) => openKeys.has(p.stage));
        const potential = open.reduce((s, p) => s + p.estimated_amount, 0);
        const wonKey = settings.stages.find((s) => s.type === "won")?.key;
        const won = prospects.filter((p) => p.stage === wonKey);
        const weighted = open.length ? potential / open.length : 0;
        return (
          <div className="space-y-6">
            <PageHeader
              icon={Columns3}
              eyebrow="Ventes"
              title="Pipeline"
              description="Glisse les cartes d'une étape à l'autre. Les relances en retard sont en rouge."
              actions={
                <Link href="/prospects/nouveau" className={buttonVariants({ variant: "brand" })}>
                  <Plus />
                  Nouveau prospect
                </Link>
              }
            />
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <MiniStat icon={Users} tone="bg-primary/10 text-primary" label="Opportunités en cours" value={String(open.length)} />
              <MiniStat icon={Wallet} tone="bg-primary/10 text-primary" label="CA potentiel" value={formatEUR(potential)} />
              <MiniStat icon={Columns3} tone="bg-primary/10 text-primary" label="Panier moyen en cours" value={formatEUR(weighted)} />
              <MiniStat icon={Trophy} tone="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" label="Signés au total" value={`${won.length} · ${formatEUR(won.reduce((s, p) => s + p.estimated_amount, 0))}`} />
            </div>
            <KanbanBoard prospects={prospects} stages={settings.stages} />
          </div>
        );
      }}
    </WithData>
  );
}

export function ProspectsView() {
  return (
    <WithData>
      {(data) => (
        <div className="space-y-6">
          <PageHeader
            icon={Users}
            eyebrow="Ventes"
            title="Prospects"
            description={`${data.prospects.length} entreprise${data.prospects.length > 1 ? "s" : ""} dans ton fichier. Appelle, filtre, exporte.`}
            actions={
              <Link href="/recherche" className={buttonVariants({ variant: "brand" })}>
                <Radar />
                Trouver des entreprises avec Scout
              </Link>
            }
          />
          <TestNowPanel data={data} />
          <CallList data={data} />
          <ProspectsTable prospects={data.prospects} settings={data.settings} />
        </div>
      )}
    </WithData>
  );
}

export function NewProspectView() {
  return (
    <WithData>
      {({ settings }) => (
        <div className="space-y-6">
          <PageHeader title="Nouveau prospect" description="Ajoute une entreprise à ton pipeline." />
          <ProspectForm settings={settings} />
        </div>
      )}
    </WithData>
  );
}

export function EditProspectView({ id }: { id: string }) {
  return (
    <WithData>
      {({ settings, prospects }) => {
        const prospect = prospects.find((p) => p.id === id);
        if (!prospect) return <NotFoundProspect />;
        return (
          <div className="space-y-6">
            <PageHeader title={`Modifier · ${prospect.company}`} />
            <ProspectForm key={prospect.updated_at} prospect={prospect} settings={settings} />
          </div>
        );
      }}
    </WithData>
  );
}

export function NotFoundProspect() {
  return (
    <div className="grid place-items-center gap-3 py-24 text-center">
      <p className="text-lg font-medium">Prospect introuvable</p>
      <p className="text-sm text-muted-foreground">Il a peut-être été supprimé.</p>
      <Link href="/prospects" className={buttonVariants({ variant: "outline" })}>
        Retour aux prospects
      </Link>
    </div>
  );
}

export function AgendaPageView() {
  return (
    <WithData>
      {({ settings, prospects }) => (
        <div className="space-y-6">
          <PageHeader
            icon={CalendarDays}
            eyebrow="Ventes"
            title="Agenda"
            description="Tes relances et tes calls, mois par mois. Les retards sont en rouge. Chrono programme les relances automatiquement."
            actions={<AgendaAgentButton />}
          />
          <AgendaView prospects={prospects} stages={settings.stages} />
        </div>
      )}
    </WithData>
  );
}

export function SettingsView() {
  return (
    <WithData>
      {({ settings, prospects }) => {
        const counts: Record<string, number> = {};
        for (const p of prospects) counts[p.stage] = (counts[p.stage] ?? 0) + 1;
        const demoCount = prospects.filter((p) => p.is_demo).length;
        const version = settings.updated_at;
        return (
          <div className="space-y-6">
            <PageHeader icon={Settings2} title="Paramètres" description="Personnalise ton pipeline, tes objectifs et ton équipe d'agents." />
            <div className="grid gap-6 xl:grid-cols-2">
              <div className="space-y-6">
                <StagesEditor key={`stages-${version}`} initial={settings.stages} counts={counts} />
                <CloudCard />
                <BackupCard total={prospects.length} />
              </div>
              <div className="space-y-6">
                <GoalsForm key={`goals-${version}`} settings={settings} />
                <ScoringCard key={`score-${version}`} settings={settings} />
                <CallScriptsCard key={`scripts-${version}`} settings={settings} />
                <DoNotCallCard settings={settings} />
                <AgentSettingsCard key={`agent-${version}`} settings={settings} />
                <SourcesEditor key={`sources-${version}`} initial={settings.sources} />
                <DemoDataCard demoCount={demoCount} />
              </div>
            </div>
          </div>
        );
      }}
    </WithData>
  );
}

export function AgentPageView() {
  return (
    <WithData>
      {({ settings, prospects }) => (
        <div className="space-y-6">
          <AgentView settings={settings} prospects={prospects} />
          <PlacesImport settings={settings} prospects={prospects} />
        </div>
      )}
    </WithData>
  );
}

export function EmailsPageView() {
  return <WithData>{(data) => <EmailsView data={data} />}</WithData>;
}

function AgendaAgentButton() {
  return (
    <Button
      variant="outline"
      onClick={() => {
        const { scheduled, cleaned } = runAgendaAgent();
        toast.success(
          scheduled || cleaned
            ? `Chrono a mis l'agenda à jour : ${scheduled} relance${scheduled > 1 ? "s" : ""} programmée${scheduled > 1 ? "s" : ""}${cleaned ? `, ${cleaned} nettoyée${cleaned > 1 ? "s" : ""}` : ""}`
            : "L'agenda est déjà à jour",
        );
      }}
    >
      <CalendarCheck />
      Lancer Chrono
    </Button>
  );
}

export function AgentsPageView() {
  return <WithData>{(data) => <AgentsView data={data} />}</WithData>;
}

function MiniStat({ icon: Icon, tone, label, value }: { icon: React.ElementType; tone: string; label: string; value: string }) {
  return (
    <div className=" flex items-center gap-3 rounded-lg border bg-card px-4 py-3">
      <span className={`grid size-10 shrink-0 place-items-center rounded-lg ${tone}`}>
        <Icon className="size-5" />
      </span>
      <div className="min-w-0">
        <p className="truncate text-[11px] font-medium text-muted-foreground">{label}</p>
        <p className="truncate text-base font-semibold tabular-nums">{value}</p>
      </div>
    </div>
  );
}
