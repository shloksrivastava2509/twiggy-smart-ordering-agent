"use client";

import { Notice } from "@/components/ui/Notice";
import { focusById } from "./focus";
import form from "./form.module.css";

type Props = {
  /** The screen moves focus here after a failed submit. */
  id: string;
  title: string;
  /** One link per wrong field; each moves focus to its field. */
  links?: readonly { id: string; label: string }[];
};

/** The red box at the top of a form after a failed submit, read out once (specs/auth.md 4). */
export function ProblemBox({ id, title, links = [] }: Props) {
  return (
    <div id={id} tabIndex={-1} className={form.problem}>
      <Notice kind="box" role="alert">
        <p className={form.problemTitle}>{title}</p>
        {links.length > 0 && (
          <ul className={form.problemLinks}>
            {links.map((link) => (
              <li key={link.id}>
                <a
                  href={`#${link.id}`}
                  onClick={(event) => {
                    event.preventDefault(); // focus the field itself, not just scroll to it
                    focusById(link.id);
                  }}
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        )}
      </Notice>
    </div>
  );
}
