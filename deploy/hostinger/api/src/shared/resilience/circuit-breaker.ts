export type BreakerState = "closed" | "open" | "half_open";

export interface BreakerSnapshot {
  name: string;
  state: BreakerState;
  consecutiveFailures: number;
  /** when the next trial request is allowed, while open */
  retryAtIso: string | null;
  lastError: string | null;
}

/**
 * Stops calling a service that keeps failing, so people get the fallback straight away instead
 * of waiting for a timeout every time. After `cooldownMs` one trial request is let through; if it
 * works the circuit closes, otherwise it stays open for another cooldown.
 *
 * State is per API process: each replica finds out for itself, and nothing depends on Redis.
 */
export class CircuitBreaker {
  private failures = 0;
  private openUntil = 0;
  private probeUntil = 0;
  private lastError: string | null = null;

  constructor(
    readonly name: string,
    private readonly threshold = 5,
    private readonly cooldownMs = 30_000,
    /** a trial that never reports back stops blocking others after this long */
    private readonly probeMs = 60_000,
    private readonly now: () => number = Date.now
  ) {}

  /** True when a request may go out. While half-open, only one caller gets true. */
  tryAcquire(): boolean {
    if (this.openUntil === 0) return true;
    const t = this.now();
    if (t < this.openUntil || t < this.probeUntil) return false;
    this.probeUntil = t + this.probeMs;
    return true;
  }

  success() {
    this.failures = 0;
    this.openUntil = 0;
    this.probeUntil = 0;
    this.lastError = null;
  }

  failure(message: string) {
    this.failures += 1;
    this.lastError = message.slice(0, 200);
    this.probeUntil = 0;
    if (this.failures >= this.threshold) this.openUntil = this.now() + this.cooldownMs;
  }

  /** The trial ended without telling us anything about the service (e.g. the caller hung up). */
  release() {
    this.probeUntil = 0;
  }

  snapshot(): BreakerSnapshot {
    const state: BreakerState = this.openUntil === 0 ? "closed" : this.now() < this.openUntil ? "open" : "half_open";
    return { name: this.name, state, consecutiveFailures: this.failures, retryAtIso: state === "open" ? new Date(this.openUntil).toISOString() : null, lastError: this.lastError };
  }
}

const registry = new Map<string, CircuitBreaker>();

/** Shared breaker per upstream, created on first use. */
export function breakerFor(name: string): CircuitBreaker {
  let b = registry.get(name);
  if (!b) {
    b = new CircuitBreaker(name);
    registry.set(name, b);
  }
  return b;
}

export function breakerSnapshots(): BreakerSnapshot[] {
  return [...registry.values()].map((b) => b.snapshot()).sort((a, b) => a.name.localeCompare(b.name));
}
