"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { buttonClass } from "@/components/ui/button-class";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { getProfile, type Profile } from "@/lib/client/api";
import { AccountShell } from "./AccountShell";
import { describeFailure } from "./failures";
import { BackIcon, PinIcon } from "./icons";
import { ProfileForm } from "./ProfileForm";
import { StatusRegion, useStatus } from "./StatusRegion";
import styles from "./ProfileScreen.module.css";

type Load = { state: "loading" } | { state: "failed" } | { state: "ready"; profile: Profile };

/** Profile: what Genie keeps to, connecting another app, and logging out (specs/profile.md). */
export function ProfileScreen() {
  const router = useRouter();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  // Goes up on Try again, which loads the profile again.
  const [attempt, setAttempt] = useState(0);
  const { status, announce } = useStatus();

  useEffect(() => {
    const controller = new AbortController();
    getProfile(controller.signal).then(
      ({ user }) => setLoad({ state: "ready", profile: user }),
      (error: unknown) => {
        const failure = describeFailure(error, navigator.onLine);
        if (failure.kind === "aborted") return; // this screen went away or started again
        if (failure.kind === "loggedOut") {
          router.replace("/login?next=/profile");
          return;
        }
        setLoad({ state: "failed" });
        announce("Couldn’t load your profile.");
      },
    );
    return () => controller.abort();
  }, [attempt, announce, router]);

  function tryAgain() {
    setLoad({ state: "loading" });
    setAttempt((count) => count + 1);
  }

  const profile = load.state === "ready" ? load.profile : null;

  return (
    <AccountShell
      width="wide"
      flushBottom
      headerMiddle={profile && <Address profile={profile} />}
      headerEnd={
        // A plain link, so the browser's leave-page prompt can protect unsaved changes.
        // On narrow phones it reads "Chat" to leave room for the address; the name stays "Back to chat".
        <a className={buttonClass("pill")} href="/chat" aria-label="Back to chat">
          <BackIcon />
          <span className={styles.backLong}>Back to chat</span>
          <span className={styles.backShort}>Chat</span>
        </a>
      }
      eyebrow={profile ? [profile.name, profile.email].filter(Boolean).join(" · ") : <span className={styles.skeletonEyebrow} aria-hidden="true" />}
      title="Your profile"
      lead="Genie keeps to these on every order."
    >
      <div>
        {load.state === "loading" && <ProfileSkeleton />}
        {load.state === "failed" && (
          <div className={styles.failed}>
            <Notice kind="box">Couldn’t load your profile. Try again.</Notice>
            <div>
              <Button variant="strong-outline" onClick={tryAgain}>
                Try again
              </Button>
            </div>
          </div>
        )}
        {profile && <ProfileForm profile={profile} onSaved={(user) => setLoad({ state: "ready", profile: user })} announce={announce} />}
      </div>
      <StatusRegion status={status} />
    </AccountShell>
  );
}

/** Where orders go, in the header: "B-14, Lajpat Nagar II, Delhi". It shows what is saved. */
function Address({ profile }: { profile: Profile }) {
  return (
    <p className={styles.address}>
      <PinIcon className={styles.pin} />
      <span className="sr-only">Delivering to </span>
      <span className={styles.addressText}>{[profile.address_line, profile.city].filter(Boolean).join(", ")}</span>
    </p>
  );
}

const SKELETON_SECTIONS = ["Your food", "Delivery", "Limits", "Account", "Use Twiggy from another app"];

/** While loading: the section headings, with grey bars where the values will be (specs/profile.md 3). */
function ProfileSkeleton() {
  return (
    <div className={styles.form} aria-busy="true">
      <p className="sr-only">Loading your profile…</p>
      {SKELETON_SECTIONS.map((title) => (
        <section key={title} className={styles.section}>
          <h2 className={`${styles.heading} cond`}>{title}</h2>
          <div className={styles.skeleton} aria-hidden="true">
            <span className={styles.placeholder} />
            <span className={`${styles.placeholder} ${styles.placeholderShort}`} />
          </div>
        </section>
      ))}
    </div>
  );
}
