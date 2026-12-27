import { useRef, type ReactNode } from "react";
import { useKeepEndInView } from "./useKeepEndInView";
import styles from "./Dock.module.css";

type Props = {
  /** "text": the composer. "voice": the genie takes its place in the same dock (specs/genie-voice.md). */
  mode: "text" | "voice";
  /** A spoken yes is waiting to be sent. */
  holding: boolean;
  /** The phone tray bar, shown above the composer. */
  tray: ReactNode;
  composer: ReactNode;
  /** GenieStage. It must stay a direct child of the dock (HoldStrip looks for the dock there). */
  voiceStage: ReactNode;
};

/** The bottom of the chat column: sticky at the bottom of the screen on phones. */
export function Dock({ mode, holding, tray, composer, voiceStage }: Props) {
  const dock = useRef<HTMLDivElement>(null);
  useKeepEndInView(dock, holding);
  return (
    <div ref={dock} className={styles.dock}>
      {tray}
      {mode === "voice" ? voiceStage : composer}
    </div>
  );
}
