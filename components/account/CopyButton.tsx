"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { CheckIcon } from "@/components/ui/icons";
import { CopyIcon } from "./icons";

type Props = {
  text: string;
  /** What is copied, read after "Copy" by screen readers: "endpoint", "token". */
  what: string;
  describedBy?: string;
  onCopied: () => void;
  /** The browser refused (no clipboard access, or not a secure page): the screen helps copy by hand. */
  onBlocked: () => void;
};

/** "Copy", then "Copied" with a tick for 2 s (specs/profile.md 2.1). */
export function CopyButton({ text, what, describedBy, onCopied, onBlocked }: Props) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      onCopied();
    } catch {
      onBlocked();
    }
  }

  return (
    <Button variant="secondary" size="sm" onClick={copy} aria-describedby={describedBy}>
      {copied ? <CheckIcon /> : <CopyIcon />}
      {copied ? (
        "Copied"
      ) : (
        <>
          Copy<span className="sr-only"> {what}</span>
        </>
      )}
    </Button>
  );
}
