"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Copy, Eye, Info, OctagonX, Phone, Stethoscope, Wrench, X } from "lucide-react";
import { DTC_PATTERN, emergencyNumbersFor, MECHANIC_DISCLAIMER, rulesMechanicReport, URGENCY_LABEL, type MechanicReport, type Urgency } from "@kaafila/shared";
import { api, ApiError, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useFeature } from "@/lib/flags";
import { MovingNotice, useMovingLock } from "@/lib/parked";
import { shrinkPhoto } from "@/lib/photo";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/app-frame";
import { PhotoButton } from "@/components/ai/photo-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, Field, Input, Notice, Select, Textarea } from "@/components/ui/field";

const EXAMPLES = ["Brakes squeal when I slow down", "Steering wheel shakes above 80", "Temperature needle is climbing", "Clicks but won't start"];

const LOOK: Record<Urgency, { icon: typeof Info; box: string }> = {
  stop_now: { icon: OctagonX, box: "border-rose-400/50 bg-rose-500/15 text-rose-50" },
  soon: { icon: AlertTriangle, box: "border-amber-400/40 bg-amber-400/10 text-amber-50" },
  monitor: { icon: Eye, box: "border-sky-400/30 bg-sky-400/10 text-sky-50" },
  info: { icon: Info, box: "border-white/15 bg-white/[0.05]" }
};

const LIKELY = { more_likely: "More likely", possible: "Possible", less_likely: "Less likely" } as const;

