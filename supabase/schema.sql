-- RonyIA : base partagée entre l'app et le moteur n8n.
-- À exécuter une fois dans Supabase → SQL Editor → New query → Run.
-- Seul le serveur de l'app y accède (clé secrète) : RLS activé, aucune règle publique.

create table if not exists prospects (
  id text primary key,
  user_id text not null default 'local',
  company text not null,
  contact_name text,
  job_title text,
  email text,
  phone text,
  linkedin_url text,
  website text,
  city text,
  sector text,
  source text,
  stage text not null,
  estimated_amount double precision not null default 0,
  priority text not null default 'moyenne',
  next_follow_up date,
  next_call_at timestamptz,
  needs text,
  lost_reason text,
  signed_at timestamptz,
  is_demo boolean not null default false,
  siren text,
  video_url text,
  -- Phase 1 : ciblage
  address text,
  mobile_perso boolean,
  legal_form text,
  google_rating double precision,
  google_reviews integer,
  google_place_id text,
  establishments integer,
  headcount text,
  revenue double precision,
  call_status text,
  call_attempts integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists prospects_stage_idx on prospects (stage);
create index if not exists prospects_siren_idx on prospects (siren);

create table if not exists interactions (
  id text primary key,
  user_id text not null default 'local',
  prospect_id text not null,
  type text not null,
  occurred_at timestamptz not null,
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists interactions_prospect_idx on interactions (prospect_id);

create table if not exists drafts (
  id text primary key,
  prospect_id text not null,
  to_email text not null,
  subject text not null,
  body text not null,
  status text not null default 'draft',
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists drafts_prospect_idx on drafts (prospect_id);
create index if not exists drafts_status_idx on drafts (status);

-- Réglages, plan du jour d'Atlas, derniers passages de n8n
create table if not exists app_state (
  key text primary key,
  value jsonb,
  updated_at timestamptz not null default now()
);

-- État de chaque agent côté serveur (verrou, mémoire du jour, prochain passage)
create table if not exists engine_state (
  agent text primary key,
  memory jsonb,
  status text not null default 'idle',
  message text not null default '',
  last_run timestamptz,
  next_at timestamptz,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

-- Journal d'activité des agents (30 jours)
create table if not exists agent_log (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  agent text not null,
  text text not null,
  tone text not null default 'info'
);
create index if not exists agent_log_at_idx on agent_log (at desc);

alter table prospects enable row level security;
alter table interactions enable row level security;
alter table drafts enable row level security;
alter table app_state enable row level security;
alter table engine_state enable row level security;
alter table agent_log enable row level security;

-- Le serveur (clé secrète = rôle service_role) lit et écrit toutes les tables.
-- Les projets Supabase récents ne donnent plus ces droits automatiquement.
grant usage on schema public to service_role;
grant select, insert, update, delete on prospects, interactions, drafts, app_state, engine_state, agent_log to service_role;

-- Phase 3 : journal d'appels inviolable (ajout seul).
-- Une ligne par appel passé en mode session. Toute modification ou suppression est refusée par la base.
create table if not exists call_log (
  id text primary key,
  prospect_id text not null,
  company text not null,
  phone text,
  outcome text not null,
  objection text,
  note text,
  called_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists call_log_prospect_idx on call_log (prospect_id);
create index if not exists call_log_called_idx on call_log (called_at);

create or replace function call_log_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'call_log est en ajout seul : modification et suppression interdites';
end;
$$;

drop trigger if exists call_log_no_update on call_log;
create trigger call_log_no_update before update or delete on call_log
  for each row execute function call_log_append_only();

drop trigger if exists call_log_no_truncate on call_log;
create trigger call_log_no_truncate before truncate on call_log
  for each statement execute function call_log_append_only();

alter table call_log enable row level security;

