import type { ReactNode } from "react";
import { Logo } from "@/components/ui/Logo";
import { GenieIdle } from "./GenieIdle";
import styles from "./AccountShell.module.css";

type Props = {
  /** Links at the right of the header: "Log in", "Sign up" or "Back to chat". */
  headerEnd: ReactNode;
  /** Between the logo and the links: the profile's address. */
  headerMiddle?: ReactNode;
  eyebrow: ReactNode;
  title: string;
  lead: string;
  /** More panel content under the lead, such as sign-up's numbered list. Wide screens only. */
  panelExtra?: ReactNode;
  /** The content column's widest measure: log-in 440px, sign-up 600px, profile 640px. */
  width: "narrow" | "medium" | "wide";
  /** No space under the content, so the profile's save bar can rest at the very bottom. */
  flushBottom?: boolean;
  children: ReactNode;
};

/**
 * The frame of the three account screens (specs/auth.md 2): a header, then on wide screens a
 * panel that stays in place beside the form, with the title and the resting genie. On phones
 * the panel becomes a heading block above the form.
 */
export function AccountShell({ headerEnd, headerMiddle, eyebrow, title, lead, panelExtra, width, flushBottom, children }: Props) {
  return (
    <>
      <header className={styles.top}>
        {/* A plain link, not next/link: a full page load lets the profile's leave-page prompt run. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- see the line above */}
        <a href="/" className={styles.home}>
          <Logo />
        </a>
        {headerMiddle}
        <div className={styles.end}>{headerEnd}</div>
      </header>
      <main className={styles.shell}>
        <div className={styles.panel}>
          <div className={styles.panelInner}>
            <p className={`eyebrow ${styles.eyebrow}`}>{eyebrow}</p>
            <h1 className={`${styles.title} cond`}>{title}</h1>
            <p className={styles.lead}>{lead}</p>
            {panelExtra && <div className={styles.extra}>{panelExtra}</div>}
            <GenieIdle className={styles.genie} />
          </div>
        </div>
        <div className={[styles.column, styles[width], flushBottom && styles.flushBottom].filter(Boolean).join(" ")}>{children}</div>
      </main>
    </>
  );
}
