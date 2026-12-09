import { cn } from "@/lib/utils";

const TONES = [
  "bg-orange-500/12 text-orange-700 dark:text-orange-300",
  "bg-stone-500/12 text-stone-700 dark:text-stone-200",
  "bg-amber-400/15 text-amber-800 dark:text-amber-200",
  "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
];

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function initials(name: string) {
  const words = name
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 || /\d/.test(w));
  if (!words.length) return name.slice(0, 1).toUpperCase() || "?";
  return (words[0][0] + (words[1]?.[0] ?? "")).toUpperCase();
}

/** Pastille avec les initiales, couleur stable dérivée du nom. */
export function InitialsAvatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-md text-[12px] font-semibold ring-1 ring-foreground/5 ring-inset",
        TONES[hash(name) % TONES.length],
        className,
      )}
      aria-hidden
    >
      {initials(name)}
    </span>
  );
}
