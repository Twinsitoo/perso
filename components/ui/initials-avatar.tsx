import { cn } from "@/lib/utils";

const TONES = [
  "bg-blue-500/12 text-blue-700 dark:text-blue-300",
  "bg-slate-500/12 text-slate-700 dark:text-slate-200",
  "bg-blue-400/10 text-blue-800 dark:text-blue-200",
  "bg-zinc-500/12 text-zinc-700 dark:text-zinc-200",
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
