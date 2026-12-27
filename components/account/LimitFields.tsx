"use client";

import { describedBy } from "@/components/ui/Field";
import { TextField } from "@/components/ui/TextField";
import type { LimitValues } from "./rules";
import form from "./form.module.css";

type Props = {
  /** "signup" or "profile": the boxes get ids such as "signup-budget". */
  idPrefix: string;
  values: LimitValues;
  errors: { budget?: string; eta?: string };
  onChange: (field: "budget" | "eta", text: string) => void;
  onNoLimit: (noLimit: boolean) => void;
  onBlur: (field: "budget" | "eta") => void;
  /** Help under the tick box, about the budget (sign-up only). */
  help?: string;
};

/** Budget per order and delivery time limit, with "No time limit" (specs/auth.md 3, question 04). */
export function LimitFields({ idPrefix, values, errors, onChange, onNoLimit, onBlur, help }: Props) {
  const budgetId = `${idPrefix}-budget`;
  const helpId = `${idPrefix}-budget-help`;

  return (
    <div>
      <div className={form.row}>
        <TextField
          id={budgetId}
          label={
            <>
              Budget per order<span className="sr-only"> in rupees</span>
            </>
          }
          required
          prefix="₹"
          inputMode="numeric"
          autoComplete="off"
          value={values.budget}
          onChange={(event) => onChange("budget", event.target.value)}
          onBlur={() => onBlur("budget")}
          error={errors.budget}
          // The help sits under the tick box, across both columns, so it is tied to the budget here.
          aria-describedby={[describedBy(budgetId, undefined, errors.budget), help && helpId].filter(Boolean).join(" ") || undefined}
        />
        <TextField
          id={`${idPrefix}-eta`}
          label={
            <>
              Delivery time limit<span className="sr-only"> in minutes</span>
            </>
          }
          required
          suffix="min"
          inputMode="numeric"
          autoComplete="off"
          disabled={values.noEtaLimit}
          value={values.eta}
          onChange={(event) => onChange("eta", event.target.value)}
          onBlur={() => onBlur("eta")}
          error={values.noEtaLimit ? undefined : errors.eta}
        />
      </div>
      <label className={form.tick}>
        <input type="checkbox" checked={values.noEtaLimit} onChange={(event) => onNoLimit(event.target.checked)} />
        No time limit
      </label>
      {help && (
        <p id={helpId} className={form.help}>
          {help}
        </p>
      )}
    </div>
  );
}
