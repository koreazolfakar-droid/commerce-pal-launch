import { BadgeCheck, ExternalLink } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import Dialog from "@/dashboard/components/page/Dialog";
import Thumb from "@/dashboard/components/page/Thumb";
import { loadHomepagePreviewProducts, type PreviewProduct } from "@/dashboard/data/homepagePreview";
import {
  isSectionWithinSchedule,
  type DisplayMode,
  type HomepageSection,
} from "@/dashboard/data/homepageSections";
import { sectionName } from "@/dashboard/components/homepage/sectionText";
import { useLanguage } from "@/dashboard/i18n";
import { formatMoney } from "@/dashboard/lib/format";

const PRODUCT_TYPES = ["product-carousel", "featured-products", "collection", "collection-grid"];

function SectionProducts({ section }: { section: HomepageSection }) {
  const { t, lang } = useLanguage();
  const [products, setProducts] = useState<PreviewProduct[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setProducts(null);
    setFailed(false);
    loadHomepagePreviewProducts(section)
      .then((rows) => {
        if (!cancelled) setProducts(rows);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [section]);
  if (failed)
    return (
      <p role="alert" className="hp-draft-note">
        {lang === "ar"
          ? "ما قدرنا نحمّل المنتجات. سكّر المعاينة وافتحها من جديد."
          : "Unable to load products. Close and reopen the preview to retry."}
      </p>
    );
  if (!products)
    return (
      <p role="status" className="hp-draft-note">
        {t("Loading products…")}
      </p>
    );
  if (!products.length)
    return (
      <p className="hp-draft-note">
        {t("No matching active products. Choose an existing source.")}
      </p>
    );
  return (
    <ul className="hp-draft-grid">
      {products.map((product) => (
        <li key={product.id}>
          <Thumb src={product.image} size={64} />
          <bdi className="sc-one-line">{product.name}</bdi>
          <bdi className="sc-strong">{formatMoney(product.price, product.currency)}</bdi>
        </li>
      ))}
    </ul>
  );
}

/** A plain drawing of one section from what is typed now, saved or not. */
function HomepageSectionRenderer({ section }: { section: HomepageSection }) {
  const { lang } = useLanguage();
  const settings = section.settings;
  const media = String(settings.media ?? "");
  const words = (value: unknown) => (Array.isArray(value) ? value.map(String) : []);
  if (section.type === "announcement")
    return (
      <div className="hp-draft is-line" data-background="navy">
        <bdi>{section.title}</bdi> {section.buttonText ? <bdi>{section.buttonText}</bdi> : null}
      </div>
    );
  return (
    <div className="hp-draft" data-background={section.background} data-align={section.alignment}>
      <span className="hp-draft-tag">{sectionName(section, lang === "ar")}</span>
      <div className="hp-draft-text">
        {section.eyebrow ? <span className="hp-draft-small">{section.eyebrow}</span> : null}
        <h3 dir="auto">{section.title}</h3>
        {section.subtitle ? <p dir="auto">{section.subtitle}</p> : null}
        {section.description ? <p dir="auto">{section.description}</p> : null}
        {section.buttonText || section.secondaryButtonText ? (
          <div className="hp-draft-buttons">
            {section.buttonText ? <span>{section.buttonText}</span> : null}
            {section.secondaryButtonText ? <span>{section.secondaryButtonText}</span> : null}
          </div>
        ) : null}
      </div>
      {media ? (
        <img
          src={media}
          alt=""
          data-side={
            section.type === "image-text" && settings.imagePosition === "left" ? "left" : "right"
          }
        />
      ) : null}
      {section.type === "brands" || section.type === "categories" ? (
        <ul className="hp-draft-words">
          {words(section.type === "brands" ? settings.brands : settings.categories).map((word) => (
            <li key={word}>
              <bdi>{word}</bdi>
            </li>
          ))}
        </ul>
      ) : null}
      {PRODUCT_TYPES.includes(section.type) ? <SectionProducts section={section} /> : null}
      {section.type === "trust" ? (
        <ul className="hp-draft-words">
          {((settings.items as { title: string; description: string }[]) ?? []).map(
            (item, index) => (
              <li key={index}>
                <BadgeCheck aria-hidden="true" />
                <bdi className="sc-strong">{item.title}</bdi>
                <bdi>{item.description}</bdi>
              </li>
            ),
          )}
        </ul>
      ) : null}
      {section.type === "faq" ? (
        <dl className="hp-draft-faq">
          {((settings.items as { question: string; answer: string }[]) ?? []).map((item, index) => (
            <div key={index}>
              <dt dir="auto">{item.question}</dt>
              <dd dir="auto">{item.answer}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  );
}

/** What is typed now, before saving, by the rules of each device. */
export default function DraftPreview({
  sections,
  onClose,
}: {
  sections: HomepageSection[];
  onClose: () => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [mode, setMode] = useState<DisplayMode>("desktop");
  const visibleSections = useMemo(
    () =>
      sections.filter(
        (section) =>
          section.enabled &&
          section.showOnStorefront &&
          ((mode === "desktop" && section.showOnDesktop) ||
            (mode === "tablet" && section.showOnTablet) ||
            (mode === "mobile" && section.showOnMobile)) &&
          isSectionWithinSchedule(section),
      ),
    [sections, mode],
  );
  const modes: [DisplayMode, string][] = [
    ["desktop", ar ? "كمبيوتر" : "Desktop"],
    ["tablet", ar ? "تابلت" : "Tablet"],
    ["mobile", ar ? "تليفون" : "Mobile"],
  ];
  return (
    <Dialog
      wide
      title={t("Draft Preview")}
      subtitle={
        ar
          ? "رسم مبسّط لتعديلاتك قبل الحفظ، مع المسودات، حسب الجهاز."
          : "Preview reflects the current unsaved editor state and device visibility rules."
      }
      onClose={onClose}
      footer={
        <a href="/" target="_blank" rel="noopener noreferrer" className="sc-btn is-tall">
          <ExternalLink aria-hidden="true" />
          {ar ? "افتح المتجر الحالي" : "Open the store"}
        </a>
      }
    >
      <div className="hp-draft-modes">
        <div className="sc-seg" role="group" aria-label={ar ? "الجهاز" : "Device"}>
          {modes.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={mode === value}
              onClick={() => setMode(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="hp-draft-page" data-mode={mode}>
        {visibleSections.map((section) => (
          <HomepageSectionRenderer key={section.id} section={section} />
        ))}
        {!visibleSections.length ? (
          <p className="sc-empty">{t("No visible sections for this mode.")}</p>
        ) : null}
      </div>
    </Dialog>
  );
}
