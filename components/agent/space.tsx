"use client";

import { useId, useMemo } from "react";
import type { AgentKey } from "@/lib/agent/types";
import { cn } from "@/lib/utils";

/* ============================================================
 * L'espace des agents : un soleil (Atlas) et une planète par agent.
 * Tout est en SVG ; `animate={false}` fige tout (réduction des animations).
 * ============================================================ */

type Feature =
  | { kind: "ellipse"; x: number; y: number; rx: number; ry: number; fill: string; opacity?: number; rotate?: number }
  | { kind: "band"; y: number; h: number; fill: string; opacity?: number; wave?: number };

type PlanetSpec = {
  light: string;
  base: string;
  dark: string;
  glow: string;
  features: Feature[];
  /** Secondes pour un tour complet de la surface. */
  spin: number;
  ring?: { color: string; tilt: number };
  moon?: { color: string; tilt: number; dur: number };
  /** Taille relative (1 = normale). */
  scale: number;
};

/* Les « features » vivent sur une bande de 160 de large (x de -80 à 80), répétée pour la rotation. */
export const PLANETS: Record<Exclude<AgentKey, "chef">, PlanetSpec> = {
  // Scout : géante gazeuse violette, anneaux
  prospection: {
    light: "#ddd6fe",
    base: "#8b5cf6",
    dark: "#3b0764",
    glow: "#a78bfa",
    spin: 38,
    scale: 1.12,
    ring: { color: "#c4b5fd", tilt: -16 },
    features: [
      { kind: "band", y: -30, h: 7, fill: "#c4b5fd", opacity: 0.55, wave: 2 },
      { kind: "band", y: -16, h: 9, fill: "#6d28d9", opacity: 0.6, wave: 3 },
      { kind: "band", y: -2, h: 6, fill: "#ede9fe", opacity: 0.45, wave: 2 },
      { kind: "band", y: 9, h: 10, fill: "#5b21b6", opacity: 0.55, wave: 3 },
      { kind: "band", y: 24, h: 6, fill: "#c4b5fd", opacity: 0.4, wave: 2 },
      { kind: "ellipse", x: 22, y: 12, rx: 9, ry: 5, fill: "#f5d0fe", opacity: 0.8 },
      { kind: "ellipse", x: 22, y: 12, rx: 4, ry: 2.2, fill: "#a21caf", opacity: 0.7 },
      { kind: "ellipse", x: -46, y: -14, rx: 6, ry: 3, fill: "#ede9fe", opacity: 0.5 },
    ],
  },
  // Lynx : planète de glace, nuages blancs, une lune
  coordonnees: {
    light: "#e0f2fe",
    base: "#38bdf8",
    dark: "#0c4a6e",
    glow: "#7dd3fc",
    spin: 46,
    scale: 0.92,
    moon: { color: "#cbd5e1", tilt: -12, dur: 14 },
    features: [
      { kind: "ellipse", x: 0, y: -36, rx: 40, ry: 8, fill: "#f0f9ff", opacity: 0.85 },
      { kind: "ellipse", x: -30, y: -6, rx: 18, ry: 4, fill: "#f0f9ff", opacity: 0.7, rotate: -8 },
      { kind: "ellipse", x: 18, y: 6, rx: 22, ry: 4.5, fill: "#f0f9ff", opacity: 0.6, rotate: 6 },
      { kind: "ellipse", x: 50, y: -16, rx: 14, ry: 3.5, fill: "#f0f9ff", opacity: 0.55 },
      { kind: "ellipse", x: -60, y: 20, rx: 16, ry: 4, fill: "#e0f2fe", opacity: 0.6 },
      { kind: "ellipse", x: 40, y: 24, rx: 10, ry: 6, fill: "#0369a1", opacity: 0.45 },
      { kind: "ellipse", x: 0, y: 37, rx: 40, ry: 6, fill: "#f0f9ff", opacity: 0.75 },
    ],
  },
  // Plume : planète rose aux nuages de soie
  emails: {
    light: "#ffe4e6",
    base: "#f43f5e",
    dark: "#4c0519",
    glow: "#fda4af",
    spin: 34,
    scale: 0.98,
    features: [
      { kind: "band", y: -24, h: 8, fill: "#fecdd3", opacity: 0.55, wave: 4 },
      { kind: "band", y: -8, h: 5, fill: "#be123c", opacity: 0.5, wave: 3 },
      { kind: "band", y: 4, h: 9, fill: "#fda4af", opacity: 0.55, wave: 4 },
      { kind: "band", y: 20, h: 6, fill: "#9f1239", opacity: 0.45, wave: 3 },
      { kind: "ellipse", x: -20, y: -12, rx: 12, ry: 3, fill: "#fff1f2", opacity: 0.7, rotate: -6 },
      { kind: "ellipse", x: 36, y: 14, rx: 10, ry: 2.6, fill: "#fff1f2", opacity: 0.6, rotate: 4 },
    ],
  },
  // Chrono : planète océan, continents verts, une lune
  agenda: {
    light: "#d1fae5",
    base: "#10b981",
    dark: "#022c22",
    glow: "#6ee7b7",
    spin: 52,
    scale: 1,
    moon: { color: "#e2e8f0", tilt: 14, dur: 18 },
    features: [
      { kind: "ellipse", x: -40, y: -10, rx: 16, ry: 12, fill: "#065f46", opacity: 0.75, rotate: 20 },
      { kind: "ellipse", x: -28, y: 10, rx: 9, ry: 7, fill: "#047857", opacity: 0.7 },
      { kind: "ellipse", x: 20, y: -18, rx: 13, ry: 8, fill: "#065f46", opacity: 0.7, rotate: -15 },
      { kind: "ellipse", x: 30, y: 16, rx: 18, ry: 10, fill: "#064e3b", opacity: 0.65, rotate: 10 },
      { kind: "ellipse", x: 64, y: -2, rx: 8, ry: 6, fill: "#047857", opacity: 0.7 },
      { kind: "ellipse", x: -6, y: 28, rx: 22, ry: 3, fill: "#ecfdf5", opacity: 0.5 },
      { kind: "ellipse", x: 0, y: -32, rx: 26, ry: 3, fill: "#ecfdf5", opacity: 0.45 },
    ],
  },
  // Toi : la planète dorée, ta maison, avec un satellite
  appels: {
    light: "#fef3c7",
    base: "#f59e0b",
    dark: "#451a03",
    glow: "#fcd34d",
    spin: 60,
    scale: 1.02,
    ring: { color: "#fde68a", tilt: 12 },
    features: [
      { kind: "band", y: -20, h: 10, fill: "#fbbf24", opacity: 0.5, wave: 5 },
      { kind: "band", y: 8, h: 12, fill: "#b45309", opacity: 0.4, wave: 5 },
      { kind: "ellipse", x: -34, y: -4, rx: 7, ry: 7, fill: "#92400e", opacity: 0.45 },
      { kind: "ellipse", x: -34, y: -4, rx: 4, ry: 4, fill: "#fcd34d", opacity: 0.35 },
      { kind: "ellipse", x: 26, y: -22, rx: 5, ry: 5, fill: "#92400e", opacity: 0.4 },
      { kind: "ellipse", x: 44, y: 18, rx: 8, ry: 8, fill: "#78350f", opacity: 0.4 },
      { kind: "ellipse", x: 2, y: 26, rx: 4, ry: 4, fill: "#92400e", opacity: 0.4 },
    ],
  },
};

