"use client";

import { useEffect, useState } from "react";
import { Notice } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { useGeolocation } from "./hooks";

/** "I'm a passenger" lasts until the page is reloaded. */
let passenger = false;

/**
 * True while the car is moving faster than 10 km/h, so forms and reading are held back from the
 * driver. Uses location only if it's already allowed; this never asks for it.
 */
export function useMovingLock() {
  const [allowed, setAllowed] = useState(false);
  const [isPassenger, setIsPassenger] = useState(passenger);
  useEffect(() => {
    let cancelled = false;
    navigator.permissions
      ?.query({ name: "geolocation" })
      .then((p) => !cancelled && setAllowed(p.state === "granted"))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  const { fix } = useGeolocation(allowed && !isPassenger);
  // Coarse Wi-Fi positions jump around and look like speed.
  const moving = fix !== null && fix.speedKph > 10 && fix.accuracyMeters < 50;
  return {
    locked: moving && !isPassenger,
    unlock: () => {
      passenger = true;
      setIsPassenger(true);
    }
  };
}

export function MovingNotice({ onPassenger, className }: { onPassenger: () => void; className?: string }) {
  return (
    <Notice tone="warn" className={className}>
      <p>You&apos;re moving. This opens again when you stop. If something feels wrong with the car, pull over safely first.</p>
      <Button size="sm" variant="outline" className="mt-2" onClick={onPassenger}>
        I&apos;m a passenger
      </Button>
    </Notice>
  );
}
