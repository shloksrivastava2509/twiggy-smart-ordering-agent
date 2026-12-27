"use client";

import { useId, type ReactNode, type TextareaHTMLAttributes } from "react";
import { boxClass, describedBy, Field } from "@/components/ui/Field";
import styles from "./TextArea.module.css";

type Props = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label: ReactNode;
  required?: boolean;
  hint?: string;
  error?: string;
};

/**
 * A labelled text area in the text box style (system.md 2.2), for the profile's food notes.
 * Built here because only the profile uses one (docs/build-notes.md, foundation 13).
 */
export function TextArea({ label, required, hint, error, id, ...textarea }: Props) {
  const generatedId = useId();
  const textareaId = id ?? generatedId;

  return (
    <Field id={textareaId} label={label} required={required} hint={hint} error={error}>
      <textarea
        id={textareaId}
        className={`${boxClass(Boolean(error))} ${styles.textarea}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(textareaId, hint, error)}
        {...textarea}
      />
    </Field>
  );
}
