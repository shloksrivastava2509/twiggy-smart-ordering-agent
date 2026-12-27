"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import styles from "./AccountMenu.module.css";

type Props = {
  /** The letters on the round button. */
  initials: string;
  /** Genie is answering: his tools may be at work, so the chat is not cleared under him. */
  busy: boolean;
  onNewChat: () => void;
};

/**
 * The round button in the header, with two choices: the profile and a new chat. The browser's
 * own popover: it opens above everything, and Esc or a tap outside closes it.
 */
export function AccountMenu({ initials, busy, onNewChat }: Props) {
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  function newChat() {
    menu.current?.hidePopover(); // first, because closing gives focus back to the round button
    onNewChat();
  }

  return (
    <>
      {/* Voice mode reads aria-expanded: while the menu is open, Esc and a tap outside only close it. */}
      <button type="button" className={styles.me} popoverTarget="account-menu" aria-expanded={open} aria-label="Your account">
        <span aria-hidden="true">{initials}</span>
      </button>
      <div ref={menu} id="account-menu" popover="auto" className={styles.menu} onToggle={(event) => setOpen(event.newState === "open")}>
        <Link href="/profile" className={styles.item}>
          Your profile
        </Link>
        <button type="button" className={styles.item} disabled={busy} onClick={newChat}>
          New chat
          {busy && <span className={styles.note}>When Genie has answered</span>}
        </button>
      </div>
    </>
  );
}
