import DashboardConfirmDialog from "@/dashboard/components/DashboardConfirmDialog";
import { useLanguage } from "@/dashboard/i18n";

/** Asks before a customer gets the "blocked" mark, and says what the mark does. */
export default function BlockCustomerDialog({
  open,
  name,
  pending,
  onClose,
  onConfirm,
}: {
  open: boolean;
  name: string;
  pending: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  return (
    <DashboardConfirmDialog
      open={open}
      title={ar ? `حظر \u2068${name}\u2069؟` : `Block ${name}?`}
      description={
        ar
          ? "رح يتعلّم كمحظور بلائحة العملاء ليعرف الفريق. هالعلامة ما بتمنعه يعمل طلب من المتجر، وفيك تشيلها بأي وقت."
          : "The customer will be marked as blocked for your team. The mark does not stop orders from the store, and you can remove it at any time."
      }
      confirmLabel={ar ? "حظر" : t("Block customer")}
      pendingLabel={ar ? "جارٍ الحفظ…" : "Saving…"}
      destructive
      pending={pending}
      onClose={onClose}
      onConfirm={onConfirm}
    />
  );
}
