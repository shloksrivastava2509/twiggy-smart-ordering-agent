"use client";

import { useId, type ReactNode, type SelectHTMLAttributes } from "react";
import { boxClass, describedBy, Field } from "./Field";
import { ChevronIcon } from "./icons";
import styles from "./Select.module.css";

type Props = SelectHTMLAttributes<HTMLSelectElement> & {
  label: ReactNode;
  /** As in TextField: "(required)" for screen readers, otherwise "optional" is shown. */
  required?: boolean;
  hint?: string;
  error?: string;
  options: readonly { value: string; label: string }[];
  /** A first, unchoosable line such as "Choose your city", shown while nothing is chosen. */
  placeholder?: string;
};

/** A native select in the text box style (system.md 2.3), so phones show their own picker. */
export function Select({ label, required, hint, error, options, placeholder, id, ...select }: Props) {
  const generatedId = useId();
  const selectId = id ?? generatedId;

  return (
    <Field id={selectId} label={label} required={required} hint={hint} error={error}>
      <div className={styles.wrap}>
        <select
          id={selectId}
          className={`${boxClass(Boolean(error))} ${styles.select}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(selectId, hint, error)}
          {...select}
        >
          {placeholder && (
            <option value="" disabled>
              {placeholder}
            </option>
          )}
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronIcon className={styles.chevron} />
      </div>
    </Field>
  );
}
