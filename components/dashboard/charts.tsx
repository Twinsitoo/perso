"use client";

import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatEUR, formatEURCompact, monthLabel } from "@/lib/format";

type Row = { key: string; deals: number; revenue: number };

function RevenueTooltip({ active, payload }: { active?: boolean; payload?: { payload: Row }[] }) {
  if (!active || !payload?.length) return null;
  const r = payload[0].payload;
  return (
    <div className="rounded-xl border bg-popover px-3 py-2 text-xs shadow-lift">
      <p className="font-semibold first-letter:uppercase">{monthLabel(r.key, true)}</p>
      <p className="mt-0.5 text-muted-foreground tabular-nums">
        <span className="font-semibold text-foreground">{formatEUR(r.revenue)}</span> · {r.deals} signature{r.deals > 1 ? "s" : ""}
      </p>
    </div>
  );
}

const axis = {
  tickLine: false,
  axisLine: false,
  tick: { fill: "var(--muted-foreground)", fontSize: 11 },
} as const;

/** CA signé par mois sur 12 mois (le nombre de signatures est dans l'infobulle). */
export function RevenueChart({ data }: { data: Row[] }) {
  const rows = data.map((d) => ({ ...d, label: monthLabel(d.key) }));
  return (
    <div className="h-[240px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={rows} margin={{ top: 10, right: 4, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="revenueFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.35} />
              <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
          <XAxis dataKey="label" {...axis} interval="preserveStartEnd" minTickGap={12} />
          <YAxis width={44} {...axis} tickFormatter={(v) => (v === 0 ? "0" : formatEURCompact(v))} allowDecimals={false} />
          <Tooltip cursor={{ stroke: "var(--chart-1)", strokeOpacity: 0.4, strokeDasharray: "3 3" }} content={<RevenueTooltip />} />
          <Area
            type="monotone"
            dataKey="revenue"
            stroke="var(--chart-1)"
            strokeWidth={2.5}
            fill="url(#revenueFill)"
            dot={false}
            activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--card)", fill: "var(--chart-1)" }}
            animationDuration={900}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
