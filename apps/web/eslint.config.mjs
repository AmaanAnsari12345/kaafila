// ESLint 9 flat config for the web app. Replaces `next lint`, which is deprecated
// (removed in Next.js 16) and stops at an interactive prompt when no config exists.
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) });

const config = [
  { ignores: [".next/**", "node_modules/**", "next-env.d.ts", "public/**"] },
  ...compat.extends("next/core-web-vitals", "next/typescript")
];

export default config;
