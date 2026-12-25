import { useCustomerAuth } from "@/components/customer-auth/CustomerAuthProvider";
import { Button } from "@/components/ui/button";

import { useCareCopy } from "./useCareCopy";

export function CareSignInPrompt() {
  const { copy } = useCareCopy();
  const { openAuth } = useCustomerAuth();
  return (
    <section className="store-page-shell mx-auto max-w-md px-5 py-16 text-center">
      <h1 className="text-xl font-semibold tracking-tight">{copy["mine.title"]}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{copy["mine.signIn"]}</p>
      <Button type="button" className="mt-6 h-11" onClick={openAuth}>
        {copy["request.signIn"]}
      </Button>
    </section>
  );
}
