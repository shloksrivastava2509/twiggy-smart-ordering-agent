"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { describedBy } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { Select } from "@/components/ui/Select";
import { TextField } from "@/components/ui/TextField";
import { logout, updateProfile, type Profile } from "@/lib/client/api";
import type { City } from "@/lib/config";
import { describeFailure, type Failure } from "./failures";
import { AllergyQuestion, DietQuestion } from "./FoodQuestions";
import { useFocusLater } from "./focus";
import { LimitFields } from "./LimitFields";
import { leaveForLogin, tellOtherTabs } from "./logout";
import { McpSection } from "./McpSection";
import { checkProfile, isProfileField, PROFILE_FIELDS, profileChanges, valuesFromProfile, type ProfileField, type ProfileValues } from "./profile-form";
import { chooseDiet, CITIES, errorCount, errorsAfterEdit, firstWrong, fixCount, type DietChoice, type Errors } from "./rules";
import { SaveBar, type SaveProblem } from "./SaveBar";
import { TextArea } from "./TextArea";
import form from "./form.module.css";
import styles from "./ProfileScreen.module.css";

const CITY_OPTIONS = CITIES.map((city) => ({ value: city, label: city }));
const CITY_HELP_ID = "profile-city-help";

const fieldId = (field: ProfileField) => `profile-${field}`;

/** The save bar's words for a failed save. Each one says plainly whether anything was saved. */
function saveProblemText(failure: Failure): Omit<SaveProblem, "attempt"> {
  switch (failure.kind) {
    case "offline":
      return { text: "You’re offline. Nothing was saved." };
    case "loggedOut":
      return { text: "You’re logged out, so nothing was saved.", loginLink: true };
    case "noAnswer":
      // The request may have arrived, so "nothing was saved" might not be true.
      return { text: "Twiggy didn’t answer, so your changes may not be saved. Save again to be sure." };
    default:
      return { text: "Something went wrong on our side. Nothing was saved. Try again shortly." };
  }
}

type Props = {
  /** The profile as last saved. */
  profile: Profile;
  onSaved: (profile: Profile) => void;
  announce: (text: string) => void;
};

