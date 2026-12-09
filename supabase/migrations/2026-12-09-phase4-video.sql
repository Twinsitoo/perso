-- Phase 4 : lien de la vidéo démo (Loom…) par prospect, repris dans l'email de suivi.
alter table prospects add column if not exists video_url text;
notify pgrst, 'reload schema';
