"use client";

import { useRef } from "react";
import { Camera } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Opens the camera or photo picker. */
export function PhotoButton({ label, onPick, disabled, busy }: { label: string; onPick: (file: File) => void; disabled?: boolean; busy?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        aria-hidden
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ""; // picking the same photo again should still work
          if (file) onPick(file);
        }}
      />
      <Button type="button" variant="outline" size="sm" disabled={disabled || busy} onClick={() => input.current?.click()}>
        <Camera className="h-4 w-4" /> {busy ? "Reading…" : label}
      </Button>
    </>
  );
}
