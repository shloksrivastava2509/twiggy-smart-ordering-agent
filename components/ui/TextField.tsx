"use client";

import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import { boxClass, describedBy, Field } from "./Field";
import styles from "./TextField.module.css";

type Props = InputHTMLAttributes<HTMLInputElement> & {
  label: ReactNode;
  /**
   * Adds "(required)" to the label for screen readers; without it the label shows "optional".
   * It does not set the browser's own `required`, so the form shows our error words, not a
   * browser bubble.
   */
  required?: boolean;
  /** Help text under the box. */
  hint?: string;
  /** The error under the box. It also turns the border red and marks the box invalid. */
  error?: string;
  /** A unit shown inside the box, such as "₹" before or "min" after. Not read out, so the label must name the unit. */
  prefix?: string;
  suffix?: string;
  /** A small button inside the box at the end, such as Show password. */
  action?: ReactNode;
};

/** A labelled text box (system.md 2.2). The label, hint and error are tied to it for screen readers. */
export function TextField({ label, required, hint, error, prefix, suffix, action, id, ...input }: Props) {
  const generatedId = useId();
  const inputId = id ?? generatedId;

  return (
    <Field id={inputId} label={label} required={required} hint={hint} error={error}>
      <div className={`${boxClass(Boolean(error))} ${styles.box}`}>
        {prefix && (
          <span className={styles.unit} aria-hidden="true">
            {prefix}
          </span>
        )}
        <input
          id={inputId}
          className={styles.input}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(inputId, hint, error)}
          {...input}
        />
        {suffix && (
          <span className={styles.unit} aria-hidden="true">
            {suffix}
          </span>
        )}
        {action && <span className={styles.action}>{action}</span>}
      </div>
    </Field>
  );
}
