// Moving focus after an error (specs/auth.md 4): to the error box, or to the first wrong field.

import { useCallback, useEffect, useState } from "react";

/**
 * Focuses the element with this id. A chip group's wrapper cannot take focus itself, so its
 * first chip does. The scroll margin in form.module.css keeps the target clear of the sticky
 * header and the save bar.
 */
export function focusById(id: string): void {
  const element = document.getElementById(id);
  if (!element) return;
  const focusable = element.matches("input, select, textarea, button, a[href], [tabindex]");
  const target = focusable ? element : element.querySelector<HTMLElement>("input, select, textarea");
  target?.focus();
}

/**
 * Returns `focusLater(id)`: focus moves once React has drawn the change, so an error message
 * or a button that is about to appear is there to take it.
 */
export function useFocusLater(): (id: string) => void {
  // A new object each time, so asking for the same element twice still moves focus.
  const [request, setRequest] = useState<{ id: string } | null>(null);
  useEffect(() => {
    if (request) focusById(request.id);
  }, [request]);
  return useCallback((id: string) => setRequest({ id }), []);
}