function featureNode(f: Feature, dx: number, key: string) {
  if (f.kind === "ellipse") {
    return (
      <ellipse
        key={key}
        cx={f.x + dx}
        cy={f.y}
        rx={f.rx}
        ry={f.ry}
        fill={f.fill}
        opacity={f.opacity ?? 1}
        transform={f.rotate ? `rotate(${f.rotate} ${f.x + dx} ${f.y})` : undefined}
      />
    );
  }
  // Bande ondulée sur toute la largeur de la tuile
  const w = f.wave ?? 0;
  const x0 = -80 + dx;
  const top = `M ${x0} ${f.y} q 20 ${-w} 40 0 t 40 0 t 40 0 t 40 0`;
  const bottom = `L ${x0 + 160} ${f.y + f.h} q -20 ${w} -40 0 t -40 0 t -40 0 t -40 0 Z`;
  return <path key={key} d={`${top} ${bottom}`} fill={f.fill} opacity={f.opacity ?? 1} />;
}

export function Planet({ agent, animate = true, className }: { agent: Exclude<AgentKey, "chef">; animate?: boolean; className?: string }) {
  const spec = PLANETS[agent];
  const uid = useId().replace(/:/g, "");
  const id = (s: string) => `${s}-${uid}`;
  const R = 40;
  const ringBack = "M -60 0 A 60 15 0 0 1 60 0";
  const ringFront = "M 60 0 A 60 15 0 0 1 -60 0";
  const moonPath = "M -56 0 A 56 15 0 1 0 56 0 A 56 15 0 1 0 -56 0";

  return (
    <svg viewBox="-70 -70 140 140" className={cn("overflow-visible", className)} aria-hidden>
      <defs>
        <radialGradient id={id("body")} cx="34%" cy="28%" r="80%">
          <stop offset="0%" stopColor={spec.light} />
          <stop offset="45%" stopColor={spec.base} />
          <stop offset="100%" stopColor={spec.dark} />
        </radialGradient>
        <radialGradient id={id("shade")} cx="30%" cy="26%" r="85%">
          <stop offset="0%" stopColor="#000" stopOpacity="0" />
          <stop offset="50%" stopColor="#000" stopOpacity="0" />
          <stop offset="100%" stopColor="#000" stopOpacity="0.78" />
        </radialGradient>
        <radialGradient id={id("halo")}>
          <stop offset="55%" stopColor={spec.glow} stopOpacity="0.55" />
          <stop offset="70%" stopColor={spec.glow} stopOpacity="0.18" />
          <stop offset="100%" stopColor={spec.glow} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id("ring")} x1="0" x2="1">
          <stop offset="0%" stopColor={spec.ring?.color ?? "#fff"} stopOpacity="0.15" />
          <stop offset="50%" stopColor={spec.ring?.color ?? "#fff"} stopOpacity="0.95" />
          <stop offset="100%" stopColor={spec.ring?.color ?? "#fff"} stopOpacity="0.15" />
        </linearGradient>
        <clipPath id={id("clip")}>
          <circle r={R} />
        </clipPath>
      </defs>

      {/* atmosphère */}
      <circle r={R * 1.5} fill={`url(#${id("halo")})`} />

      {/* anneau, moitié arrière */}
      {spec.ring && (
        <g transform={`rotate(${spec.ring.tilt})`}>
          <path d={ringBack} fill="none" stroke={`url(#${id("ring")})`} strokeWidth="6" opacity="0.55" />
          <path d="M -52 0 A 52 12 0 0 1 52 0" fill="none" stroke={spec.ring.color} strokeWidth="1.2" opacity="0.4" />
        </g>
      )}

      {/* le globe */}
      <g clipPath={`url(#${id("clip")})`}>
        <circle r={R} fill={`url(#${id("body")})`} />
        <g>
          {spec.features.map((f, i) => featureNode(f, 0, `a${i}`))}
          {spec.features.map((f, i) => featureNode(f, 160, `b${i}`))}
          {animate && <animateTransform attributeName="transform" type="translate" from="0 0" to="-160 0" dur={`${spec.spin}s`} repeatCount="indefinite" />}
        </g>
        <circle r={R} fill={`url(#${id("shade")})`} />
      </g>
      {/* liseré de lumière */}
      <circle r={R - 0.5} fill="none" stroke={spec.light} strokeOpacity="0.35" strokeWidth="1" />
      <ellipse cx={-13} cy={-17} rx={11} ry={6} fill="#fff" opacity="0.16" transform="rotate(-30 -13 -17)" />

      {/* anneau, moitié avant */}
      {spec.ring && (
        <g transform={`rotate(${spec.ring.tilt})`}>
          <path d={ringFront} fill="none" stroke={`url(#${id("ring")})`} strokeWidth="6" />
          <path d="M 52 0 A 52 12 0 0 1 -52 0" fill="none" stroke={spec.ring.color} strokeWidth="1.2" opacity="0.6" />
        </g>
      )}

      {/* lune */}
      {spec.moon && (
        <g transform={`rotate(${spec.moon.tilt})`}>
          <g transform={animate ? undefined : "translate(-46 11)"}>
            <circle r="6" fill={spec.moon.color} />
            <circle r="6" fill={`url(#${id("shade")})`} />
            {animate && (
              <>
                <animateMotion dur={`${spec.moon.dur}s`} repeatCount="indefinite" path={moonPath} />
                <animate attributeName="opacity" dur={`${spec.moon.dur}s`} repeatCount="indefinite" values="1;1;0;0;1" keyTimes="0;0.42;0.5;0.95;1" />
              </>
            )}
          </g>
        </g>
      )}
    </svg>
  );
}

