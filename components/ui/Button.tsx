"use client";

import { Children, type ButtonHTMLAttributes, type MouseEvent, type ReactNode } from "react";
import { busyLabelClass, buttonClass, labelClass, type ButtonSize, type ButtonVariant } from "./button-class";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /**
   * While true, the label shows `busyLabel` ("Creating account…"), clicks do nothing and
   * screen readers hear that it is busy. The button keeps focus and keeps its width.
   */
  busy?: boolean;
  busyLabel?: string;
};

/** A button. `type` defaults to "button", so it never submits a form by accident. */
export function Button({ variant = "primary", size = "md", busy = false, busyLabel, type = "button", className, onClick, children, ...rest }: Props) {
  // Not `disabled` while busy: a disabled button drops keyboard focus to the page.
  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    if (busy) event.preventDefault(); // also stops a submit button from sending the form again
    else onClick?.(event);
  }

  return (
    <button
      type={type}
      className={[buttonClass(variant, size), className].filter(Boolean).join(" ")}
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      onClick={handleClick}
      {...rest}
    >
      {busyLabel ? (
        // Both labels sit in the same grid cell, so the button is as wide as the longer one.
        <span className={busyLabelClass.labels}>
          <span className={busy ? busyLabelClass.hidden : undefined}>{children}</span>
          <span className={busy ? undefined : busyLabelClass.hidden}>{busyLabel}</span>
        </span>
      ) : (
        wrapText(children)
      )}
    </button>
  );
}

/**
 * Puts the text in a span, so its capitals can be centred (Button.module.css .label).
 * Text next to text becomes one span; icons stay as they are, beside it.
 */
function wrapText(children: ReactNode): ReactNode[] {
  const parts: ReactNode[] = [];
  let text = "";
  const addText = () => {
    if (text) parts.push(<span key={`text-${parts.length}`} className={labelClass}>{text}</span>);
    text = "";
  };
  for (const child of Children.toArray(children)) {
    if (typeof child === "string" || typeof child === "number") text += child;
    else {
      addText();
      parts.push(child);
    }
  }
  addText();
  return parts;
}
