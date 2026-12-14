"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Loader2, MapPin, Plus, Search, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { useAgentStatus } from "@/components/agent/use-agent-status";
import { searchPlaces } from "@/lib/agent/client";
import { SECTORS } from "@/lib/agent/sectors";
import { blocklistOf, duplicateIndex, isBlocked } from "@/lib/core/dnc";
import { agentSettings, type PlaceResult } from "@/lib/core/data";
import { SECTOR_SHORT, TARGET_SECTORS, type TargetSector } from "@/lib/core/score";
import { addPlaces } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { Prospect, Settings } from "@/types/database";

/** Import de leads depuis Google Maps (API officielle Places) : secteur + ville → établissements avec téléphone, note et avis. */
export function PlacesImport({ settings, prospects }: { settings: Settings; prospects: Prospect[] }) {
  const status = useAgentStatus();
  const [sector, setSector] = useState<TargetSector>("btp");
  const [city, setCity] = useState("");
  const [keyword, setKeyword] = useState("");
  const [results, setResults] = useState<PlaceResult[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const known = useMemo(() => {
    const dupes = duplicateIndex(prospects);
    const blocked = blocklistOf(settings);
    return (pl: PlaceResult) => {
      const x = { phone: pl.phone, company: pl.name, address: pl.address, city: pl.city, google_place_id: pl.place_id };
      return isBlocked(blocked, x) ? "ne plus appeler" : dupes.has(x) ? "déjà dans ta liste" : null;
    };
  }, [prospects, settings]);

  async function run(page: string | null) {
    if (!city.trim()) return toast.error("Indique une ville.");
    setBusy(true);
    try {
      const res = await searchPlaces({ sector, city, keyword: keyword || undefined, page }, agentSettings(settings));
      const list = page ? [...results, ...res.places] : res.places;
      setResults(list);
      setNext(res.next);
      // pré-coche les nouveaux établissements qui ont un numéro
      setPicked((prev) => {
        const s = page ? new Set(prev) : new Set<string>();
        for (const pl of res.places) if (pl.phone && !known(pl)) s.add(pl.place_id);
        return s;
      });
      if (!res.places.length) toast("Aucun établissement trouvé.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Recherche impossible.");
    } finally {
      setBusy(false);
    }
  }

  function add() {
    const chosen = results.filter((r) => picked.has(r.place_id));
    const label = SECTORS.find((s) => s.key === sector)?.label ?? SECTOR_SHORT[sector];
    const r = addPlaces(chosen, label);
    if (r.ok) {
      toast.success(`${r.value.count} prospect${r.value.count > 1 ? "s" : ""} ajouté${r.value.count > 1 ? "s" : ""}${r.value.skipped ? ` · ${r.value.skipped} ignoré${r.value.skipped > 1 ? "s" : ""} (doublon ou « ne plus appeler »)` : ""}`);
      setPicked(new Set());
    }
  }

  const disabled = status !== null && !status.places;

  return (
    <section className="rounded-lg border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5">
        <div>
          <p className="flex items-center gap-2 text-[14px] font-semibold">
            <MapPin className="size-4 text-muted-foreground" strokeWidth={1.75} />
            Importer depuis Google Maps
          </p>
          <p className="text-[12px] text-muted-foreground">Établissements d&apos;un secteur dans une ville : numéro, site, note et nombre d&apos;avis. Doublons et « ne plus appeler » écartés.</p>
        </div>
      </div>

      {disabled ? (
        <p className="px-5 py-4 text-[13px] text-muted-foreground">
          Ajoute la variable <code className="font-semibold text-foreground">GOOGLE_PLACES_API_KEY</code> sur Vercel (Google Cloud → API « Places API (New) ») pour activer l&apos;import.
        </p>
      ) : (
        <form
          className="flex flex-wrap items-end gap-3 px-5 py-4"
          onSubmit={(e) => {
            e.preventDefault();
            void run(null);
          }}
        >
          <div className="space-y-1.5">
            <span className="text-[11px] font-medium text-muted-foreground">Secteur</span>
            <div className="flex rounded-md border p-0.5">
              {TARGET_SECTORS.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setSector(k)}
                  className={cn("rounded-[5px] px-3 py-1.5 text-[13px] font-medium transition-colors", sector === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
                >
                  {SECTOR_SHORT[k]}
                </button>
              ))}
            </div>
          </div>
          <label className="min-w-44 flex-1 space-y-1.5">
            <span className="text-[11px] font-medium text-muted-foreground">Ville</span>
            <Input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Lyon, Bordeaux, 75011…" />
          </label>
          <label className="min-w-44 flex-1 space-y-1.5">
            <span className="text-[11px] font-medium text-muted-foreground">Mot-clé (facultatif)</span>
            <Input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder={sector === "btp" ? "plombier, maçonnerie…" : sector === "dentaire" ? "centre dentaire…" : sector === "interim" ? "intérim BTP, intérim logistique…" : sector === "auto" ? "carrosserie, garage…" : sector === "vo" ? "voitures d'occasion, négoce auto…" : "pizzeria, brasserie…"} />
          </label>
          <Button type="submit" disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <Search />}
            Chercher
          </Button>
        </form>
      )}

      {results.length > 0 && (
        <>
          <div className="flex items-center justify-between gap-3 border-t px-5 py-2.5 text-[12px] text-muted-foreground">
            <span>
              {results.length} établissement{results.length > 1 ? "s" : ""} · {picked.size} coché{picked.size > 1 ? "s" : ""}
            </span>
            <div className="flex gap-2">
              {next && (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(next)}>
                  Page suivante
                </Button>
              )}
              <Button size="sm" disabled={!picked.size} onClick={add}>
                <Plus />
                Ajouter {picked.size || ""}
              </Button>
            </div>
          </div>
          <ul className="max-h-[420px] divide-y overflow-y-auto border-t">
            {results.map((pl) => {
              const flag = known(pl);
              return (
                <li key={pl.place_id} className={cn("grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-5 py-2.5", flag && "opacity-50")}>
                  <Checkbox
                    checked={picked.has(pl.place_id)}
                    disabled={Boolean(flag)}
                    onCheckedChange={(v) =>
                      setPicked((prev) => {
                        const s = new Set(prev);
                        if (v) s.add(pl.place_id);
                        else s.delete(pl.place_id);
                        return s;
                      })
                    }
                    aria-label={`Choisir ${pl.name}`}
                  />
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium">{pl.name}</p>
                    <p className="truncate text-[12px] text-muted-foreground">{pl.address ?? pl.city}</p>
                  </div>
                  <div className="flex items-center gap-4 text-[12px] text-muted-foreground">
                    {flag ? (
                      <span>{flag}</span>
                    ) : (
                      <>
                        {pl.rating != null && (
                          <span className="flex items-center gap-1 tabular-nums">
                            <Star className="size-3" />
                            {pl.rating.toFixed(1)} · {pl.reviews ?? 0} avis
                          </span>
                        )}
                        <span className={cn("w-32 text-right font-mono tabular-nums", !pl.phone && "text-amber-500")}>{pl.phone ?? "sans numéro"}</span>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
