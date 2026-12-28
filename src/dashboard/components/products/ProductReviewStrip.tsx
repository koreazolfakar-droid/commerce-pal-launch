import { AlertCircle, CheckCircle2, ExternalLink, ListChecks, X } from "lucide-react";
import { useDashboardModal } from "@/dashboard/hooks/useDashboardModal";
import { useLanguage } from "@/dashboard/i18n";
import type { ProductReviewIssue, ProductReviewResult } from "@/dashboard/lib/productPublishReadiness";
import ProductFormMap, { formSectionProgress, type FormSection } from "./ProductFormMap";
import ProductPublishReview from "./ProductPublishReview";

/**
 * Setup progress and publish readiness on one line. The full checklist and the
 * setup guide open in a side drawer, so they never push the form down.
 */
export default function ProductReviewStrip({
  result,
  sections,
  open,
  busy,
  published,
  onOpenChange,
  onJumpToIssue,
  onJumpToSection,
  onConfirm,
}: {
  result: ProductReviewResult;
  sections: FormSection[];
  open: boolean;
  busy: boolean;
  /** Already in the store: there is nothing to confirm. */
  published: boolean;
  onOpenChange: (open: boolean) => void;
  onJumpToIssue: (issue: ProductReviewIssue) => void;
  onJumpToSection: (sectionId: string) => void;
  onConfirm: () => void;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const drawerRef = useDashboardModal(() => onOpenChange(false), open);
  const { prepared, total } = formSectionProgress(sections);
  const next = result.blockers[0];
  const nextTitle = next ? (ar ? next.titleAr : next.titleEn) : "";

  // The drawer closes first: it gives focus back to the page and unlocks the
  // scroll, and only then can the page move to the field.
  const jump = (go: () => void) => {
    onOpenChange(false);
    requestAnimationFrame(go);
  };

  return (
    <>
      <section
        className="pf-strip"
        aria-label={ar ? "تقدّم المنتج وجاهزيته للنشر" : "Setup progress and publish readiness"}
        data-testid="product-review-strip"
      >
        <span className="pf-strip-setup">
          {ar ? "التعبئة" : "Setup"} <bdi dir="ltr">{prepared}/{total}</bdi>
          <span className="pf-strip-bar" aria-hidden="true">
            <span style={{ inlineSize: `${total ? (prepared / total) * 100 : 0}%` }} />
          </span>
        </span>
        {published && !result.blockers.length ? null : (
        <span className="pf-strip-counts" data-blocked={result.blockers.length > 0}>
          {result.blockers.length
            ? <AlertCircle aria-hidden="true" className="size-4" />
            : <CheckCircle2 aria-hidden="true" className="size-4" />}
          {result.blockers.length
            ? published
              ? ar ? <>مطلوب تصحيحه <strong>{result.blockers.length}</strong></> : <><strong>{result.blockers.length}</strong> to fix</>
              : ar ? <>موانع نشر <strong>{result.blockers.length}</strong></> : <><strong>{result.blockers.length}</strong> to fix before publishing</>
            : ar ? "جاهز للنشر" : "Ready to publish"}
        </span>
        )}
        <span className="pf-strip-actions">
          <button
            type="button"
            className="pf-quiet"
            aria-haspopup="dialog"
            aria-expanded={open}
            data-testid="product-review-open"
            onClick={() => onOpenChange(true)}
          >
            <ListChecks aria-hidden="true" className="size-4" />
            {ar ? "عرض القائمة" : "View checklist"}
          </button>
          {next ? (
            <button
              type="button"
              className="pf-quiet pf-quiet-accent"
              disabled={busy}
              title={nextTitle}
              aria-label={ar ? `انتقل إلى الخانة: ${nextTitle}` : `Go to field: ${nextTitle}`}
              onClick={() => onJumpToIssue(next)}
            >
              {ar ? "انتقل إلى الخانة" : "Go to field"}
              <ExternalLink aria-hidden="true" className="size-3.5" />
            </button>
          ) : null}
        </span>
      </section>

      {open ? (
        <div
          className="pf-drawer-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) onOpenChange(false);
          }}
        >
          <div
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="product-review-drawer-title"
            tabIndex={-1}
            className="pf-drawer"
            data-testid="product-review-drawer"
          >
            <div className="pf-drawer-head">
              <h2 id="product-review-drawer-title">{ar ? "قائمة المنتج" : "Product checklist"}</h2>
              <button
                type="button"
                className="pf-drawer-close"
                aria-label={ar ? "إغلاق القائمة" : "Close checklist"}
                onClick={() => onOpenChange(false)}
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </div>
            <div className="pf-drawer-body">
              <ProductPublishReview
                result={result}
                busy={busy}
                published={published}
                onJump={(issue) => jump(() => onJumpToIssue(issue))}
                onConfirm={onConfirm}
              />
              <ProductFormMap
                sections={sections}
                onJump={(sectionId) => jump(() => onJumpToSection(sectionId))}
              />
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
