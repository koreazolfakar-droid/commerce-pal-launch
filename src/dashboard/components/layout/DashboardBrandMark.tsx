import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { cmsQueryOptions } from "@/lib/cmsQuery";

const DEFAULT_DASHBOARD_LOGO = "/logo.svg";

function LogoMark({ src }: { src: string }) {
  const [activeSrc, setActiveSrc] = useState(src);

  return (
    <div
      className={`dashboard-brand-mark grid shrink-0 place-items-center${activeSrc ? " dashboard-brand-mark--image" : ""}`}
      aria-hidden="true"
    >
      {activeSrc ? (
        <img
          src={activeSrc}
          alt=""
          width={32}
          height={32}
          className="dashboard-brand-image"
          referrerPolicy="no-referrer"
          onError={() =>
            setActiveSrc((current) =>
              current === DEFAULT_DASHBOARD_LOGO ? "" : DEFAULT_DASHBOARD_LOGO,
            )
          }
        />
      ) : (
        <span>SC</span>
      )}
    </div>
  );
}

export default function DashboardBrandMark() {
  const { data: cms } = useQuery(cmsQueryOptions());
  const configuredLogo = cms?.settings["logo_url"];
  let logoUrl = DEFAULT_DASHBOARD_LOGO;
  if (typeof configuredLogo === "string" && configuredLogo.trim()) {
    try {
      const url = new URL(configuredLogo.trim());
      if (url.protocol === "https:" || url.protocol === "http:") logoUrl = url.href;
    } catch {
      // Invalid settings must never prevent navigation from rendering.
    }
  }

  return <LogoMark key={logoUrl} src={logoUrl} />;
}
