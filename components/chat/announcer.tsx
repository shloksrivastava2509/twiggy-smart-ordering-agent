"use client";

import { useSyncExternalStore } from "react";

/**
 * The screen's one polite status region (system.md 2.6): "Genie replied.", "Order is now
 * preparing." Any part of the screen can call say(); the region reads it out.
 */
export class Announcer {
  private text = "";
  private pending: ReturnType<typeof setTimeout> | undefined;
  private listeners = new Set<() => void>();

  say(text: string): void {
    // Clear first, so the same words twice in a row are read again. A line said just before
    // this one is dropped, so one event is never announced twice.
    clearTimeout(this.pending);
    this.set("");
    this.pending = setTimeout(() => this.set(text), 50);
  }

  private set(text: string) {
    this.text = text;
    this.listeners.forEach((listener) => listener());
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  snapshot = () => this.text;
}

export function StatusRegion({ announcer }: { announcer: Announcer }) {
  const text = useSyncExternalStore(announcer.subscribe, announcer.snapshot, () => "");
  return (
    <p className="sr-only" role="status">
      {text}
    </p>
  );
}
