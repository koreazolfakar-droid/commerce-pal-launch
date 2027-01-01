import { Check, ChevronRight, ExternalLink, X } from "lucide-react";
import { useDashboardModal } from "@/dashboard/hooks/useDashboardModal";
import { useLanguage } from "@/dashboard/i18n";
import type {
  ProductReviewIssue,
  ProductReviewResult,
} from "@/dashboard/lib/productPublishReadiness";
import ProductFormMap, { type FormSection } from "./ProductFormMap";
import ProductPublishReview from "./ProductPublishReview";

export type ProductStep = { id: string; en: string; ar: string; complete: boolean };

/**
 * "Ready to publish?": the short list of steps with what is done and what
 * publishing still needs. Each step opens its section; the full checklist and
 * the publish review open in a side drawer.
 */
export default function ProductReviewStrip({
  result,
  steps,
  open,
  onOpenChange,
  onJumpToSection,
}: {
  result: ProductReviewResult;
  steps: ProductStep[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onJumpToSection: (sectionId: string) => void;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const done = steps.filter((step) => step.complete).length;
  const required = new Set(result.blockers.map((issue) => issue.sectionId));

  return (
    <section
      className="pf-strip"
      aria-label={ar ? "تقدّم المنتج وجاهزيته للنشر" : "Setup progress and publish readiness"}
      data-testid="product-review-strip"
    >
      <h2 className="pf-strip-title">{ar ? "جاهز للنشر؟" : "Ready to publish?"}</h2>
      <span className="pf-strip-setup" data-ready={result.canPublish || undefined}>
        {ar ? `${done} من ${steps.length}` : `${done} of ${steps.length}`}
        <span className="pf-strip-word">{ar ? " جاهزين" : " done"}</span>
      </span>
      <button
        type="button"
        className="pf-strip-open"
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="product-review-open"
        onClick={() => onOpenChange(true)}
      >
        {result.canPublish
          ? ar
            ? "كل اللائحة"
            : "Full checklist"
          : ar
            ? "شو ناقص؟"
            : "What is missing?"}
      </button>
      <span className="pf-strip-bar" aria-hidden="true">
        <span style={{ inlineSize: `${steps.length ? (done / steps.length) * 100 : 0}%` }} />
      </span>
      <ol className="pf-steps">
        {steps.map((step) => (
          <li key={step.id}>
            <button
              type="button"
              data-complete={step.complete}
              onClick={() => onJumpToSection(step.id)}
            >
              <span className="pf-step-mark" aria-hidden="true">
                {step.complete ? <Check /> : null}
              </span>
              <span className="pf-step-name">{ar ? step.ar : step.en}</span>
              {step.complete ? <span className="sr-only">{ar ? "خالص" : "Done"}</span> : null}
              {required.has(step.id) ? (
                <span className="pf-step-required">{ar ? "مطلوب" : "Required"}</span>
              ) : null}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** One row that goes to the first thing publishing still needs. */
export function ProductNextIssue({
  result,
  busy,
  onJumpToIssue,
}: {
  result: ProductReviewResult;
  busy: boolean;
  onJumpToIssue: (issue: ProductReviewIssue) => void;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const next = result.blockers[0];
  if (!next) return null;
  const nextTitle = ar ? next.titleAr : next.titleEn;
  return (
    <button
      type="button"
      className="pf-tool"
      disabled={busy}
      title={nextTitle}
      aria-label={ar ? `انتقل إلى الخانة: ${nextTitle}` : `Go to field: ${nextTitle}`}
      onClick={() => onJumpToIssue(next)}
    >
      <ExternalLink aria-hidden="true" />
      <span>{ar ? "انتقل إلى الخانة" : "Go to field"}</span>
      <ChevronRight className="dashboard-directional" aria-hidden="true" />
    </button>
  );
}

/** The full checklist and the publish review, beside the form instead of in it. */
export function ProductReviewDrawer({
  result,
  sections,
  open,
  busy,
  onOpenChange,
  onJumpToIssue,
  onJumpToSection,
  onConfirm,
}: {
  result: ProductReviewResult;
  sections: FormSection[];
  open: boolean;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onJumpToIssue: (issue: ProductReviewIssue) => void;
  onJumpToSection: (sectionId: string) => void;
  onConfirm: () => void;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const drawerRef = useDashboardModal(() => onOpenChange(false), open);

  // The drawer closes first: it gives focus back to the page and unlocks the
  // scroll, and only then can the page move to the field.
  const jump = (go: () => void) => {
    onOpenChange(false);
    requestAnimationFrame(go);
  };

  if (!open) return null;
  return (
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
  );
}
