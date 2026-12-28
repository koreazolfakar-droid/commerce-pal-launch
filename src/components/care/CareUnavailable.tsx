import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { MessageCircle, Wrench } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cmsQueryOptions } from "@/lib/cmsQuery";
import { STORE_NAME } from "@/lib/storeConfig";
import { generalWhatsAppUrl } from "@/lib/whatsapp";

import { useCareCopy } from "./useCareCopy";

/** Shown on every Care address while its feature is off. Never a form. */
export function CareUnavailable() {
  const { copy } = useCareCopy();
  const { data: cms } = useQuery(cmsQueryOptions());
  const rawWhatsApp = cms?.settings["whatsapp_number"];
  const digits = typeof rawWhatsApp === "string" ? rawWhatsApp.replace(/\D/g, "") : "";
  const rawName = cms?.settings["site_name"];
  const storeName = typeof rawName === "string" && rawName.trim() ? rawName.trim() : STORE_NAME;

  return (
    <section
      className="store-page-shell mx-auto flex max-w-md flex-col items-center px-5 py-16 text-center sm:py-20"
      data-testid="care-unavailable"
    >
      <span className="grid h-12 w-12 place-items-center rounded-full bg-muted">
        <Wrench className="h-5 w-5 text-muted-foreground" aria-hidden="true" strokeWidth={1.8} />
      </span>
      <h1 className="store-page-title mt-5 text-xl font-semibold tracking-tight text-balance">
        {copy["unavailable.title"]}
      </h1>
      <p className="mt-2 text-sm text-muted-foreground text-pretty">{copy["unavailable.body"]}</p>
      <div className="mt-6 flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row">
        <Button asChild>
          <a
            href={generalWhatsAppUrl(digits || undefined, storeName)}
            target="_blank"
            rel="noopener noreferrer"
          >
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
            {copy["unavailable.whatsapp"]}
          </a>
        </Button>
        <Button asChild variant="outline">
          <Link to="/contact">{copy["unavailable.contact"]}</Link>
        </Button>
      </div>
    </section>
  );
}
