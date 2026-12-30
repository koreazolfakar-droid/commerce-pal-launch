import type { ReactNode } from "react";

export type PillTone = "info" | "neutral" | "warn" | "good" | "bad" | "plain";

/** A state in one word with its colour dot; "plain" has no tint (Unpaid, Same as before). */
export default function Pill({ tone, children }: { tone: PillTone; children: ReactNode }) {
  return (
    <span className="sc-pill" data-pill={tone}>
      {children}
    </span>
  );
}
