"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { createMcpToken } from "@/lib/client/api";
import { CopyButton } from "./CopyButton";
import { useFocusLater } from "./focus";
import form from "./form.module.css";
import styles from "./ProfileScreen.module.css";

const WARNING_ID = "profile-token-warning";

/**
 * Connecting another app through MCP (specs/profile.md 2.1). The token is shown once and is
 * held only in this component's state: never stored, logged or put in a URL.
 * Rendered only after the profile has loaded, so it always runs in the browser.
 */
export function McpSection({ announce }: { announce: (text: string) => void }) {
  const [token, setToken] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [failed, setFailed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [copyBlocked, setCopyBlocked] = useState<"endpoint" | "token" | null>(null);
  const focusLater = useFocusLater();
  const endpointRef = useRef<HTMLElement>(null);
  const tokenRef = useRef<HTMLTextAreaElement>(null);
  const endpoint = `${window.location.origin}/mcp`;

  // Leaving the page forgets the token. pagehide also fires before the browser keeps a page
  // for its Back button, and flushSync clears it at once, so Back never shows it again.
  useEffect(() => {
    const forget = () => flushSync(() => setToken(null));
    window.addEventListener("pagehide", forget);
    return () => window.removeEventListener("pagehide", forget);
  }, []);

  // A new token gets focus, so its label and the warning are read out.
  useEffect(() => {
    if (token) tokenRef.current?.focus();
  }, [token]);

  async function create() {
    setConfirming(false);
    setFailed(false);
    setCopyBlocked(null);
    setCreating(true);
    try {
      const created = await createMcpToken();
      setToken(created.token);
    } catch {
      setFailed(true);
      focusLater("profile-token-create");
    } finally {
      setCreating(false);
    }
  }

  /** The first token is created at once; after that, ask first. */
  function askOrCreate() {
    if (token) {
      setConfirming(true);
      focusLater("profile-token-cancel"); // the safe default; "Create another" is one step back
    } else {
      create();
    }
  }

  function cancel() {
    setConfirming(false);
    focusLater("profile-token-create");
  }

  function copied() {
    setCopyBlocked(null);
    announce("Copied");
  }

  /** The browser would not copy: select the text so it can be copied by hand. */
  function selectForCopy(what: "endpoint" | "token") {
    setCopyBlocked(what);
    if (what === "token") {
      tokenRef.current?.focus();
      tokenRef.current?.select();
    } else if (endpointRef.current) {
      window.getSelection()?.selectAllChildren(endpointRef.current);
    }
  }

  return (
    <section className={styles.section} aria-labelledby="profile-mcp">
      <h2 id="profile-mcp" className={`${styles.heading} cond`}>
        Use Twiggy from another app
      </h2>
      <div className={form.fields}>
        <p className={styles.sub}>Connect an MCP client (for example Claude Desktop) to order through Twiggy with your profile.</p>

        <div className={styles.block}>
          <p className={form.label}>Endpoint</p>
          <div className={styles.code}>
            <code ref={endpointRef} className={styles.codeText}>
              {endpoint}
            </code>
            <CopyButton text={endpoint} what="endpoint" onCopied={copied} onBlocked={() => selectForCopy("endpoint")} />
          </div>
          <p className={form.help}>
            Send the token as the header <code className={styles.inlineCode}>Authorization: Bearer &lt;token&gt;</code>.
          </p>
          {copyBlocked === "endpoint" && <Notice kind="problem">Select the endpoint and copy it.</Notice>}
        </div>

        {token && (
          <div className={styles.block}>
            <label htmlFor="profile-token" className={form.label}>
              Your MCP token
            </label>
            <textarea
              id="profile-token"
              ref={tokenRef}
              className={styles.token}
              readOnly
              rows={2}
              value={token}
              aria-describedby={WARNING_ID}
              // Keep the token away from spell-check services and form autofill.
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="off"
            />
            <div>
              <CopyButton text={token} what="token" describedBy={WARNING_ID} onCopied={copied} onBlocked={() => selectForCopy("token")} />
            </div>
            <div id={WARNING_ID}>
              <Notice kind="problem">This is the only time you’ll see this token. Copy it now. If you lose it, create a new one.</Notice>
            </div>
            {copyBlocked === "token" && <Notice kind="problem">Select the token and copy it.</Notice>}
          </div>
        )}

        {confirming ? (
          <div className={styles.confirm} role="group" aria-labelledby="profile-token-confirm">
            <p id="profile-token-confirm">Your earlier tokens keep working. Create another?</p>
            <div className={styles.confirmButtons}>
              <Button variant="secondary" size="sm" onClick={create}>
                Create another
              </Button>
              <Button id="profile-token-cancel" variant="quiet" onClick={cancel}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <div>
            <Button id="profile-token-create" variant="secondary" busy={creating} busyLabel="Creating…" onClick={askOrCreate}>
              Create a token
            </Button>
          </div>
        )}
        {failed && <Notice kind="problem">Couldn’t create a token. Try again.</Notice>}
      </div>
    </section>
  );
}
