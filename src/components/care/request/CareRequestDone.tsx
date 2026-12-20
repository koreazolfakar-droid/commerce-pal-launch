import { Link } from "@tanstack/react-router";
import { Check, Copy } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { buildCareTrackingLink, storeCareTrack } from "@/lib/care/trackingLink";
import { SITE_URL } from "@/lib/seo";

import { useCareCopy } from "../useCareCopy";

/**
 * After sending. A guest sees the tracking code once, here only: it lives in
 * component state and is gone after a refresh.
 */
export function CareRequestDone({
  reference,
  trackingCode,
  trackingOn,
}: {
  reference: string;
  trackingCode: string | null;
  trackingOn: boolean;
}) {
  const { copy } = useCareCopy();
  const [copied, setCopied] = useState<"code" | "link" | null>(null);

  const copyText = async (text: string, what: "code" | "link") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
    } catch {
      setCopied(null);
    }
  };

  return (
    <section
      className="mx-auto grid max-w-xl gap-5"
      data-testid="care-request-done"
      aria-live="polite"
    >
      <span className="grid h-12 w-12 place-items-center rounded-full bg-emerald-500/10">
        <Check className="h-6 w-6 text-emerald-600" aria-hidden="true" strokeWidth={2.2} />
      </span>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{copy["request.doneTitle"]}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {trackingCode ? copy["request.doneBody"] : copy["request.doneSignedIn"]}
        </p>
      </div>
      <div className="rounded-xl border border-border bg-card p-4">
        <p className="text-xs text-muted-foreground">{copy["track.reference"]}</p>
        <p dir="ltr" className="mt-1 text-start font-mono text-lg font-semibold tracking-wide">
          {reference}
        </p>
      </div>

      {trackingCode ? (
        <div className="grid gap-3 rounded-xl border border-amber-500/40 bg-amber-500/5 p-4">
          <div>
            <p className="text-sm font-semibold">{copy["request.doneCodeTitle"]}</p>
            <p className="mt-1 text-sm text-muted-foreground">{copy["request.doneCodeBody"]}</p>
          </div>
          <p
            dir="ltr"
            className="select-all break-all text-start font-mono text-base font-semibold tracking-wide"
            data-testid="care-request-code"
          >
            {trackingCode}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-11"
              onClick={() => copyText(trackingCode, "code")}
            >
              <Copy className="h-4 w-4" aria-hidden="true" />
              {copied === "code" ? copy["request.copied"] : copy["request.copyCode"]}
            </Button>
            {trackingOn ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  className="h-11"
                  onClick={() =>
                    copyText(buildCareTrackingLink(SITE_URL, reference, trackingCode), "link")
                  }
                >
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  {copied === "link" ? copy["request.copied"] : copy["request.copyLink"]}
                </Button>
                <Button
                  type="button"
                  className="h-11"
                  onClick={() => {
                    storeCareTrack(window.sessionStorage, { reference, code: trackingCode });
                    window.location.assign("/repairs/track");
                  }}
                >
                  {copy["request.openTracking"]}
                </Button>
              </>
            ) : null}
          </div>
        </div>
      ) : (
        <Button asChild className="h-11 justify-self-start">
          <Link to="/my-repairs">{copy["request.viewInAccount"]}</Link>
        </Button>
      )}
    </section>
  );
}
