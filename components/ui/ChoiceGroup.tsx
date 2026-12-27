"use client";

import { useId, type ReactNode } from "react";
import { nextSelection } from "./choice";
import { describedBy, FieldError, FieldHint } from "./Field";
import { CheckIcon } from "./icons";
import styles from "./ChoiceGroup.module.css";

export type Choice<V extends string> = { value: V; label: ReactNode };

type Props<V extends string> = {
  /** The question. Pass styled content (such as a numbered heading) to change its look. */
  legend: ReactNode;
  /** The form field name; it also ties the radios together, so arrow keys move between them. */
  name: string;
  /** Checkboxes (pick any) when true; radios (pick one) when false. */
  multiple?: boolean;
  options: readonly Choice<V>[];
  /** What is chosen now. A pick-one group has at most one value here. */
  selected: readonly V[];
  /** The new list after a tap: one value for a pick-one group, the whole list for pick-any. */
  onChange: (selected: V[]) => void;
  /** Adds "(required)" to the question for screen readers. */
  required?: boolean;
  hint?: string;
  error?: string;
  disabled?: boolean;
};

/**
 * A question answered with chips (system.md 2.4): real radio buttons or checkboxes,
 * drawn as chips, so the keyboard and screen readers work without extra code.
 * A chosen chip turns lime with a tick before the word.
 */
export function ChoiceGroup<V extends string>({ legend, name, multiple = false, options, selected, onChange, required, hint, error, disabled }: Props<V>) {
  const id = useId();

  return (
    <fieldset
      className={styles.group}
      role={multiple ? undefined : "radiogroup"}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy(id, hint, error)}
      disabled={disabled}
    >
      <legend className={styles.legend}>
        {legend}
        {required && <span className="sr-only"> (required)</span>}
      </legend>
      <div className={styles.chips}>
        {options.map((option) => (
          <label key={option.value} className={styles.chip}>
            <input
              className={styles.input}
              type={multiple ? "checkbox" : "radio"}
              name={name}
              value={option.value}
              checked={selected.includes(option.value)}
              onChange={() => onChange(nextSelection(selected, option.value, multiple))}
            />
            <span className={styles.face}>
              <CheckIcon className={styles.tick} />
              {option.label}
            </span>
          </label>
        ))}
      </div>
      <FieldError id={`${id}-error`} error={error} />
      <FieldHint id={`${id}-hint`} hint={hint} />
    </fieldset>
  );
}
