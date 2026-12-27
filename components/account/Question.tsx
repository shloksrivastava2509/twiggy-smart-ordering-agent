import type { ReactNode } from "react";
import form from "./form.module.css";

/** A sign-up question's heading: the number in mono, the question in condensed capitals (specs/auth.md 2). */
export function QuestionHeading({ number, children }: { number: string; children: ReactNode }) {
  return (
    <h2 className={form.heading}>
      <span className={form.number}>{number}</span>
      <span className={`${form.headingText} cond`}>{children}</span>
    </h2>
  );
}

/** A sign-up question answered with fields: a fieldset whose legend is the heading. */
export function Question({ number, title, children }: { number: string; title: string; children: ReactNode }) {
  return (
    <fieldset className={form.question}>
      <legend className={form.legend}>
        <QuestionHeading number={number}>{title}</QuestionHeading>
      </legend>
      <div className={form.fields}>{children}</div>
    </fieldset>
  );
}
