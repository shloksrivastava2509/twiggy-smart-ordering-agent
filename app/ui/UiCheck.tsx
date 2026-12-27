"use client";

import Link from "next/link";
import { useState } from "react";
import { AllergenWords } from "@/components/ui/AllergenWords";
import { Button } from "@/components/ui/Button";
import { buttonClass } from "@/components/ui/button-class";
import { Card } from "@/components/ui/Card";
import { Chip } from "@/components/ui/Chip";
import { ChoiceGroup } from "@/components/ui/ChoiceGroup";
import { DietMark } from "@/components/ui/DietMark";
import { CheckIcon } from "@/components/ui/icons";
import { Logo } from "@/components/ui/Logo";
import { Notice } from "@/components/ui/Notice";
import { Select } from "@/components/ui/Select";
import { TextField } from "@/components/ui/TextField";
import styles from "./page.module.css";

const DIETS = [
  { value: "veg", label: <DietMark kind="veg" /> },
  { value: "eggetarian", label: "Egg too" },
  { value: "nonveg", label: "Non-veg" },
  { value: "jain", label: "Jain" },
  { value: "vegan", label: "Vegan" },
];

const ALLERGIES = [
  { value: "peanut", label: "Peanut" },
  { value: "tree_nut", label: "Tree nuts" },
  { value: "dairy", label: "Dairy" },
  { value: "gluten", label: "Gluten" },
];

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"].map((city) => ({ value: city, label: city }));

/** The shared components with sample copy, so they can be checked together in a browser. */
export function UiCheck() {
  const [diet, setDiet] = useState<string[]>([]);
  const [allergies, setAllergies] = useState<string[]>(["peanut"]);
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  return (
    <main className={styles.page}>
      <header className={styles.head}>
        <Logo />
        <p className="eyebrow">Shared components · development only</p>
        <Link className={buttonClass("pill")} href="/login">
          Log in
        </Link>
      </header>

      <div className={styles.grid}>
        <Card>
          <p className="eyebrow">Genie’s picks</p>
          <h1 className={`${styles.headline} cond`}>3 spicy veg picks under ₹300</h1>
          <p className={styles.price}>
            <b className="cond">₹150</b>
            <small>ALL-IN</small>
          </p>
          <p lang="hi-Latn">Total ₹269, yaani ₹300 se ₹31 kam. Order kar doon?</p>
          <p lang="hi">हाँ, ₹269 का ऑर्डर कर दो</p>
          <p className={styles.mono}>search_restaurants max_total 300</p>
        </Card>

        <Card>
          <h2 className={`${styles.title} cond`}>Buttons</h2>
          <div className={styles.row}>
            <Button size="lg" busy={busy} busyLabel="Creating account…" onClick={() => setBusy(true)}>
              Create account
            </Button>
            <Button variant="quiet" onClick={() => setBusy(false)}>
              Reset
            </Button>
          </div>
          <div className={styles.row}>
            <Button>Send now</Button>
            <Button size="sm">Add to tray</Button>
            <Button disabled>Save changes</Button>
          </div>
          <div className={styles.row}>
            <Button variant="secondary">Create a token</Button>
            <Button variant="secondary" size="sm">
              Copy
            </Button>
            <Button variant="strong-outline">Try again</Button>
            <Button variant="danger">Cancel order</Button>
            <Button variant="quiet">Log out</Button>
          </div>
        </Card>

        <Card>
          <h2 className={`${styles.title} cond`}>Fields</h2>
          <TextField label="Email" type="email" autoComplete="email" required error="Enter an email address like name@example.com." />
          <TextField
            label="Password"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            required
            hint="At least 8 characters."
            action={
              <button type="button" className={styles.show} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>
                {showPassword ? "Hide" : "Show"}
              </button>
            }
          />
          <TextField label="Budget per order (₹)" prefix="₹" inputMode="numeric" required defaultValue="2000" hint="Genie asks you to confirm any order above this." />
          <TextField label="Delivery time limit (minutes)" suffix="min" inputMode="numeric" required defaultValue="30" />
          <TextField label="Address" placeholder="Flat, street, area" autoComplete="street-address" />
          <Select label="City" required options={CITIES} placeholder="Choose your city" defaultValue="" />
          <Select label="City, with an error" required options={CITIES} defaultValue="Delhi" error="Choose your city." />
        </Card>

        <Card>
          <h2 className={`${styles.title} cond`}>Choices</h2>
          <ChoiceGroup
            legend={
              <span className={styles.question}>
                <span className={styles.qn}>01</span>
                <span className="cond">What do you eat?</span>
              </span>
            }
            name="diet"
            options={DIETS}
            selected={diet}
            onChange={setDiet}
            required
            error={diet.length === 0 ? "Choose what you eat." : undefined}
            hint="Vegan is saved as veg, with dairy and egg added to your allergies."
          />
          <ChoiceGroup legend="Allergies" name="allergies" multiple options={ALLERGIES} selected={allergies} onChange={setAllergies} />
          <ChoiceGroup legend="Disabled" name="off" options={ALLERGIES.slice(0, 2)} selected={["peanut"]} onChange={() => {}} disabled />
        </Card>

        <Card>
          <h2 className={`${styles.title} cond`}>Chips and marks</h2>
          <ul className={styles.row}>
            <li>
              <Chip>
                <DietMark kind="veg" />
              </Chip>
            </li>
            <li>
              <Chip>
                <CheckIcon />
                No peanut
              </Chip>
            </li>
            <li>
              <Chip>Under ₹300 all-in</Chip>
            </li>
            <li>
              <Chip>severely allergic to mustard and all mustard oil</Chip>
            </li>
          </ul>
          <ul className={styles.row}>
            <li>
              <DietMark kind="veg" />
            </li>
            <li>
              <DietMark kind="nonveg" />
            </li>
            <li>
              <DietMark kind="egg" />
            </li>
          </ul>
        </Card>

        <Card>
          <h2 className={`${styles.title} cond`}>Allergens and notices</h2>
          <AllergenWords allergens={["gluten", "dairy"]} avoided={["peanut"]} />
          <AllergenWords allergens={["tree_nut"]} avoided={["peanut", "tree_nut"]} />
          <AllergenWords allergens={[]} avoided={["peanut"]} />
          <Notice>Prices include 5% GST and ₹30 delivery.</Notice>
          <Notice kind="problem">This is the only time you’ll see this token. Copy it now.</Notice>
          <Notice kind="box">
            <p>Email or password is incorrect. Check both and try again.</p>
          </Notice>
        </Card>
      </div>
    </main>
  );
}
