// /voice-check: Genie's voice mode on a small pretend chat, with the real microphone or a
// scripted one, for checking it in a browser without an account or the AI service.
// Development only: it is a 404 in production.

import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { VoiceCheck } from "./VoiceCheck";

export const metadata: Metadata = { title: "Voice check", robots: { index: false } };

// Lets the dock use the iPhone's safe area (env(safe-area-inset-bottom)).
export const viewport: Viewport = { viewportFit: "cover" };

export default function VoiceCheckPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <VoiceCheck />;
}
