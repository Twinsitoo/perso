import type { SVGProps } from "react";

/**
 * Emblèmes des agents, dessinés pour RonyIA (même grille 24 × 24 et même trait que lucide,
 * pour s'utiliser partout à la place d'une icône).
 */
export type EmblemProps = SVGProps<SVGSVGElement> & { strokeWidth?: number | string };
export type Emblem = (props: EmblemProps) => React.ReactElement;

function Base({ children, strokeWidth = 2, ...props }: EmblemProps & { children: React.ReactNode }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...props}
    >
      {children}
    </svg>
  );
}

/** Atlas : l'astre au centre, une planète en orbite. */
export const AtlasEmblem: Emblem = (p) => (
  <Base {...p}>
    <circle cx="12" cy="12" r="3.4" fill="currentColor" stroke="none" />
    <ellipse cx="12" cy="12" rx="9.6" ry="4.2" transform="rotate(-24 12 12)" />
    <circle cx="20.2" cy="7.6" r="1.7" fill="currentColor" stroke="none" />
    <path d="M12 2.2v1.6M12 20.2v1.6M3.6 16.8l1.2-.8" opacity=".55" />
  </Base>
);

/** Scout : radar qui balaie la zone, une cible repérée. */
export const ScoutEmblem: Emblem = (p) => (
  <Base {...p}>
    <path d="M21 12a9 9 0 1 1-9-9" />
    <path d="M16.6 12A4.6 4.6 0 1 1 12 7.4" opacity=".7" />
    <path d="M12 12 19 5" />
    <path d="M12 3a9 9 0 0 1 7 2" opacity=".45" />
    <circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" />
    <circle cx="16.4" cy="16" r="1.5" fill="currentColor" stroke="none" />
  </Base>
);

/** Lynx : l'œil du lynx, pupille en fente. */
export const LynxEmblem: Emblem = (p) => (
  <Base {...p}>
    <path d="M2.2 12.5C5.4 6.6 9 5 12 5s6.6 1.6 9.8 7.5C18.6 17.8 15 19.4 12 19.4s-6.6-1.6-9.8-6.9Z" />
    <path d="M12 7.9c1.5 1.4 1.5 7.8 0 9.2-1.5-1.4-1.5-7.8 0-9.2Z" fill="currentColor" />
    <path d="M4.5 4.5 6.4 7M19.5 4.5 17.6 7" opacity=".6" />
  </Base>
);

/** Plume : une plume d'écriture et son trait. */
export const PlumeEmblem: Emblem = (p) => (
  <Base {...p}>
    <path d="M20.6 3.2C13.8 3.6 8.9 8.4 7.4 15.4l-.6 2.3 2.3-.6c7-1.5 11.6-6.6 11.5-13.9Z" />
    <path d="M20.6 3.2 4 19.8" />
    <path d="M14.8 9.2l2.3 1.4M11.6 12.4l2.1 1.5" opacity=".65" />
    <path d="M3 21.2h6.5" opacity=".55" />
  </Base>
);

/** Chrono : sablier, le sable qui file. */
export const ChronoEmblem: Emblem = (p) => (
  <Base {...p}>
    <path d="M6 2.8h12M6 21.2h12" />
    <path d="M7.4 2.8c0 4.8 4.6 6.2 4.6 9.2s-4.6 4.4-4.6 9.2M16.6 2.8c0 4.8-4.6 6.2-4.6 9.2s4.6 4.4 4.6 9.2" />
    <path d="M9.2 20.4 12 16.9l2.8 3.5Z" fill="currentColor" />
    <path d="M10 7.3h4" opacity=".6" />
  </Base>
);

/** Toi : le combiné, les ondes de l'appel. */
export const YouEmblem: Emblem = (p) => (
  <Base {...p}>
    <path d="M5.2 3.6h2.9l1.5 3.9-2 1.5a11 11 0 0 0 7.4 7.4l1.5-2 3.9 1.5v2.9a2 2 0 0 1-2.1 2A16.3 16.3 0 0 1 3.2 5.7a2 2 0 0 1 2-2.1Z" />
    <path d="M14.6 3.2a6.4 6.4 0 0 1 6.2 6.2" opacity=".7" />
    <path d="M14.4 6.6a3 3 0 0 1 3 3" />
  </Base>
);
