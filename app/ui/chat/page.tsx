// /ui/chat: the real chat screen in every state of specs/chat.md, with made-up messages,
// for checking it in a browser: no account, no server requests, no AI. Development only:
// it is a 404 in production, like /ui.

import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChatCheck } from "./ChatCheck";
import styles from "./ChatCheck.module.css";
import { chatStates, MIC_CHOICES, type MicChoice } from "./states";

export const metadata: Metadata = { title: "Chat check", robots: { index: false } };

// As on /chat: lets the dock use the iPhone's safe area (env(safe-area-inset-bottom)).
export const viewport: Viewport = { viewportFit: "cover" };

export default async function ChatCheckPage({ searchParams }: { searchParams: Promise<{ state?: string; mic?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { state: id, mic: asked } = await searchParams;
  const mic = asked && asked in MIC_CHOICES ? (asked as MicChoice) : "scripted";
  const states = chatStates(new Date());
  const state = states.find((s) => s.id === id);
  if (state) return <ChatCheck key={`${state.id} ${mic}`} state={state} mic={mic} />;

  return (
    <main className={styles.list}>
      <p className="eyebrow">Chat screen · development only</p>
      <h1 className={`${styles.title} cond`}>Every state</h1>
      <ul>
        {states.map((s) => (
          <li key={s.id}>
            <Link href={`/ui/chat?state=${s.id}`}>{s.title}</Link>
            <p>{s.look}</p>
          </li>
        ))}
      </ul>
    </main>
  );
}
