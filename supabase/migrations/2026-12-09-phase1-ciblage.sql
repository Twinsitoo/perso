-- Phase 1 : fiches prospects et ciblage.
-- À exécuter UNE fois dans Supabase → SQL Editor → New query → coller → Run.
-- Sans danger : n'ajoute que des colonnes, ne modifie ni ne supprime aucune donnée.
alter table prospects add column if not exists address text;
alter table prospects add column if not exists mobile_perso boolean;
alter table prospects add column if not exists legal_form text;
alter table prospects add column if not exists google_rating double precision;
alter table prospects add column if not exists google_reviews integer;
alter table prospects add column if not exists google_place_id text;
alter table prospects add column if not exists establishments integer;
alter table prospects add column if not exists headcount text;
alter table prospects add column if not exists revenue double precision;
alter table prospects add column if not exists call_status text;
alter table prospects add column if not exists call_attempts integer;
-- Supabase recharge son cache de schéma pour voir les nouvelles colonnes tout de suite
notify pgrst, 'reload schema';
