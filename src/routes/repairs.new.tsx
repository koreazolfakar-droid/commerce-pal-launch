import { createFileRoute } from "@tanstack/react-router";

import { CareRequestWizard } from "@/components/care/request/CareRequestWizard";
import { StoreLayout } from "@/components/StoreLayout";
import { STORE_NAME } from "@/lib/storeConfig";

export const Route = createFileRoute("/repairs/new")({
  head: () => ({
    meta: [
      { title: `Request a repair — ${STORE_NAME}` },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: RequestRepairPage,
});

function RequestRepairPage() {
  return (
    <StoreLayout>
      <CareRequestWizard />
    </StoreLayout>
  );
}