export function MechanicView() {
  const { me, status } = useAuth();
  const on = useFeature("ai_mechanic");
  const { locked, unlock } = useMovingLock();
  const [vehicleId, setVehicleId] = useState("");
  const [symptoms, setSymptoms] = useState("");
  const [codes, setCodes] = useState("");
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [report, setReport] = useState<MechanicReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const chosen = useRef(false);
  const result = useRef<HTMLDivElement>(null);

  // Opened from a car's health or OBD tab: /mechanic?vehicle=…&codes=P0301,P0420
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const v = q.get("vehicle");
    if (v) {
      chosen.current = true;
      setVehicleId(v);
    }
    const c = q.get("codes");
    if (c) setCodes(c.slice(0, 160));
  }, []);
  useEffect(() => {
    if (chosen.current || !me?.vehicles.length) return;
    chosen.current = true;
    setVehicleId(me.vehicles.find((v) => v.isDefault)?.id ?? me.vehicles[0]!.id);
  }, [me]);
  useEffect(() => () => void (photo && URL.revokeObjectURL(photo.url)), [photo]);

  const dtcs = codes.toUpperCase().split(/[\s,;]+/).filter(Boolean);
  const badCodes = dtcs.filter((c) => !DTC_PATTERN.test(c));
  const ready = (symptoms.trim() || dtcs.length || photo) && !badCodes.length;

  const pick = async (file: File) => {
    setError(null);
    try {
      const blob = await shrinkPhoto(file);
      setPhoto({ blob, url: URL.createObjectURL(blob) });
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const ask = async () => {
    setBusy(true);
    setError(null);
    setReport(null);
    const local = (why: string) => setReport({ ...rulesMechanicReport({ symptoms, dtcs }, me?.vehicles.find((v) => v.id === vehicleId)?.name), upgradeHint: why });
    try {
      if (status !== "signed_in") return local("Sign in for an AI answer. This one comes from fixed safety rules on your device.");
      const form = new FormData();
      if (vehicleId) form.append("vehicleId", vehicleId);
      if (symptoms.trim()) form.append("symptoms", symptoms.trim());
      if (dtcs.length) form.append("dtcs", dtcs.join(","));
      if (photo) form.append("photo", photo.blob, "photo.jpg");
      setReport(await api.form<MechanicReport>("/ai/mechanic", form));
    } catch (err) {
      // No signal or a server fault: the safety rules also run on the phone.
      if (err instanceof ApiError && (err.status === 0 || err.status >= 500)) local("KAAFILA can't be reached, so this comes from fixed safety rules on your device.");
      else setError(errorMessage(err));
    } finally {
      setBusy(false);
      // The urgency line must be the first thing in view, clear of the fixed header.
      window.setTimeout(() => {
        result.current?.focus({ preventScroll: true });
        result.current?.scrollIntoView({ block: "start" });
      }, 50);
    }
  };

  return (
    <div className="grid gap-4">
      <PageHeader eyebrow="AI Mechanic" title="What's wrong with my car?" description="Describe it, add fault codes or a photo of the dashboard, and find out how urgent it is and what to tell the workshop." />
      {!on ? (
        <Notice>The AI Mechanic isn&apos;t switched on for your account yet. The <Link href="/roadside" className="underline">roadside guides</Link> are always available.</Notice>
      ) : locked ? (
        <MovingNotice onPassenger={unlock} />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
          <Card>
            <div className="grid gap-3">
              {me?.vehicles.length ? (
                <Field label="Car">
                  <Select value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
                    <option value="">Another car</option>
                    {me.vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : null}
              <Field label="What's happening?" hint="When does it happen? Any noise, smell, smoke, leak or warning light?">
                <Textarea value={symptoms} onChange={(e) => setSymptoms(e.target.value)} maxLength={1500} rows={4} />
              </Field>
              {!symptoms ? (
                <div className="flex flex-wrap gap-2">
                  {EXAMPLES.map((e) => (
                    <button key={e} type="button" onClick={() => setSymptoms(e)} className="rounded-full border border-white/10 px-3 py-1 text-xs hover:bg-white/10">
                      {e}
                    </button>
                  ))}
                </div>
              ) : null}
              <Field label="Fault codes (optional)" hint={badCodes.length ? `Not a fault code: ${badCodes.join(", ")}. They look like P0301.` : "From an OBD-II scan, for example P0301."}>
                <Input value={codes} onChange={(e) => setCodes(e.target.value)} maxLength={160} className="font-mono uppercase placeholder:normal-case" aria-invalid={badCodes.length > 0} />
              </Field>
              <div className="flex flex-wrap items-center gap-3">
                <PhotoButton label={photo ? "Change photo" : "Add a photo"} onPick={pick} />
                {photo ? (
                  <span className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element -- a local preview, never fetched */}
                    <img src={photo.url} alt="Your photo" className="h-14 w-14 rounded-lg object-cover" />
                    <button type="button" onClick={() => setPhoto(null)} aria-label="Remove photo" className="absolute -right-2 -top-2 rounded-full bg-black p-1 ring-1 ring-white/20">
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ) : null}
              </div>
              <Button onClick={ask} disabled={!ready || busy}>
                <Stethoscope className="h-4 w-4" /> {busy ? "Checking…" : "Check it"}
              </Button>
              {error ? <Notice tone="danger">{error}</Notice> : null}
              <p className="text-xs text-muted-foreground">Your description, the car&apos;s model, recent services and the photo are sent to our AI provider to answer. KAAFILA doesn&apos;t keep the photo.</p>
            </div>
          </Card>
          <div ref={result} tabIndex={-1} aria-live="polite" className="scroll-mt-20 outline-none">
            {report ? <Report report={report} countryCode={me?.countryCode} /> : <Card><p className="text-sm text-muted-foreground">{busy ? "Checking the safety rules, then thinking it through…" : "Your answer appears here. If there's smoke, fire, no brakes or no steering, stop safely first."}</p></Card>}
          </div>
        </div>
      )}
    </div>
  );
}

function Report({ report: r, countryCode }: { report: MechanicReport; countryCode?: string | null }) {
  const look = LOOK[r.urgency];
  const [copied, setCopied] = useState(false);
  const emergency = emergencyNumbersFor(countryCode ?? "IN").numbers[0];
  return (
    <Card>
      <div className={cn("rounded-lg border p-4", look.box)}>
        <p className="flex items-center gap-2 text-sm font-semibold">
          <look.icon className="h-5 w-5" /> {URGENCY_LABEL[r.urgency]}
        </p>
        <p className="mt-1 text-lg font-semibold">{r.headline}</p>
        {r.urgency === "stop_now" && emergency ? (
          <a href={`tel:${emergency.number}`} className="mt-3 inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white">
            <Phone className="h-4 w-4" /> In danger? Call {emergency.number}
          </a>
        ) : null}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <Badge variant="neutral">{r.mode === "ai" ? "AI answer" : "Quick check"}</Badge>
        {r.upgradeHint ? <span>{r.upgradeHint}</span> : null}
      </div>
      <div className="mt-4 grid gap-5 text-sm">
        <List title="Do now" items={r.doNow} ordered />
        <List title="Don't" items={r.doNot} />
        {r.likelyCauses.length ? (
          <section>
            <h3 className="font-semibold">What it could be</h3>
            <ul className="mt-2 grid gap-2">
              {r.likelyCauses.map((c) => (
                <li key={c.cause} className="rounded-lg bg-white/[0.04] p-3">
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{c.cause}</span>
                    <span className="text-xs text-muted-foreground">{LIKELY[c.likelihood]}</span>
                  </span>
                  <span className="mt-1 block text-muted-foreground">{c.why}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {r.codes.length ? (
          <section>
            <h3 className="font-semibold">Your fault codes</h3>
            <ul className="mt-2 grid gap-1">
              {r.codes.map((c) => (
                <li key={c.code}>
                  <span className="font-mono">{c.code}</span> <span className="text-muted-foreground">{c.title ?? c.area}{c.scope === "manufacturer" ? " (the maker's own code; a workshop with that brand's tool can read it)" : ""}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {r.photo ? (
          <section>
            <h3 className="font-semibold">In your photo</h3>
            <p className="mt-1 text-muted-foreground">{r.photo}</p>
          </section>
        ) : null}
        <List title="Checks you can do, parked with the engine off and cold" items={r.checks} />
        <section className="rounded-lg border border-white/10 p-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold">Tell the workshop</h3>
            <Button size="sm" variant="ghost" onClick={() => navigator.clipboard.writeText(r.tellTheMechanic).then(() => setCopied(true), () => setCopied(false))}>
              <Copy className="h-3.5 w-3.5" /> {copied ? "Copied" : "Copy"}
            </Button>
          </div>
          <p className="mt-1 text-muted-foreground">{r.tellTheMechanic}</p>
        </section>
        <div className="flex flex-wrap gap-2">
          {r.guideId ? (
            <Button asChild size="sm" variant="outline">
              <Link href={`/roadside?guide=${r.guideId}`}>Open the step-by-step guide</Link>
            </Button>
          ) : null}
          <Button asChild size="sm" variant="outline">
            <Link href="/roadside?find=mechanic">
              <Wrench className="h-3.5 w-3.5" /> Find a garage nearby
            </Link>
          </Button>
        </div>
      </div>
      <p className="mt-4 text-xs text-muted-foreground">{MECHANIC_DISCLAIMER}</p>
    </Card>
  );
}

function List({ title, items, ordered }: { title: string; items: string[]; ordered?: boolean }) {
  if (!items.length) return null;
  const Tag = ordered ? "ol" : "ul";
  return (
    <section>
      <h3 className="font-semibold">{title}</h3>
      <Tag className={cn("mt-1 space-y-1 pl-5", ordered ? "list-decimal" : "list-disc")}>
        {items.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </Tag>
    </section>
  );
}
