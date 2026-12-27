// The two typefaces, self-hosted by next/font: the files are downloaded at build time,
// so the browser never contacts Google.
//
// - Anek Devanagari, with its width axis, gives both the text face and the condensed
//   display face (font-stretch 75%). Every subset is written into the CSS, each with
//   its unicode-range, so the browser fetches only what the page uses. latin and
//   latin-ext are preloaded because ₹ (U+20B9) is in latin-ext. Devanagari is fetched
//   when Devanagari text appears.
// - IBM Plex Mono, weights 400 and 500, for eyebrows and the tool trace.

import { Anek_Devanagari, IBM_Plex_Mono } from "next/font/google";

export const anek = Anek_Devanagari({
  subsets: ["latin", "latin-ext"],
  axes: ["wdth"],
  variable: "--font-anek",
  display: "swap",
});

export const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-plex",
  display: "swap",
});