/** The profile's sections and its one save bar (specs/profile.md 2). */
export function ProfileForm({ profile, onSaved, announce }: Props) {
  const saved = valuesFromProfile(profile);
  const [values, setValues] = useState<ProfileValues>(saved);
  const [errors, setErrors] = useState<Errors<ProfileField>>({});
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<SaveProblem | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutFailed, setLogoutFailed] = useState(false);
  const focusLater = useFocusLater();
  const formRef = useRef<HTMLFormElement>(null);
  // True once the user has chosen to leave (Log out), so the leave-page prompt stays quiet.
  const leaving = useRef(false);

  const changes = profileChanges(saved, values);
  const dirty = Object.keys(changes).length > 0;

  // The browser's own leave-page prompt while there are unsaved changes (specs/profile.md 3).
  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      if (leaving.current) return;
      event.preventDefault();
      event.returnValue = true; // older browsers need this as well
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // "Saved" shows for 3 s, then the bar goes.
  useEffect(() => {
    if (!justSaved) return;
    const timer = setTimeout(() => setJustSaved(false), 3000);
    return () => clearTimeout(timer);
  }, [justSaved]);

  function update(next: ProfileValues, edited: keyof ProfileValues) {
    setValues(next);
    setErrors((shown) => errorsAfterEdit(shown, edited, checkProfile(next)));
    setJustSaved(false);
  }

  function set<Field extends keyof ProfileValues>(field: Field, value: ProfileValues[Field]) {
    update({ ...values, [field]: value }, field);
  }

  function pickDiet(diet: DietChoice) {
    const next = chooseDiet(values, diet);
    if (next.allergens.length > values.allergens.length) announce("Dairy and Egg are now ticked in your allergies.");
    update(next, "diet");
  }

  function checkOnBlur(field: ProfileField) {
    const message = checkProfile(values)[field];
    if (message && values[field].trim() !== "") setErrors((shown) => ({ ...shown, [field]: message }));
  }

  /** Focus goes back to the top of the form without scrolling, when the bar's buttons disappear. */
  function keepFocusInForm() {
    formRef.current?.focus({ preventScroll: true });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !dirty) return;

    const found = checkProfile(values);
    const first = firstWrong(found, PROFILE_FIELDS);
    if (first) {
      setErrors(found);
      setProblem({ text: `Nothing was saved. ${fixCount(errorCount(found))}, then save again.`, attempt: Date.now() });
      focusLater(fieldId(first));
      return;
    }

    setSaving(true);
    setProblem(null);
    const sent = values;
    try {
      const { user } = await updateProfile(changes);
      // Show what the server saved (Vegan comes back as Veg), unless the user kept typing meanwhile.
      setValues((current) => (current === sent ? valuesFromProfile(user) : current));
      setErrors({});
      onSaved(user);
      setJustSaved(true);
      announce("Saved");
      keepFocusInForm();
    } catch (error) {
      const failure = describeFailure(error, navigator.onLine);
      if (failure.kind === "field" && isProfileField(failure.field)) {
        setErrors((shown) => ({ ...shown, [failure.field]: failure.message }));
        setProblem({ text: `Nothing was saved. ${fixCount(1)}, then save again.`, attempt: Date.now() });
        focusLater(fieldId(failure.field));
      } else {
        setProblem({ ...saveProblemText(failure), attempt: Date.now() });
      }
    } finally {
      setSaving(false);
    }
  }

  function discard() {
    setValues(saved);
    setErrors({});
    setProblem(null);
    announce("Changes discarded");
    keepFocusInForm();
  }

  async function logOut() {
    if (dirty && !window.confirm("Your changes are not saved. Log out without saving them?")) return;
    setLoggingOut(true);
    setLogoutFailed(false);
    try {
      await logout();
    } catch {
      setLoggingOut(false);
      setLogoutFailed(true);
      return;
    }
    tellOtherTabs();
    leaving.current = true;
    leaveForLogin();
  }

  return (
    // tabIndex -1: focus can rest on the form after Save or Discard removes the button that had it.
    <form ref={formRef} noValidate onSubmit={save} tabIndex={-1} className={`${form.form} ${styles.form}`}>
      <section className={styles.section} aria-labelledby="profile-food">
        <h2 id="profile-food" className={`${styles.heading} cond`}>
          Your food
        </h2>
        <div className={form.fields}>
          <div id={fieldId("diet")}>
            <DietQuestion legend="Diet" value={values.diet} onChange={pickDiet} error={errors.diet} />
          </div>
          <AllergyQuestion
            legend="Allergies"
            otherId={fieldId("otherAllergens")}
            allergens={values.allergens}
            other={values.otherAllergens}
            onAllergens={(allergens) => set("allergens", allergens)}
            onOther={(text) => set("otherAllergens", text)}
            onOtherBlur={() => checkOnBlur("otherAllergens")}
            error={errors.otherAllergens}
          />
          <TextArea
            id={fieldId("foodNotes")}
            label="Food notes"
            placeholder="For example: less oil, no mushrooms"
            rows={3}
            value={values.foodNotes}
            onChange={(event) => set("foodNotes", event.target.value)}
            onBlur={() => checkOnBlur("foodNotes")}
            error={errors.foodNotes}
          />
        </div>
      </section>

      <section className={styles.section} aria-labelledby="profile-delivery">
        <h2 id="profile-delivery" className={`${styles.heading} cond`}>
          Delivery
        </h2>
        <div className={form.fields}>
          <div className={form.row}>
            <Select
              id={fieldId("city")}
              label="City"
              required
              options={CITY_OPTIONS}
              autoComplete="address-level2"
              value={values.city}
              // The options are CITIES, so the value is always one of them.
              onChange={(event) => set("city", event.target.value as City)}
              error={errors.city}
              aria-describedby={[describedBy(fieldId("city"), undefined, errors.city), CITY_HELP_ID].filter(Boolean).join(" ")}
            />
            <TextField
              id={fieldId("address")}
              label="Address"
              placeholder="Flat, street, area"
              autoComplete="street-address"
              value={values.address}
              onChange={(event) => set("address", event.target.value)}
              onBlur={() => checkOnBlur("address")}
              error={errors.address}
            />
          </div>
          <p id={CITY_HELP_ID} className={form.help}>
            Changing the city changes which restaurants Genie can use.
          </p>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="profile-limits">
        <h2 id="profile-limits" className={`${styles.heading} cond`}>
          Limits
        </h2>
        <LimitFields
          idPrefix="profile"
          values={values}
          errors={errors}
          onChange={set}
          onNoLimit={(noLimit) => set("noEtaLimit", noLimit)}
          onBlur={checkOnBlur}
        />
      </section>

      <section className={styles.section} aria-labelledby="profile-account">
        <h2 id="profile-account" className={`${styles.heading} cond`}>
          Account
        </h2>
        <div className={form.row}>
          <TextField
            id={fieldId("name")}
            label="Name"
            autoComplete="name"
            value={values.name}
            onChange={(event) => set("name", event.target.value)}
            onBlur={() => checkOnBlur("name")}
            error={errors.name}
          />
          <div className={styles.email}>
            <p className={form.label}>Email</p>
            <p className={styles.emailText}>{profile.email}</p>
            <p className={form.help}>Email can’t be changed here.</p>
          </div>
        </div>
      </section>

      <McpSection announce={announce} />

      <section className={`${styles.section} ${styles.lastSection}`} aria-label="Log out">
        <div className={form.fields}>
          <div>
            <Button variant="secondary" busy={loggingOut} busyLabel="Logging out…" onClick={logOut}>
              Log out
            </Button>
          </div>
          {logoutFailed && <Notice kind="problem">Couldn’t log out. Check your connection and try again.</Notice>}
        </div>
      </section>

      {(dirty || justSaved || saving) && <SaveBar justSaved={justSaved && !dirty} saving={saving} problem={problem} onDiscard={discard} />}
    </form>
  );
}
