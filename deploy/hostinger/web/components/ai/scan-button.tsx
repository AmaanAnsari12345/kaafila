"use client";

import { useState } from "react";
import Link from "next/link";
import type { ScanFields, ScanKind, ScanResult } from "@kaafila/shared";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useFeature } from "@/lib/flags";
import { MovingNotice, useMovingLock } from "@/lib/parked";
import { shrinkPhoto } from "@/lib/photo";
import { Notice } from "@/components/ui/field";
import { PhotoButton } from "./photo-button";

/** Reads a photo of a paper into the form next to it. The owner checks and saves; nothing is saved here. */
export function ScanButton<K extends ScanKind>({ kind, vehicleId, label, onFields }: { kind: K; vehicleId: string; label: string; onFields: (f: ScanFields[K]) => void }) {
  const on = useFeature("smart_scan");
  const { me } = useAuth();
  const { locked, unlock } = useMovingLock();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ tone: "ok" | "warn" | "danger"; lines: string[] } | null>(null);
  if (!on) return null;
  if (locked) return <MovingNotice onPassenger={unlock} className="mb-3" />;

  const scan = async (file: File) => {
    setBusy(true);
    setResult(null);
    try {
      const form = new FormData();
      form.append("kind", kind);
      form.append("vehicleId", vehicleId);
      form.append("photo", await shrinkPhoto(file), "photo.jpg");
      const r = await api.form<ScanResult<K>>("/ai/scan", form);
      if (!r.readable || !r.fields) return setResult({ tone: "warn", lines: r.warnings });
      onFields(r.fields);
      setResult({ tone: r.warnings.length ? "warn" : "ok", lines: ["Filled in below. Check it against the paper, then save.", ...r.warnings] });
    } catch (err) {
      setResult({ tone: "danger", lines: [errorMessage(err)] });
    } finally {
      setBusy(false);
    }
  };

  const explorer = me?.plan === "explorer";
  return (
    <div className="mb-3 grid gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <PhotoButton label={label} onPick={scan} busy={busy} disabled={explorer} />
        <span className="text-xs text-muted-foreground">
          {explorer ? (
            <>
              Smart Scan comes with <Link href="/billing" className="underline">KAAFILA Drive</Link>.
            </>
          ) : (
            "The photo is sent to our AI provider to be read. KAAFILA doesn't keep it."
          )}
        </span>
      </div>
      <div aria-live="polite">
        {result ? (
          <Notice tone={result.tone}>
            {result.lines.map((l) => (
              <p key={l}>{l}</p>
            ))}
          </Notice>
        ) : null}
      </div>
    </div>
  );
}
