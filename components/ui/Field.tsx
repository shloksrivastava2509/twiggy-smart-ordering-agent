import type { ReactNode } from "react";
import { AlertIcon } from "./icons";
import styles from "./Field.module.css";

/** The bordered box of a text input or select; red when the field has an error. */
export function boxClass(invalid: boolean): string {
  return invalid ? `${styles.box} ${styles.invalid}` : styles.box;
}

/** The ids that tie a control to its hint and error, for aria-describedby. */
export function describedBy(id: string, hint?: string, error?: string): string | undefined {
  const ids = [error ? `${id}-error` : "", hint ? `${id}-hint` : ""].filter(Boolean);
  return ids.length > 0 ? ids.join(" ") : undefined;
}

type Props = {
  /** The control's id, so the label points at it. */
  id: string;
  label: ReactNode;
  /** Required: "(required)" is read out but not shown. Otherwise "optional" is shown (specs/auth.md 7). */
  required?: boolean;
  hint?: string;
  error?: string;
  children: ReactNode;
};

/**
 * The frame around one form control: the label above it, then the error and the help
 * text below it (system.md 2.2). Used by TextField and Select.
 */
export function Field({ id, label, required, hint, error, children }: Props) {
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
        {required ? <span className="sr-only"> (required)</span> : <span className={styles.optional}>optional</span>}
      </label>
      {children}
      <FieldError id={`${id}-error`} error={error} />
      <FieldHint id={`${id}-hint`} hint={hint} />
    </div>
  );
}

/** The error line under a control: the alert icon in the danger colour, then the words. */
export function FieldError({ id, error }: { id: string; error?: string }) {
  if (!error) return null;
  return (
    <p className={styles.error} id={id}>
      <AlertIcon className={styles.errorIcon} />
      {error}
    </p>
  );
}

/** The help line under a control. */
export function FieldHint({ id, hint }: { id: string; hint?: string }) {
  if (!hint) return null;
  return (
    <p className={styles.hint} id={id}>
      {hint}
    </p>
  );
}
