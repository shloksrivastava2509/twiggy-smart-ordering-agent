"use client";

// Small facts about the browser, read in a way that keeps the server's HTML and the first
// browser render the same: the server and the first render say false, then the real
// value follows (useSyncExternalStore's server snapshot).

import { useSyncExternalStore } from "react";
import { getRecognitionCtor } from "./speech";

function subscribeTo(query: string) {
  return (onChange: () => void) => {
    const list = window.matchMedia(query);
    list.addEventListener("change", onChange);
    return () => list.removeEventListener("change", onChange);
  };
}

const serverFalse = () => false;

function useMediaQuery(query: string, subscribe: (onChange: () => void) => () => void): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, serverFalse);
}

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
const subscribeReducedMotion = subscribeTo(REDUCED_MOTION);
export function useReducedMotion(): boolean {
  return useMediaQuery(REDUCED_MOTION, subscribeReducedMotion);
}

/** The phone layout (system.md: 900px and below). */
const PHONE = "(max-width: 900px)";
const subscribePhone = subscribeTo(PHONE);
export function usePhone(): boolean {
  return useMediaQuery(PHONE, subscribePhone);
}

const neverChanges = () => () => {};
const hasRecognition = () => getRecognitionCtor() !== null;

/** True if the browser can listen. False on the server and in the first render, so no mic is drawn there. */
export function useSpeechSupport(): boolean {
  return useSyncExternalStore(neverChanges, hasRecognition, serverFalse);
}
