import Pill, { type PillTone } from "@/dashboard/components/page/Pill";
import type { Invoice } from "@/dashboard/data/billing";
import { STATUS_LABELS } from "@/dashboard/lib/billingFormat";

/** Money still owed stands out; a void invoice steps back. */
const TONES: Record<Invoice["status"], PillTone> = {
  unpaid: "warn",
  partial: "warn",
  paid: "good",
  refunded: "neutral",
  void: "plain",
};

export default function InvoiceStatusPill({
  status,
  lang,
}: {
  status: Invoice["status"];
  lang: "en" | "ar";
}) {
  return <Pill tone={TONES[status] ?? "neutral"}>{STATUS_LABELS[status]?.[lang] ?? status}</Pill>;
}
