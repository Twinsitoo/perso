"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Phone } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TEST_RESULTS, isTestTime, testHook, testSlotOf, type TestResult } from "@/lib/core/test-call";
import { isoToParisLocal, parisLocalToISO } from "@/lib/format";
import { logTest } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { Prospect } from "@/types/database";

/**
 * Test appel : Rony appelle comme un client lambda, puis note le résultat d'un clic (ou touches 1 à 4).
 * Date et heure préremplies à maintenant, modifiables si le test a été fait plus tôt.
 */
export function TestCallDialog({ prospect, open, onOpenChange }: { prospect: Prospect; open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* contenu monté à chaque ouverture : date et heure repartent de maintenant */}
      {open && <TestCallBody prospect={prospect} onDone={() => onOpenChange(false)} />}
    </Dialog>
  );
}

function TestCallBody({ prospect: p, onDone }: { prospect: Prospect; onDone: () => void }) {
  const [when, setWhen] = useState(() => isoToParisLocal(new Date().toISOString()));
  const [note, setNote] = useState("");
  const slot = testSlotOf(p);
  const goodTime = isTestTime(p);

  function save(result: TestResult) {
    const at = parisLocalToISO(when) ?? new Date().toISOString();
    logTest(p.id, result, { at, note });
    const r = TEST_RESULTS.find((x) => x.key === result)!;
    const hook = testHook(p, { at, result, failed: r.failed, note: null });
    toast.success(r.failed ? "Test raté noté : accroche prête et score en hausse" : "Test noté : ils décrochent");
    if (hook) void navigator.clipboard?.writeText(hook).catch(() => {});
    onDone();
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      const r = TEST_RESULTS.find((x) => x.shortcut === e.key);
      if (r) {
        e.preventDefault();
        save(r.key);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Test appel · {p.company}</DialogTitle>
          <DialogDescription>
            Appelle comme un client lambda et note si quelqu&apos;un décroche.
            {slot && (
              <span className={cn("mt-1 block", goodTime ? "text-emerald-500" : "text-muted-foreground")}>
                Créneau conseillé : {slot.label}
                {goodTime ? " · c'est le moment" : ""}
              </span>
            )}
          </DialogDescription>
        </DialogHeader>

        {p.phone && (
          <a
            href={`tel:${p.phone.replace(/[^\d+]/g, "")}`}
            className="flex items-center justify-between rounded-md bg-primary px-3.5 py-2.5 text-primary-foreground hover:bg-primary/90"
          >
            <span className="font-mono text-[16px] font-medium tracking-wide tabular-nums">{p.phone}</span>
            <Phone className="size-4" />
          </a>
        )}

        <div className="grid grid-cols-2 gap-2">
          {TEST_RESULTS.map((r) => (
            <button
              key={r.key}
              type="button"
              onClick={() => save(r.key)}
              className={cn(
                "flex items-center justify-between rounded-md border px-3 py-2.5 text-left text-[13px] font-medium transition-colors",
                r.failed ? "hover:border-primary/50 hover:bg-primary/10" : "hover:bg-muted",
              )}
            >
              {r.label}
              <kbd className="rounded border px-1.5 text-[10px] text-muted-foreground">{r.shortcut}</kbd>
            </button>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="test-when">Date et heure du test</Label>
            <Input id="test-when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="test-note">Détail (facultatif)</Label>
            <Input id="test-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="12 sonneries, musique d'attente…" />
          </div>
        </div>
      </DialogContent>
  );
}
