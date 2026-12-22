"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";
import { formatDuration, type GeoPoint, type TripPlan, type TripTimeline } from "@kaafila/shared";
import { api, errorMessage } from "@/lib/api";
import { MovingNotice, useMovingLock } from "@/lib/parked";
import { Button } from "@/components/ui/button";
import { Field, Notice, Textarea } from "@/components/ui/field";

function currentPosition(): Promise<GeoPoint | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }), () => resolve(null), { timeout: 8000, maximumAge: 300_000 });
  });
}

/** Turns a sentence into the convoy form below it. Creates nothing itself. */
export function TripArchitect({ onPlan }: { onPlan: (t: TripPlan) => void }) {
  const { locked, unlock } = useMovingLock();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "info" | "danger"; lines: string[] } | null>(null);
  if (locked) return <MovingNotice onPassenger={unlock} />;

  const plan = async () => {
    setBusy(true);
    setNotice(null);
    try {
      // Only needed when they mean "from where I am".
      const at = /\bfrom\s+(?!here\b|my\b)/i.test(text) ? null : await currentPosition();
      const t = await api.post<TripPlan & { upgradeHint?: string }>("/ai/trip", { text: text.trim(), utcOffsetMinutes: -new Date().getTimezoneOffset(), lat: at?.lat, lng: at?.lng });
      onPlan(t);
      setNotice({ tone: "info", lines: ["Filled in below. Check the places and time before you create the convoy.", ...t.notes, ...(t.upgradeHint ? [t.upgradeHint] : [])] });
    } catch (err) {
      setNotice({ tone: "danger", lines: [errorMessage(err)] });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-lg border border-violet-300/20 bg-violet-400/[0.06] p-3">
      <Field label="Describe the trip, or fill in the form yourself">
        <Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={600} className="min-h-16" placeholder="4 cars from Mumbai to Goa via Kolhapur, tomorrow 6 am" />
      </Field>
      <Button size="sm" variant="secondary" className="mt-2" onClick={plan} disabled={busy || text.trim().length < 3}>
        <Sparkles className="h-4 w-4" /> {busy ? "Planning…" : "Plan it"}
      </Button>
      <div aria-live="polite">
        {notice ? (
          <Notice tone={notice.tone} className="mt-3">
            {notice.lines.map((l) => (
              <p key={l}>{l}</p>
            ))}
          </Notice>
        ) : null}
      </div>
    </div>
  );
}

export function TripTimelineList({ timeline }: { timeline: TripTimeline }) {
  const time = (e: TripTimeline["events"][number]) => (e.atIso ? new Date(e.atIso).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" }) : e.offsetSeconds ? `+${formatDuration(e.offsetSeconds)}` : "Start");
  return (
    <section className="rounded-lg bg-white/[0.04] p-3 text-sm">
      <h3 className="font-medium">
        How the day looks: {formatDuration(timeline.drivingSeconds)} driving, {formatDuration(timeline.totalSeconds)} in all
      </h3>
      <ol className="mt-2 grid gap-1">
        {timeline.events.map((e, i) => (
          <li key={i} className="flex gap-3">
            <span className="w-28 shrink-0 tabular-nums text-muted-foreground">{time(e)}</span>
            <span>{e.type === "depart" ? `Leave ${e.label}` : e.type === "arrive" ? `Arrive ${e.label}` : e.type === "arrive_stop" ? `${e.label}, 30-minute stop` : e.label}</span>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-xs text-muted-foreground">A break every 2 hours of driving and 30 minutes at each stop. Traffic isn&apos;t included.</p>
    </section>
  );
}
