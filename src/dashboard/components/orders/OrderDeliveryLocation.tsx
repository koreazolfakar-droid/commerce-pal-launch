import { Copy, MapPin, Navigation } from "lucide-react";
import { toast } from "@/dashboard/lib/toast";
import { useLanguage } from "@/dashboard/i18n";
import {
  formatOrderCoordinates,
  orderLocationDirectionsUrl,
  orderLocationMapUrl,
  parseOrderDeliveryLocation,
} from "@/dashboard/lib/orderDeliveryLocation";

export function OrderDeliveryLocation({
  value,
  compact = false,
}: {
  value: unknown;
  compact?: boolean;
}) {
  const { t } = useLanguage();
  const coordinates = parseOrderDeliveryLocation(value);

  if (!coordinates) {
    return (
      <p data-testid="order-location-missing" className="sc-od-muted m-0 text-xs">
        {t("Customer did not share a map location.")}
      </p>
    );
  }

  const copyCoordinates = async () => {
    try {
      await navigator.clipboard.writeText(formatOrderCoordinates(coordinates));
      toast.success(t("Coordinates copied."));
    } catch {
      toast.error(t("Could not copy coordinates."));
    }
  };

  return (
    <section data-testid="order-delivery-location" className="sc-od-location">
      <div className="sc-od-location-head">
        <strong>
          <MapPin className="size-4" aria-hidden="true" />
          {t("Delivery pin")}
        </strong>
        {coordinates.accuracy !== null ? (
          <span className="sc-od-num">
            {t("Location accuracy")}: <bdi dir="ltr">±{Math.round(coordinates.accuracy)} m</bdi>
          </span>
        ) : null}
      </div>

      <iframe
        src={orderLocationMapUrl(coordinates)}
        title={t("Delivery map")}
        className={compact ? "h-40" : "h-48 sm:h-56"}
        loading="lazy"
        referrerPolicy="no-referrer"
        allowFullScreen
      />

      <div className="sc-od-actions">
        <a
          href={orderLocationDirectionsUrl(coordinates)}
          target="_blank"
          rel="noopener noreferrer"
          className="sc-od-btn"
          data-testid="order-location-directions"
        >
          <Navigation aria-hidden="true" />
          {t("Get directions")}
        </a>
        <button
          type="button"
          onClick={() => void copyCoordinates()}
          className="sc-od-btn"
          data-testid="order-location-copy"
        >
          <Copy aria-hidden="true" />
          {t("Copy coordinates")}
        </button>
      </div>
      <p className="sc-od-muted sc-od-num m-0 text-xs">
        <bdi dir="ltr">{formatOrderCoordinates(coordinates)}</bdi>
      </p>
    </section>
  );
}
