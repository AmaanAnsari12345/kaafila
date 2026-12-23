import localFont from "next/font/local";
import "./fonts.css";

// The web fonts live in this folder so a build never contacts Google. They are the variable
// WOFF2 files Google Fonts serves, split the same way: "latin" is preloaded, "latin-ext" is
// fetched only when a page needs it. The rupee sign (U+20B9) is in latin-ext.
//
// fonts.css joins the two files of each font into --font-sans, --font-display and --font-mono.
// Turbopack (`pnpm dev`) ignores `declarations` in Next 15.5, so nothing may depend on
// unicode-range for correctness; it only saves downloads.
//
// next/font reads these calls at build time: every value must be written out as a literal.

const inter = localFont({
  src: "./inter-latin.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-sans-latin",
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD"
    }
  ]
});

const interExt = localFont({
  src: "./inter-latin-ext.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-sans-ext",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF"
    }
  ]
});

const spaceGrotesk = localFont({
  src: "./space-grotesk-latin.woff2",
  weight: "500 700",
  style: "normal",
  display: "swap",
  variable: "--font-display-latin",
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD"
    }
  ]
});

const spaceGroteskExt = localFont({
  src: "./space-grotesk-latin-ext.woff2",
  weight: "500 700",
  style: "normal",
  display: "swap",
  variable: "--font-display-ext",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF"
    }
  ]
});

const jetbrainsMono = localFont({
  src: "./jetbrains-mono-latin.woff2",
  weight: "400 500",
  style: "normal",
  display: "swap",
  variable: "--font-mono-latin",
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD"
    }
  ]
});

const jetbrainsMonoExt = localFont({
  src: "./jetbrains-mono-latin-ext.woff2",
  weight: "400 500",
  style: "normal",
  display: "swap",
  variable: "--font-mono-ext",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF"
    }
  ]
});

/** Class names for <html>. They set the per-file variables that fonts.css combines. */
export const fontVariables = [inter, interExt, spaceGrotesk, spaceGroteskExt, jetbrainsMono, jetbrainsMonoExt]
  .map((font) => font.variable)
  .join(" ");
