// What a customer sees for each repair status (design spec 6.7). A device
// that was rejected, unrepairable or cancelled is never shown as fixed.
// Framework-free.

export const CUSTOMER_STAGES = ["received", "checking", "repairing", "ready", "collected"] as const;

const STATUS_STAGE = {
  requested: 0,
  received: 1,
  inspection: 2,
  awaiting_approval: 2,
  waiting_parts: 3,
  in_repair: 3,
  quality_control: 3,
  ready_for_pickup: 4,
  delivered: 5,
  on_hold: null,
  rejected: null,
  unrepairable: null,
  cancelled: null,
} as const satisfies Record<string, number | null>;

export type CareRepairStatus = keyof typeof STATUS_STAGE;
export type CustomerStatusKey =
  CareRepairStatus | "unrepaired_ready" | "unrepaired_collected" | "unknown";
export type UnrepairedReason = "rejected" | "unrepairable" | "cancelled";

export const CUSTOMER_STATUS_KEYS = [
  ...(Object.keys(STATUS_STAGE) as CareRepairStatus[]),
  "unrepaired_ready",
  "unrepaired_collected",
  "unknown",
] as const satisfies readonly CustomerStatusKey[];

const UNREPAIRED: readonly string[] = ["rejected", "unrepairable", "cancelled"];

export type CustomerStatusView = {
  key: CustomerStatusKey;
  /** 0 before the progress bar, 1–5 on it, null for exceptions and unrepaired outcomes. */
  stage: number | null;
  reason: UnrepairedReason | null;
};

export function customerStatusView(
  status: string,
  timeline: readonly { status: string }[],
): CustomerStatusView {
  if (!Object.prototype.hasOwnProperty.call(STATUS_STAGE, status))
    return { key: "unknown", stage: null, reason: null };
  if (status === "ready_for_pickup" || status === "delivered") {
    const outcome = [...timeline].reverse().find((item) => UNREPAIRED.includes(item.status));
    if (outcome) {
      return {
        key: status === "delivered" ? "unrepaired_collected" : "unrepaired_ready",
        stage: null,
        reason: outcome.status as UnrepairedReason,
      };
    }
  }
  return {
    key: status as CareRepairStatus,
    stage: STATUS_STAGE[status as CareRepairStatus],
    reason: null,
  };
}
