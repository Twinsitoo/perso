import { cn } from "@/lib/utils";

const GRADIENTS = [
  "from-orange-400 to-rose-500",
  "from-amber-300 to-orange-500",
  "from-violet-400 to-fuchsia-500",
  "from-sky-400 to-indigo-500",
  "from-emerald-400 to-teal-500",
  "from-rose-400 to-pink-500",
  "from-yellow-300 to-amber-500",
  "from-cyan-400 to-sky-500",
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
        "grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br text-[12px] font-bold text-white shadow-sm",
        GRADIENTS[hash(name) % GRADIENTS.length],
        className,
      )}
      aria-hidden
    >
      {initials(name)}
    </span>
  );
}
