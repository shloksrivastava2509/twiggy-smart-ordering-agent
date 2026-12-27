"use client";

import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import styles from "./error.module.css";

/**
 * Shown when a page fails on the server, for example when the database is down during
 * the session check. Next.js passes `retry`, which renders the page again.
 */
export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className={styles.page}>
      <Notice kind="box" role="alert">
        <p>Something went wrong on our side.</p>
        <p>Try again. If it keeps happening, wait a minute and reload.</p>
      </Notice>
      <Button onClick={retry}>Try again</Button>
    </main>
  );
}
