// /ui: every shared component on one page, with real copy, for checking them in a
// browser (fonts, ₹ and Devanagari, focus rings, widths). Development only: it is a
// 404 in production.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { UiCheck } from "./UiCheck";

export const metadata: Metadata = { title: "UI check", robots: { index: false } };

export default function UiCheckPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <UiCheck />;
}
