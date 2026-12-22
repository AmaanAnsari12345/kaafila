/**
 * List prices in US$ per million tokens, which is the same as millionths of a dollar per token.
 * Source: Anthropic's model table as of 2026-12-10. Cache writes (5-minute) cost 1.25x input.
 * Used for estimates and the daily spend brake; the invoice is the authority.
 */
interface Price {
  input: number;
  output: number;
  cacheRead: number;
}

const PRICES: [prefix: string, price: Price][] = [
  ["claude-opus-5-6", { input: 4, output: 20, cacheRead: 0.2 }],
  ["claude-opus-5-5", { input: 4, output: 20, cacheRead: 0.2 }],
  ["claude-opus-5", { input: 5, output: 25, cacheRead: 0.5 }],
  ["claude-opus-4", { input: 5, output: 25, cacheRead: 0.5 }],
  ["claude-sonnet-5-6", { input: 2, output: 10, cacheRead: 0.1 }],
  ["claude-sonnet-5-5", { input: 2, output: 10, cacheRead: 0.1 }],
  ["claude-sonnet-5", { input: 2, output: 10, cacheRead: 0.2 }],
  ["claude-haiku-5-5", { input: 0.1, output: 0.5, cacheRead: 0.01 }]
];

/** An unlisted model is priced high so the spend brake errs on the side of stopping early. */
const UNKNOWN: Price = { input: 10, output: 50, cacheRead: 1 };

export interface TokenCounts {
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
}

export function estimateCostMicros(model: string | null | undefined, t: TokenCounts): number {
  const p = PRICES.find(([prefix]) => model?.startsWith(prefix))?.[1] ?? UNKNOWN;
  return Math.round(t.inputTokens * p.input + t.cacheWriteTokens * p.input * 1.25 + t.cacheReadTokens * p.cacheRead + t.outputTokens * p.output);
}
