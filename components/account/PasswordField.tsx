"use client";

import { useState, type ComponentProps } from "react";
import { TextField } from "@/components/ui/TextField";
import styles from "./PasswordField.module.css";

type Props = Omit<ComponentProps<typeof TextField>, "type" | "action">;

/** A password box with a Show/Hide button inside it (specs/auth.md 7). */
export function PasswordField(props: Props) {
  const [shown, setShown] = useState(false);

  return (
    <TextField
      {...props}
      type={shown ? "text" : "password"}
      // While shown as text, keep it away from spell-check services and auto-capitals.
      spellCheck={false}
      autoCapitalize="none"
      action={
        <button type="button" className={styles.show} aria-pressed={shown} onClick={() => setShown(!shown)}>
          {shown ? "Hide" : "Show"}
          <span className="sr-only"> password</span>
        </button>
      }
    />
  );
}
