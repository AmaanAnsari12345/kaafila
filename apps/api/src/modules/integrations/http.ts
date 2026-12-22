import { breakerFor } from "../../shared/resilience/circuit-breaker";

export class UpstreamError extends Error {
  constructor(
    message: string,
    readonly status?: number
  ) {
    super(message);
  }
}

/** Failures that say the service is unwell. A 4xx is about our request, so it doesn't count. */
const unwell = (status: number) => status >= 500 || status === 429;

/**
 * JSON over HTTP with a timeout and a circuit breaker per host. Error messages carry the host and
 * status only: response bodies and URLs can contain coordinates and end up in logs.
 */
export async function fetchJson<T>(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
  const { timeoutMs = 8000, ...request } = init;
  const host = new URL(url).host;
  const breaker = breakerFor(host);
  if (!breaker.tryAcquire()) throw new UpstreamError(`${host} is paused after repeated failures`);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...request, signal: controller.signal });
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      throw new UpstreamError(`${host} responded ${res.status}`, res.status);
    }
    const data = (await res.json()) as T;
    breaker.success();
    return data;
  } catch (err) {
    const error = err instanceof UpstreamError ? err : new UpstreamError(`${host} request failed: ${controller.signal.aborted ? `no answer in ${timeoutMs / 1000} s` : (err as Error).message}`);
    if (error.status === undefined || unwell(error.status)) breaker.failure(error.message);
    else breaker.success();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
