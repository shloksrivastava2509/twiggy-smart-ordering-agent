import Link from "next/link";
import { DietMark } from "@/components/ui/DietMark";
import { Logo } from "@/components/ui/Logo";
import { AccountMenu } from "./AccountMenu";
import type { ChatProfile } from "./chat-types";
import { PinIcon } from "./icons";
import { profileChips } from "./read/applied";
import styles from "./Header.module.css";

/** "AK" for "Aarav Kumar"; "A" for "Aarav"; "?" with no name. */
function initials(name: string | null): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  return words.length === 0 ? "?" : words.slice(0, 2).map((w) => w[0].toUpperCase()).join("");
}

type Props = { profile: ChatProfile; busy: boolean; onNewChat: () => void };

/** Logo, where the food goes, what Genie keeps to, and the account menu (specs/chat.md 2). */
export function Header({ profile, busy, onNewChat }: Props) {
  // The same words the bill uses for the delivery address (lib/domain/checkout.ts deliveryAddress).
  const address = profile.addressLine?.trim() || `${profile.city} city centre`;
  return (
    <header className={styles.top}>
      <Link href="/" className={styles.brand}>
        <Logo />
      </Link>
      <Link href="/profile" className={styles.address} title={address}>
        <PinIcon />
        <span className={styles.addressLabel}>Deliver to</span>
        <b className={styles.addressText}>{address}</b>
      </Link>
      <ul className={styles.chips} aria-label="Keeping to your profile">
        {profileChips({ diet: profile.diet, allergens: profile.allergens, budget_inr: profile.budgetInr }).map((chip) => (
          <li key={chip.label} className={styles.chip}>
            {chip.diet ? <DietMark kind={chip.diet} label={chip.label} /> : chip.label}
          </li>
        ))}
      </ul>
      <AccountMenu initials={initials(profile.name)} busy={busy} onNewChat={onNewChat} />
    </header>
  );
}
