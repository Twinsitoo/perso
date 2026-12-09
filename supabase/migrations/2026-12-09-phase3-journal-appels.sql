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

notify pgrst, 'reload schema';