/** Atlas : le soleil au centre du système. */
export function Sun({ animate = true, className }: { animate?: boolean; className?: string }) {
  const uid = useId().replace(/:/g, "");
  const id = (s: string) => `${s}-${uid}`;
  const rays = Array.from({ length: 16 }, (_, i) => i * (360 / 16));
  return (
    <svg viewBox="-100 -100 200 200" className={cn("overflow-visible", className)} aria-hidden>
      <defs>
        <radialGradient id={id("core")} cx="40%" cy="36%" r="75%">
          <stop offset="0%" stopColor="#fffbeb" />
          <stop offset="28%" stopColor="#fde68a" />
          <stop offset="62%" stopColor="#fb923c" />
          <stop offset="100%" stopColor="#c2410c" />
        </radialGradient>
        <radialGradient id={id("corona")}>
          <stop offset="35%" stopColor="#fdba74" stopOpacity="0.9" />
          <stop offset="55%" stopColor="#fb923c" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#f97316" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={id("ray")}>
          <stop offset="0%" stopColor="#fed7aa" stopOpacity="0.7" />
          <stop offset="100%" stopColor="#fed7aa" stopOpacity="0" />
        </radialGradient>
        <filter id={id("blur")} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="3" />
        </filter>
      </defs>

      {/* rayons qui tournent lentement */}
      <g opacity="0.75" filter={`url(#${id("blur")})`}>
        {rays.map((a, i) => (
          <path key={a} d={`M -4 0 L 0 ${-(i % 2 ? 78 : 96)} L 4 0 Z`} fill={`url(#${id("ray")})`} transform={`rotate(${a})`} />
        ))}
        {animate && <animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="90s" repeatCount="indefinite" />}
      </g>

      {/* couronne qui respire */}
      <circle r="72" fill={`url(#${id("corona")})`}>
        {animate && <animate attributeName="r" values="66;76;66" dur="5s" repeatCount="indefinite" />}
      </circle>

      {/* l'astre */}
      <circle r="46" fill={`url(#${id("core")})`} />
      <g opacity="0.35">
        <circle cx="-14" cy="12" r="7" fill="#ea580c" />
        <circle cx="16" cy="-6" r="4" fill="#ea580c" />
        <circle cx="8" cy="22" r="3" fill="#c2410c" />
        {animate && <animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="120s" repeatCount="indefinite" />}
      </g>
      <circle r="46" fill="none" stroke="#fff7ed" strokeOpacity="0.55" strokeWidth="1.2" />
      <ellipse cx="-14" cy="-18" rx="16" ry="9" fill="#fff" opacity="0.28" transform="rotate(-30 -14 -18)" />
    </svg>
  );
}

