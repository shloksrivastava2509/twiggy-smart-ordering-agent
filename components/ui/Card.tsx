import type { HTMLAttributes } from "react";
import styles from "./Card.module.css";

type Props = HTMLAttributes<HTMLElement> & { as?: "section" | "article" | "div" };

/** A panel on the dark board: surface colour, thin line, large corners. */
export function Card({ as: Tag = "section", className, ...rest }: Props) {
  return <Tag className={[styles.card, className].filter(Boolean).join(" ")} {...rest} />;
}
