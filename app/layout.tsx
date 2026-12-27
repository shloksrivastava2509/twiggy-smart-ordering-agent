import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { anek, plexMono } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Twiggy", template: "%s · Twiggy" },
  description: "Order food by chatting or talking with Genie.",
};

export const viewport: Viewport = { colorScheme: "dark" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${anek.variable} ${plexMono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
