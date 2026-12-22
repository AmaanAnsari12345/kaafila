"use client";

import { api } from "@/lib/api";
import { useInterval, useLoad } from "@/lib/hooks";
import { formatDateTime } from "@/lib/utils";
import { ColumnChart } from "@/components/charts/charts";
import { Badge } from "@/components/ui/badge";
import { Card, CardTitle, Empty, Notice } from "@/components/ui/field";

interface AiReport {
  configured: boolean;
  model: string;
  limits: { hourlyPerPerson: number; monthlyPerPerson: number | null; dailySpendUsd: number | null };
  today: { answers: number; costUsd: number };
  month: { byFeature: { feature: string; answers: number; failed: number; inputTokens: number; outputTokens: number; avgLatencyMs: number; costUsd: number }[]; peopleAtLimit: number };
  days: { day: string; answers: number; costUsd: number }[];
  services: { name: string; state: "closed" | "open" | "half_open"; consecutiveFailures: number; retryAtIso: string | null; lastError: string | null }[];
}

const FEATURE: Record<string, string> = { copilot: "Co-pilot", voice: "Voice mode", help: "Public help", mechanic: "AI Mechanic", scan: "Smart Scan", trip: "Trip Architect" };
const STATE = { closed: { label: "Answering", variant: "default" }, open: { label: "Paused after failures", variant: "danger" }, half_open: { label: "Trying again", variant: "amber" } } as const;
const usd = (v: number) => `$${v.toFixed(v > 0 && v < 1 ? 3 : 2)}`;

export function AiUsage() {
  const r = useLoad<AiReport>(() => api.get("/admin/ai"), []);
  useInterval(() => r.reload(), 60_000);
  if (r.error) return <Notice tone="danger">{r.error}</Notice>;
  const d = r.data;
  if (!d) return null;
  const byDay = new Map(d.days.map((x) => [x.day, x]));
  const days = Array.from({ length: 30 }, (_, i) => new Date(Date.now() - (29 - i) * 86_400_000).toISOString().slice(0, 10));
  const monthCost = d.month.byFeature.reduce((s, f) => s + f.costUsd, 0);
  const label = (day: string, year?: boolean) => new Date(`${day}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}) });

  return (
    <div className="grid gap-4">
      {!d.configured ? <Notice tone="warn">No Claude API key is set on this server, so every AI feature is answering from fixed rules.</Notice> : null}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Estimated spend today", usd(d.today.costUsd), d.limits.dailySpendUsd === null ? "no daily limit set" : `pauses at ${usd(d.limits.dailySpendUsd)}`],
          ["Estimated spend this month", usd(monthCost), d.model],
          ["Requests today", d.today.answers.toLocaleString("en-IN"), `${d.limits.hourlyPerPerson} an hour per person`],
          ["People at the monthly limit", d.month.peopleAtLimit.toLocaleString("en-IN"), d.limits.monthlyPerPerson === null ? "no monthly limit set" : `${d.limits.monthlyPerPerson} answers each`]
        ].map(([name, value, sub]) => (
          <Card key={name}>
            <p className="text-sm text-muted-foreground">{name}</p>
            <p className="mt-1 text-2xl font-semibold">{value}</p>
            <p className="text-xs text-muted-foreground">{sub}</p>
          </Card>
        ))}
      </div>
      <Card>
        <ColumnChart title="Estimated AI spend per day, last 30 days (UTC)" series={["Spend"]} rows={days.map((x) => ({ label: label(x, true), short: label(x), values: [byDay.get(x)?.costUsd ?? 0] }))} format={usd} tick={(v) => `$${v}`} xName="Day" />
      </Card>
      <Card>
        <CardTitle title="By feature this month" />
        {d.month.byFeature.length === 0 ? <Empty>No AI requests yet this month.</Empty> : null}
        {d.month.byFeature.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="py-2">Feature</th>
                  <th>Answers</th>
                  <th>Failed or stopped</th>
                  <th>Tokens in / out</th>
                  <th>Average time</th>
                  <th>Estimated cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 tabular-nums">
                {d.month.byFeature.map((f) => (
                  <tr key={f.feature}>
                    <td className="py-2">{FEATURE[f.feature] ?? f.feature}</td>
                    <td>{f.answers.toLocaleString("en-IN")}</td>
                    <td>{f.failed.toLocaleString("en-IN")}</td>
                    <td>
                      {f.inputTokens.toLocaleString("en-IN")} / {f.outputTokens.toLocaleString("en-IN")}
                    </td>
                    <td>{f.avgLatencyMs ? `${(f.avgLatencyMs / 1000).toFixed(1)} s` : "—"}</td>
                    <td>{usd(f.costUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        <p className="mt-2 text-xs text-muted-foreground">Estimated from list prices; the Anthropic invoice is the final figure. No questions, answers or names are stored here.</p>
      </Card>
      <Card>
        <CardTitle title="Outside services" />
        {d.services.length === 0 ? <Empty>None called since this server started.</Empty> : null}
        <ul className="grid gap-2 text-sm">
          {d.services.map((s) => (
            <li key={s.name} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/[0.04] p-3">
              <span>
                <span className="font-medium">{s.name}</span>
                {s.lastError && s.state !== "closed" ? <span className="block text-xs text-muted-foreground">{s.lastError}</span> : null}
              </span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                {s.retryAtIso ? `retry ${formatDateTime(s.retryAtIso)}` : s.consecutiveFailures ? `${s.consecutiveFailures} failed in a row` : ""}
                <Badge variant={STATE[s.state].variant}>{STATE[s.state].label}</Badge>
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted-foreground">A service that fails 5 times in a row is left alone for 30 seconds, and people get saved or rule-based answers meanwhile. Each server keeps its own count.</p>
      </Card>
    </div>
  );
}