/* ---------- Fond : nébuleuses, voie lactée, étoiles, étoile filante ---------- */

function seeded(n: number) {
  let s = n;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function SpaceBackdrop({ animate = true, density = 170 }: { animate?: boolean; density?: number }) {
  const stars = useMemo(() => {
    const rnd = seeded(42);
    return Array.from({ length: density }, (_, i) => {
      const t = rnd();
      return {
        i,
        x: rnd() * 1000,
        y: rnd() * 700,
        r: t > 0.96 ? 1.9 : t > 0.8 ? 1.2 : 0.7,
        o: 0.35 + rnd() * 0.65,
        c: t > 0.9 ? "#bfdbfe" : t < 0.08 ? "#fde68a" : "#ffffff",
        twinkle: rnd() > 0.78,
        delay: rnd() * 6,
      };
    });
  }, [density]);
  const bright = stars.filter((s) => s.r > 1.5);

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden bg-[#05060f]">
      {/* nébuleuses */}
      <div className="absolute inset-0 bg-[radial-gradient(60%_50%_at_18%_22%,rgb(124_58_237/38%),transparent_70%),radial-gradient(50%_45%_at_85%_18%,rgb(14_165_233/28%),transparent_70%),radial-gradient(55%_50%_at_78%_88%,rgb(236_72_153/26%),transparent_70%),radial-gradient(45%_40%_at_12%_90%,rgb(16_185_129/18%),transparent_70%),radial-gradient(40%_35%_at_50%_46%,rgb(249_115_22/22%),transparent_70%)]" />
      <div className={cn("absolute top-[8%] left-[6%] h-[45%] w-[45%] rounded-full bg-violet-600/25 mix-blend-screen blur-3xl", animate && "animate-aurora")} />
      <div className={cn("absolute right-[4%] bottom-[6%] h-[45%] w-[40%] rounded-full bg-fuchsia-500/20 mix-blend-screen blur-3xl [animation-delay:-8s]", animate && "animate-aurora")} />
      {/* voie lactée */}
      <div className="absolute top-1/2 left-1/2 h-[38%] w-[150%] -translate-x-1/2 -translate-y-1/2 -rotate-[24deg] bg-[radial-gradient(50%_50%_at_50%_50%,rgb(226_232_240/14%),transparent_70%)] blur-xl" />

      <svg viewBox="0 0 1000 700" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 size-full">
        {stars.map((s) => (
          <circle
            key={s.i}
            cx={s.x}
            cy={s.y}
            r={s.r}
            fill={s.c}
            opacity={s.o}
            className={animate && s.twinkle ? "animate-twinkle" : undefined}
            style={animate && s.twinkle ? { animationDelay: `${-s.delay}s` } : undefined}
          />
        ))}
        {/* quelques étoiles brillantes, avec leur croix */}
        {bright.map((s) => (
          <g key={`b${s.i}`} opacity={0.7} transform={`translate(${s.x} ${s.y})`}>
            <path d="M -7 0 L 7 0 M 0 -7 L 0 7" stroke={s.c} strokeWidth="0.6" strokeLinecap="round" />
          </g>
        ))}
      </svg>

      {/* étoile filante */}
      {animate && <span className="animate-shooting absolute top-[12%] right-[8%] h-px w-36 rotate-[-28deg] bg-gradient-to-l from-transparent via-white to-transparent" />}
      {/* vignette */}
      <div className="absolute inset-0 bg-[radial-gradient(75%_70%_at_50%_45%,transparent,rgb(2_3_10/75%))]" />
    </div>
  );
}
