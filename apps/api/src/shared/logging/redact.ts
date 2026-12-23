const RULES: [RegExp, string][] = [
  [/\bBearer\s+[\w.~+/=:-]+/gi, "Bearer [redacted]"],
  [/\beyJ[\w-]+\.[\w-]+(?:\.[\w-]+)?/g, "[token]"],
  [/\b(?:sk-ant|sk_live|sk_test|rk_live|rzp_live|rzp_test|whsec|sbp|sb_secret)[-_][\w-]+/g, "[key]"],
  [/\b(postgres(?:ql)?|rediss?):\/\/[^\s@/]+@/gi, "$1://[redacted]@"],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email]"],
  // 18.5204, 73.8567 and lone values with 4+ decimals (about 11 m precision or finer)
  [/-?\b\d{1,3}\.\d{4,}\b/g, "[coord]"],
  [/(?<![\w.-])\+?\d{10,14}(?![\w.-])/g, "[number]"],
  [/\+\d{1,3}[\s-]\d[\d\s-]{6,12}\d/g, "[number]"]
];

/** Removes tokens, keys, emails, phone numbers and coordinates from a log line. */
export function redact(text: string): string {
  return RULES.reduce((s, [re, to]) => s.replace(re, to), text);
}
