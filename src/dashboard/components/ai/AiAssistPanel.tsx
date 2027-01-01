import { useDashboardModal } from "@/dashboard/hooks/useDashboardModal";
import { formCompletion, hasFieldChanged, mergeAiResponses } from "@/dashboard/ai/formFill";
import { useSay } from "@/dashboard/hooks/useSay";
import { useLanguage } from "@/dashboard/i18n";
import "./AiAssistPanel.css";
import Pill from "@/dashboard/components/page/Pill";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Loader2,
  Search,
  ShieldCheck,
  Sparkles,
  WandSparkles,
  X,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { toast } from "@/dashboard/lib/toast";

import { requestDashboardAiAssist } from "@/dashboard/ai/client";
import type {
  DashboardAiAction,
  DashboardAiEntity,
  DashboardAiFieldDefinition,
  DashboardAiResponse,
} from "@/dashboard/ai/types";

function comparableValue(value: string) {
  return value.replace(/\r\n?/g, "\n").trim();
}

function sameSuggestionValue(current: string, suggested: string) {
  return comparableValue(current) === comparableValue(suggested);
}

function contextStringList(context: Record<string, unknown> | undefined, key: string) {
  const value = context?.[key];
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function contextSlugs(context: Record<string, unknown> | undefined) {
  const keys = ["existingCategories", "existingBrands"];
  const slugs = new Set<string>();

  for (const key of keys) {
    const value = context?.[key];
    if (!Array.isArray(value)) continue;
    for (const item of value) {
      if (!item || typeof item !== "object") continue;
      const slug = (item as { slug?: unknown }).slug;
      if (typeof slug === "string" && slug.trim()) slugs.add(slug.trim().toLowerCase());
    }
  }

  return slugs;
}

function contextNames(context: Record<string, unknown> | undefined, key: string) {
  const value = context?.[key];
  if (!Array.isArray(value)) return new Set<string>();
  return new Set(
    value
      .map((item) =>
        item && typeof item === "object" ? (item as { name?: unknown }).name : undefined,
      )
      .filter((name): name is string => typeof name === "string" && Boolean(name.trim()))
      .map((name) => name.trim().toLocaleLowerCase()),
  );
}

function suggestionIssue({
  field,
  value,
  currentData,
  definition,
  context,
}: {
  field: string;
  value: string;
  currentData: Record<string, string>;
  definition: DashboardAiFieldDefinition;
  context?: Record<string, unknown>;
}) {
  const current = currentData[field] ?? "";
  if (sameSuggestionValue(current, value)) return "No change";

  const trimmed = value.trim();
  if (!trimmed) return "Empty suggestion";
  if (definition.maxLength && trimmed.length > definition.maxLength) {
    return `Exceeds the ${definition.maxLength}-character field limit`;
  }

  if (field === "slug") {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(trimmed)) {
      return "Slug must use lowercase letters, numbers, and single hyphens";
    }
    const currentSlug = current.trim().toLowerCase();
    const candidate = trimmed.toLowerCase();
    if (candidate !== currentSlug && contextSlugs(context).has(candidate)) {
      return "This slug is already used by another catalog entry";
    }
  }

  if (field === "icon") {
    const allowedIcons = contextStringList(context, "allowedIcons");
    if (allowedIcons.length && !allowedIcons.includes(trimmed)) {
      return "Unsupported dashboard icon";
    }
  }

  if (field === "website") {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        return "Website must use HTTP(S)";
      }
    } catch {
      return "Website is not a valid URL";
    }
  }

  return "";
}

export default function AiAssistPanel({
  entity,
  query: currentQuery,
  currentData,
  fields,
  categoryTemplates = [],
  context,
  onApply,
  compact = false,
  row = false,
  triggerLabel = "AI Assist",
  showSeoAction = true,
  disabled = false,
  openSignal = 0,
  openQuery = "",
}: {
  entity: DashboardAiEntity;
  query: string;
  currentData: Record<string, string>;
  fields: DashboardAiFieldDefinition[];
  categoryTemplates?: Array<{ name: string; fields: DashboardAiFieldDefinition[] }>;
  context?: Record<string, unknown>;
  onApply: (patch: Record<string, string>) => void;
  compact?: boolean;
  /** One line of a list of tools, with an arrow at its end. */
  row?: boolean;
  triggerLabel?: string;
  showSeoAction?: boolean;
  disabled?: boolean;
  /** Increment to open the assistant from another control (e.g. a page-level AI card). */
  openSignal?: number;
  /** The model name typed beside that control; the product's own name when empty. */
  openQuery?: string;
}) {
  const { t, lang } = useLanguage();
  // The service answers with fixed English lines; Arabic screens show their Arabic.
  const say = useSay();
  const [open, setOpen] = useState(false);
  const [researchQuery, setResearchQuery] = useState(currentQuery);
  const [sourceText, setSourceText] = useState("");
  const [referenceUrlText, setReferenceUrlText] = useState("");
  const [fillMode, setFillMode] = useState<"empty" | "all">("empty");
  const [requestError, setRequestError] = useState("");
  const [progress, setProgress] = useState({ completed: 0, total: 0 });
  const requestController = useRef<AbortController | null>(null);
  const requestValues = useRef<Record<string, string> | null>(null);
  const resultFillMode = useRef<"empty" | "all">("empty");
  const [loadingAction, setLoadingAction] = useState<DashboardAiAction | null>(null);
  const [result, setResult] = useState<DashboardAiResponse | null>(null);
  const [extraFields, setExtraFields] = useState<DashboardAiFieldDefinition[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useDashboardModal(() => setOpen(false), open);
  const queryInputRef = useRef<HTMLInputElement>(null);
  const requestIdRef = useRef(0);
  const lastOpenedQueryRef = useRef(currentQuery);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const lastOpenSignalRef = useRef(openSignal);
  const dialogTitleId = useId();

  const openPanel = (typed = "") => {
    const query = typed.trim() || currentQuery;
    const active = typeof document !== "undefined" ? document.activeElement : null;
    returnFocusRef.current =
      active instanceof HTMLElement && active !== document.body ? active : null;
    requestIdRef.current += 1;
    // Never silently reuse another product model's reference sheet or URLs.
    if (query.trim() !== lastOpenedQueryRef.current.trim()) {
      setSourceText("");
      setReferenceUrlText("");
      setFillMode("empty");
    }
    lastOpenedQueryRef.current = query;
    setResearchQuery(query);
    setRequestError("");
    requestValues.current = null;
    setLoadingAction(null);
    setResult(null);
    setExtraFields([]);
    setSelected(new Set());
    setOpen(true);
  };

  useEffect(
    () => () => {
      requestController.current?.abort();
      requestIdRef.current += 1;
    },
    [],
  );
  useEffect(() => {
    if (open) return;
    requestController.current?.abort();
    requestIdRef.current += 1;
    setLoadingAction(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const trigger = triggerRef.current;
    const frame = window.requestAnimationFrame(() => {
      queryInputRef.current?.focus();
    });

    return () => {
      window.cancelAnimationFrame(frame);
      const returnTarget = returnFocusRef.current;
      if (returnTarget && returnTarget !== trigger && returnTarget.isConnected)
        returnTarget.focus();
      else trigger?.focus();
    };
  }, [open]);

  useEffect(() => {
    if (openSignal === lastOpenSignalRef.current) return;
    lastOpenSignalRef.current = openSignal;
    if (!disabled && !open) openPanel(openQuery);
    // openPanel only reads the latest props; re-running on its identity would reopen the dialog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSignal]);

  const availableFields = useMemo(() => {
    const known = new Set(fields.map((field) => field.key));
    return [...fields, ...extraFields.filter((field) => !known.has(field.key))];
  }, [fields, extraFields]);
  const fieldMap = useMemo(
    () => new Map(availableFields.map((field) => [field.key, field] as const)),
    [availableFields],
  );

  const localIssue = (
    suggestion: DashboardAiResponse["suggestions"][number],
    definition: DashboardAiFieldDefinition,
  ) => {
    if (
      requestValues.current &&
      hasFieldChanged(suggestion.field, requestValues.current, currentData)
    )
      return "This field changed after research. Run the assistant again to avoid overwriting your edits.";
    if (resultFillMode.current === "empty" && (currentData[suggestion.field] ?? "").trim())
      return "Existing value is protected by fill-empty mode.";
    return suggestionIssue({
      field: suggestion.field,
      value: suggestion.value,
      currentData,
      definition,
      context,
    });
  };

  const eligibleSuggestions = (result?.suggestions ?? []).filter((item) => {
    const definition = fieldMap.get(item.field);
    return definition && item.decision !== "block" && !localIssue(item, definition);
  });
  const applicableSuggestions = eligibleSuggestions.filter(
    (item) =>
      !item.field.startsWith("spec__") ||
      Boolean((currentData.categoryName ?? "").trim()) ||
      selected.has("categoryName"),
  );
  const completion = formCompletion(availableFields, currentData, applicableSuggestions, selected);
  const orderedSuggestions = useMemo(() => {
    const order = new Map(availableFields.map((field, index) => [field.key, index] as const));
    return [...(result?.suggestions ?? [])].sort(
      (a, b) => (order.get(a.field) ?? 10000) - (order.get(b.field) ?? 10000),
    );
  }, [availableFields, result]);

  const run = async (action: DashboardAiAction) => {
    if (loadingAction) return;
    const referenceUrls = referenceUrlText
      .split(/\r?\n/)
      .map((url) => url.trim())
      .filter(Boolean);
    if (
      referenceUrls.length > 3 ||
      referenceUrls.some((value) => {
        try {
          const url = new URL(value);
          const host = url.hostname.toLowerCase();
          return (
            url.protocol !== "https:" ||
            !host.includes(".") ||
            host.includes(":") ||
            /^(?:\d{1,3}\.){3}\d{1,3}$/.test(host) ||
            /\.(?:local|internal|localhost|onion|test|invalid)$/.test(host) ||
            Boolean(url.username || url.password)
          );
        } catch {
          return true;
        }
      })
    ) {
      setRequestError(t("Enter up to three valid public HTTPS product page links, one per line."));
      return;
    }
    const requestId = ++requestIdRef.current;
    requestController.current?.abort();
    const controller = new AbortController();
    requestController.current = controller;
    requestValues.current = { ...currentData };
    resultFillMode.current = action === "research_fill" ? fillMode : "all";
    setLoadingAction(action);
    setRequestError("");
    setResult(null);
    setExtraFields([]);
    setSelected(new Set());
    setProgress({ completed: 0, total: 0 });
    try {
      let response = await requestDashboardAiAssist(
        {
          entity,
          action,
          query: researchQuery,
          sourceText,
          referenceUrls,
          language: lang,
          fillMode: action === "research_fill" ? fillMode : "all",
          currentData,
          fields,
          context,
        },
        {
          signal: controller.signal,
          onProgress: (completed, total) => {
            if (requestId === requestIdRef.current) setProgress({ completed, total });
          },
        },
      );
      if (requestId !== requestIdRef.current) return;
      // For a new product with no selected category, research category first,
      // then automatically fill the actual dashboard template for that category.
      // Both passes stay draft-only and the proposed category requires approval.
      let discoveredFields: DashboardAiFieldDefinition[] = [];
      if (
        entity === "product" &&
        action === "research_fill" &&
        !fields.some((field) => field.key.startsWith("spec__")) &&
        !(currentData.categoryName ?? "").trim()
      ) {
        const categorySuggestion = response.suggestions.find(
          (item) => item.field === "categoryName" && item.decision !== "block",
        );
        const categoryTemplate = categoryTemplates.find(
          (item) =>
            item.name.trim().toLocaleLowerCase() ===
            (categorySuggestion?.value ?? "").trim().toLocaleLowerCase(),
        );
        if (categoryTemplate?.fields.length) {
          discoveredFields = categoryTemplate.fields;
          const specifications = await requestDashboardAiAssist(
            {
              entity,
              action,
              query: researchQuery,
              sourceText,
              referenceUrls,
              language: lang,
              fillMode,
              // Keep the product identity so the specification pass researches the same model.
              currentData: {
                title: currentData.title ?? "",
                brandName: currentData.brandName ?? "",
                categoryName: categoryTemplate.name,
                ...Object.fromEntries(discoveredFields.map((field) => [field.key, ""])),
              },
              fields: discoveredFields,
              context: { ...context, selectedCategory: categoryTemplate.name },
            },
            {
              signal: controller.signal,
              onProgress: (completed, total) => {
                if (requestId === requestIdRef.current)
                  setProgress({ completed: completed + 1, total: total + 1 });
              },
            },
          );
          if (requestId !== requestIdRef.current) return;
          response = mergeAiResponses([response, specifications]);
        }
      }
      setExtraFields(discoveredFields);
      setResult(response);
      const discoveredMap = new Map(discoveredFields.map((field) => [field.key, field] as const));
      const knownBrands = contextNames(context, "availableBrands");
      // Pre-select draft copy and exact catalog matches so "Apply" works in one step.
      // Identifiers, specifications and blocked or high-risk values stay manual.
      const safeSuggestions = response.suggestions.filter((suggestion) => {
        const definition = discoveredMap.get(suggestion.field) ?? fieldMap.get(suggestion.field);
        if (!definition || suggestion.decision === "block" || localIssue(suggestion, definition))
          return false;
        if (suggestion.decision === "allow" && !definition.review) return true;
        const value = suggestion.value.trim().toLocaleLowerCase();
        if (suggestion.field === "brandName") return knownBrands.has(value);
        // A proposed category unlocks its specification template, so it stays an explicit choice.
        if (suggestion.field === "categoryName") return false;
        return (
          !definition.review && !suggestion.field.startsWith("spec__") && suggestion.risk !== "high"
        );
      });
      setSelected(new Set(safeSuggestions.map((suggestion) => suggestion.field)));
    } catch (cause) {
      if (requestId !== requestIdRef.current) return;
      if (!controller.signal.aborted)
        setRequestError(cause instanceof Error ? cause.message : "AI assistant failed.");
    } finally {
      if (requestId === requestIdRef.current) setLoadingAction(null);
    }
  };

  const applySelected = () => {
    if (!result) return;
    const patch: Record<string, string> = {};
    for (const suggestion of result.suggestions) {
      if (!selected.has(suggestion.field)) continue;
      if (
        suggestion.field.startsWith("spec__") &&
        !(currentData.categoryName ?? "").trim() &&
        !selected.has("categoryName")
      )
        continue;
      const definition = fieldMap.get(suggestion.field);
      if (!definition) continue;
      const issue = localIssue(suggestion, definition);
      if (!issue && suggestion.decision !== "block") {
        patch[suggestion.field] = suggestion.value;
      }
    }
    if (!Object.keys(patch).length) {
      toast.info(t("Select at least one AI suggestion."));
      return;
    }
    onApply(patch);
    toast.success(t("AI suggestions applied to the form. Review them before saving."));
    setOpen(false);
  };

  const fieldName = (definition: DashboardAiFieldDefinition) =>
    (lang === "ar" && definition.labelAr) || t(definition.label);
  const decisionCount = (decision: "allow" | "review" | "block") =>
    result?.suggestions.filter((item) => item.decision === decision).length ?? 0;
  const count = (items: number) => <bdi>{items}</bdi>;
  // A press beside the dialog must not throw away what was typed or researched.
  const started =
    Boolean(result || loadingAction) ||
    Boolean(sourceText.trim() || referenceUrlText.trim()) ||
    researchQuery.trim() !== lastOpenedQueryRef.current.trim();
  const identity = !result
    ? null
    : result.entityMatch.status === "exact" && result.grounded
      ? { level: "success", title: t("Exact entity verified") }
      : result.entityMatch.status === "exact"
        ? { level: "warning", title: t("Identity not web-verified") }
        : result.entityMatch.status === "partial"
          ? { level: "warning", title: t("Partial entity match") }
          : { level: "error", title: t("Entity uncertain") };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => openPanel()}
        className={row ? "pf-tool" : `sc-btn${compact ? "" : " is-tall"}`}
      >
        <Sparkles aria-hidden="true" />
        {row ? <span>{t(triggerLabel)}</span> : t(triggerLabel)}
        {row ? <ChevronRight className="dashboard-directional" aria-hidden="true" /> : null}
      </button>

      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              className="spacecall-ai-overlay"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget && !started) setOpen(false);
              }}
            >
              <div
                ref={panelRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={dialogTitleId}
                tabIndex={-1}
                dir={lang === "ar" ? "rtl" : "ltr"}
                className="dashboard-theme-scope dashboard-ai-dialog spacecall-ai-modal"
              >
                <div className="spacecall-ai-header">
                  <span className="spacecall-ai-mark" aria-hidden="true">
                    <Sparkles />
                  </span>
                  <div className="grow">
                    <h2 id={dialogTitleId}>{t("Research, fill and improve")}</h2>
                    <p>
                      {t(
                        "Research & Fill prepares safe draft suggestions. Nothing changes until Apply selected, and nothing is saved until you save the form.",
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label={t("Close AI assistant")}
                    className="sc-btn is-icon is-ghost"
                  >
                    <X aria-hidden="true" />
                  </button>
                </div>

                <div className="spacecall-ai-body overscroll-contain">
                  <div className="spacecall-ai-setup">
                    <label className="spacecall-ai-field">
                      <span>
                        {t(
                          entity === "product"
                            ? "Product name / exact model"
                            : "What should AI research?",
                        )}
                      </span>
                      <input
                        ref={queryInputRef}
                        maxLength={500}
                        dir={researchQuery ? "auto" : undefined}
                        value={researchQuery}
                        onChange={(event) => {
                          requestIdRef.current += 1;
                          requestController.current?.abort();
                          setResearchQuery(event.target.value);
                          setLoadingAction(null);
                          setResult(null);
                          setSelected(new Set());
                        }}
                        placeholder={t(
                          entity === "product"
                            ? "e.g. HONOR Play20C 4GB / 128GB"
                            : "Exact name or subject of the form",
                        )}
                      />
                    </label>
                    <button
                      type="button"
                      disabled={Boolean(loadingAction) || researchQuery.trim().length < 2}
                      onClick={() => void run("research_fill")}
                      className={`spacecall-ai-primary sc-btn is-tall${result ? "" : " is-primary"}`}
                    >
                      {loadingAction === "research_fill" ? (
                        <Loader2 className="animate-spin" aria-hidden="true" />
                      ) : (
                        <Search aria-hidden="true" />
                      )}
                      {t(result ? "Run again" : "Complete form")}
                    </button>
                  </div>
                  {entity === "product" && !result ? (
                    <p className="spacecall-ai-helper">
                      {t(
                        "Start with the exact product name, model and variant. The assistant will draft matching fields and flag anything without reliable evidence.",
                      )}
                    </p>
                  ) : null}

                  <details className="spacecall-ai-advanced sc-fold">
                    <summary>
                      {t("Advanced AI options (sources, mode and validation)")}
                      <ChevronDown aria-hidden="true" />
                    </summary>
                    <div>
                      <p className="spacecall-ai-helper">
                        {t(
                          "Optional: add an official specification sheet or source text for precise facts. A URL alone is not proof when live web retrieval is unavailable.",
                        )}
                      </p>
                      <label className="spacecall-ai-field">
                        <span>{t("Source information and specifications")}</span>
                        <textarea
                          aria-label={t("Source information and specifications")}
                          rows={5}
                          dir={sourceText ? "auto" : undefined}
                          value={sourceText}
                          maxLength={12000}
                          disabled={Boolean(loadingAction)}
                          onChange={(event) => {
                            setSourceText(event.target.value);
                            setResult(null);
                            setSelected(new Set());
                          }}
                          placeholder={t(
                            "Paste the product sheet, model details, specifications, or a brief describing what to fill.",
                          )}
                        />
                        <small>
                          {t(
                            "Reference text improves factual accuracy. Live web lookup depends on your AI provider.",
                          )}{" "}
                          <bdi dir="ltr" className="whitespace-nowrap">
                            {sourceText.length.toLocaleString("en")} / 12,000
                          </bdi>{" "}
                          ·{" "}
                          {t("Supplied information is shown separately from verified web sources.")}
                        </small>
                      </label>
                      <label className="spacecall-ai-field">
                        <span>{t("Product research pages (optional)")}</span>
                        <textarea
                          aria-label={t("Product research pages (optional)")}
                          dir="ltr"
                          rows={2}
                          maxLength={4500}
                          value={referenceUrlText}
                          disabled={Boolean(loadingAction)}
                          onChange={(event) => {
                            setReferenceUrlText(event.target.value);
                            setResult(null);
                            setSelected(new Set());
                          }}
                          placeholder="https://www.hihonor.com/..."
                        />
                        <small>
                          {t(
                            "Up to 3 HTTPS links. The Cloudflare model cannot open them; paste relevant product-sheet text above for factual extraction.",
                          )}
                        </small>
                      </label>
                      <fieldset className="spacecall-ai-field">
                        <legend>{t("Research & Fill behavior")}</legend>
                        <div className="spacecall-ai-modes">
                          {(["empty", "all"] as const).map((mode) => (
                            <label key={mode}>
                              <input
                                type="radio"
                                name={`${dialogTitleId}-fill-mode`}
                                value={mode}
                                checked={fillMode === mode}
                                disabled={Boolean(loadingAction)}
                                onChange={() => {
                                  setFillMode(mode);
                                  setResult(null);
                                  setSelected(new Set());
                                }}
                              />
                              {t(
                                mode === "empty"
                                  ? "Fill empty fields only"
                                  : "Also improve existing fields",
                              )}
                            </label>
                          ))}
                        </div>
                      </fieldset>
                      <div className="spacecall-ai-field" aria-label={t("Form completeness")}>
                        <div className="spacecall-ai-complete">
                          <span>{t("Form completeness")}</span>
                          <span role="status">
                            <bdi dir="ltr">
                              {completion.completed} / {completion.total}
                            </bdi>{" "}
                            {t("fields ready")}
                          </span>
                        </div>
                        <progress
                          max={Math.max(1, completion.total)}
                          value={completion.completed}
                        />
                        <small>
                          {t(
                            "Counts include current values and selected suggestions. Review factual values before saving.",
                          )}{" "}
                          {t("Tracks the content fields supported by this assistant.")}
                        </small>
                      </div>
                      {entity === "product" &&
                      !fields.some((field) => field.key.startsWith("spec__")) ? (
                        <p className="sc-notice" data-tone="neutral">
                          {t(
                            "Choose a product category first to let AI fill all matching specification fields.",
                          )}
                        </p>
                      ) : null}
                      <div className="spacecall-ai-actions">
                        {showSeoAction ? (
                          <ActionButton
                            label={t("Improve SEO")}
                            icon={<WandSparkles aria-hidden="true" />}
                            active={loadingAction === "seo"}
                            disabled={Boolean(loadingAction)}
                            onClick={() => void run("seo")}
                          />
                        ) : null}
                        <ActionButton
                          label={t("Validate")}
                          icon={<ShieldCheck aria-hidden="true" />}
                          active={loadingAction === "validate"}
                          disabled={Boolean(loadingAction)}
                          onClick={() => void run("validate")}
                        />
                      </div>
                    </div>
                  </details>

                  {requestError ? (
                    <div role="alert" className="spacecall-ai-error sc-notice" data-tone="bad">
                      {say(requestError)}
                    </div>
                  ) : null}
                  {loadingAction ? (
                    <div role="status" className="spacecall-ai-loading">
                      <Loader2 className="animate-spin" aria-hidden="true" />
                      <span className="grow">
                        {t("Completing all requested fields…")}{" "}
                        {progress.total > 1 ? (
                          <bdi dir="ltr">{`${progress.completed} / ${progress.total}`}</bdi>
                        ) : null}
                        <span className="spacecall-ai-loading-bar" aria-hidden="true">
                          <span
                            style={{
                              width: `${progress.total ? Math.max(8, (progress.completed / progress.total) * 100) : 8}%`,
                            }}
                          />
                        </span>
                      </span>
                    </div>
                  ) : null}

                  {result && identity ? (
                    <div className="spacecall-ai-results">
                      <div className="spacecall-ai-status-grid">
                        <div
                          data-level={result.grounded ? "success" : "warning"}
                          className="spacecall-ai-status"
                        >
                          {result.grounded ? (
                            <ShieldCheck aria-hidden="true" />
                          ) : (
                            <AlertTriangle aria-hidden="true" />
                          )}
                          <div className="grow">
                            <strong>
                              {result.grounded
                                ? t("Web research grounded")
                                : t("Web grounding unavailable")}
                            </strong>
                            {result.summary ? <p dir="auto">{say(result.summary)}</p> : null}
                          </div>
                        </div>
                        <div data-level={identity.level} className="spacecall-ai-status">
                          {identity.level === "success" ? (
                            <ShieldCheck aria-hidden="true" />
                          ) : (
                            <AlertTriangle aria-hidden="true" />
                          )}
                          <div className="grow">
                            <strong>{identity.title}</strong>
                            {result.entityMatch.canonicalName ? (
                              <p>
                                <bdi>{result.entityMatch.canonicalName}</bdi>
                              </p>
                            ) : null}
                            {result.entityMatch.reason ? (
                              <details>
                                <summary className="sc-link">{t("Review details")}</summary>
                                <p dir="auto">{say(result.entityMatch.reason)}</p>
                              </details>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      {!eligibleSuggestions.length ? (
                        <div role="status" className="spacecall-ai-empty-result sc-notice">
                          <span>
                            <strong className="block">
                              {t("AI could not prepare usable values for this product.")}
                            </strong>
                            {t(
                              "Live product research is limited for new or uncommon models. Open Advanced AI options and paste the official specification text or the manufacturer page link, then run again.",
                            )}
                          </span>
                        </div>
                      ) : null}
                      {extraFields.length ? (
                        <p className="sc-notice" data-tone="neutral">
                          {t(
                            "AI located a matching category template. Review the category selection together with its specifications before applying.",
                          )}
                        </p>
                      ) : null}
                      {result.warnings.length ? (
                        <details
                          className="spacecall-ai-warnings sc-fold"
                          open={!eligibleSuggestions.length}
                        >
                          <summary>
                            <span>
                              {t("Review warnings")} ({count(result.warnings.length)})
                            </span>
                            <ChevronDown aria-hidden="true" />
                          </summary>
                          <ul>
                            {result.warnings.map((warning, index) => (
                              <li key={index} dir="auto">
                                {say(warning)}
                              </li>
                            ))}
                          </ul>
                        </details>
                      ) : null}
                      {completion.missing.length > 0 ? (
                        <details className="spacecall-ai-missing sc-fold">
                          <summary>
                            <span>
                              {t("Fields still needing information")} (
                              {count(completion.missing.length)})
                            </span>
                            <ChevronDown aria-hidden="true" />
                          </summary>
                          <ul>
                            {completion.missing.map((field) => (
                              <li key={field.key}>
                                <strong>{fieldName(field)}</strong>
                                <span dir="auto">
                                  {say(
                                    result.missingFields?.find((item) => item.field === field.key)
                                      ?.reason ||
                                      "Add a reliable source, select a suggestion for review, or enter this value manually.",
                                  )}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </details>
                      ) : null}

                      <div className="spacecall-ai-metrics">
                        <span className="spacecall-ai-metric">
                          <strong>{decisionCount("allow") + decisionCount("review")}</strong>
                          {t("Suggested fields")}
                        </span>
                        <span className="spacecall-ai-metric">
                          <strong>{decisionCount("review")}</strong>
                          {t("Manual review")}
                        </span>
                        <span className="spacecall-ai-metric">
                          <strong>{decisionCount("block")}</strong>
                          {t("Blocked")}
                        </span>
                      </div>
                      <div className="spacecall-ai-selection">
                        <button
                          type="button"
                          className="sc-btn"
                          onClick={() =>
                            setSelected(
                              new Set(
                                eligibleSuggestions
                                  .filter(
                                    (item) =>
                                      item.decision === "allow" &&
                                      !fieldMap.get(item.field)?.review,
                                  )
                                  .map((item) => item.field),
                              ),
                            )
                          }
                        >
                          {t("Select safe suggestions")}
                        </button>
                        <button
                          type="button"
                          className="sc-btn"
                          onClick={() =>
                            setSelected(new Set(eligibleSuggestions.map((item) => item.field)))
                          }
                        >
                          {t("Select all for review")}
                        </button>
                        <button
                          type="button"
                          className="sc-btn is-ghost"
                          onClick={() => setSelected(new Set())}
                        >
                          {t("Clear selection")}
                        </button>
                        <span>
                          {count(selected.size)} {t("selected")}
                        </span>
                      </div>

                      <div className="spacecall-ai-suggestions">
                        {orderedSuggestions.map((suggestion, index) => {
                          const definition = fieldMap.get(suggestion.field);
                          if (!definition) return null;
                          const issue = localIssue(suggestion, definition);
                          const noChange =
                            issue === "No change" ||
                            suggestion.checks.includes(
                              "No meaningful change from the current value",
                            );
                          const blocked =
                            Boolean(issue) ||
                            suggestion.decision === "block" ||
                            (suggestion.field.startsWith("spec__") &&
                              !(currentData.categoryName ?? "").trim() &&
                              !selected.has("categoryName"));
                          const checked = !blocked && selected.has(suggestion.field);
                          const current = currentData[suggestion.field] ?? "";
                          const evidenceSources = result.sources.filter((source) =>
                            suggestion.sourceUrls.includes(source.url),
                          );
                          const sectionOf = (field?: DashboardAiFieldDefinition) =>
                            lang === "ar" ? field?.sectionAr || field?.section : field?.section;
                          const section = sectionOf(definition);
                          const previousSection = sectionOf(
                            index > 0
                              ? fieldMap.get(orderedSuggestions[index - 1].field)
                              : undefined,
                          );
                          return (
                            <div key={suggestion.field}>
                              {section && section !== previousSection ? <h3>{section}</h3> : null}
                              <label
                                data-ai-field={suggestion.field}
                                data-selected={checked}
                                data-disabled={blocked}
                                className="spacecall-ai-suggestion"
                              >
                                <input
                                  type="checkbox"
                                  aria-label={fieldName(definition)}
                                  checked={checked}
                                  disabled={blocked}
                                  onChange={() =>
                                    setSelected((before) => {
                                      const next = new Set(before);
                                      if (next.has(suggestion.field)) next.delete(suggestion.field);
                                      else next.add(suggestion.field);
                                      return next;
                                    })
                                  }
                                  className="sc-check"
                                />
                                <div className="grow">
                                  <div className="spacecall-ai-suggestion-heading">
                                    <strong>{fieldName(definition)}</strong>
                                    <Pill
                                      tone={
                                        noChange
                                          ? "neutral"
                                          : suggestion.decision === "allow"
                                            ? "good"
                                            : suggestion.decision === "block"
                                              ? "bad"
                                              : "warn"
                                      }
                                    >
                                      {noChange
                                        ? t("No meaningful change")
                                        : suggestion.decision === "allow"
                                          ? t("Safe to apply")
                                          : suggestion.decision === "block"
                                            ? t("Blocked")
                                            : t("Review")}
                                    </Pill>
                                    <span className="spacecall-ai-risk" data-risk={suggestion.risk}>
                                      {t(`${suggestion.risk} risk`)}
                                    </span>
                                    {!noChange ? (
                                      <bdi dir="ltr" className="sc-muted">
                                        {Math.round(suggestion.confidence * 100)}%
                                      </bdi>
                                    ) : null}
                                  </div>
                                  {current ? (
                                    <p className="sc-muted">
                                      {t("Current:")} <bdi>{current}</bdi>
                                    </p>
                                  ) : null}
                                  <div dir="auto" className="spacecall-ai-suggestion-value">
                                    {suggestion.value}
                                  </div>
                                  {suggestion.inputQuote ? (
                                    <blockquote>
                                      <strong>{t("From supplied information")}</strong>
                                      <p dir="auto">{suggestion.inputQuote}</p>
                                    </blockquote>
                                  ) : null}
                                  {suggestion.reason ? (
                                    <p className="sc-muted" dir="auto">
                                      {say(suggestion.reason)}
                                    </p>
                                  ) : null}
                                  {evidenceSources.length ? (
                                    <div className="spacecall-ai-evidence">
                                      {evidenceSources.map((source) => (
                                        <a
                                          key={source.url}
                                          href={source.url}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="sc-link"
                                          onClick={(event) => event.stopPropagation()}
                                        >
                                          {t("Evidence")}
                                          {source.official ? t(" · Official") : ""}
                                          <ExternalLink aria-hidden="true" />
                                        </a>
                                      ))}
                                    </div>
                                  ) : null}
                                  {suggestion.checks.length ? (
                                    <ul className="sc-muted">
                                      {suggestion.checks.map((check, checkIndex) => (
                                        <li key={checkIndex} dir="auto">
                                          {say(check)}
                                        </li>
                                      ))}
                                    </ul>
                                  ) : null}
                                  {issue && !noChange ? (
                                    <p className="spacecall-ai-note" data-tone="bad">
                                      {say(issue).replace(/\.$/, "")}
                                      {t(". This suggestion cannot be applied.")}
                                    </p>
                                  ) : null}
                                  {definition.review ? (
                                    <p className="spacecall-ai-note">
                                      {t("This field always requires manual review.")}
                                    </p>
                                  ) : null}
                                </div>
                              </label>
                            </div>
                          );
                        })}
                        {!result.suggestions.length ? (
                          <p className="spacecall-ai-empty">
                            {t("No field changes were suggested.")}
                          </p>
                        ) : null}
                      </div>

                      {result.sources.length ? (
                        <div className="spacecall-ai-sources">
                          <h3>{t("Research sources")}</h3>
                          {result.sources.slice(0, 8).map((source, index) => (
                            <a
                              key={source.url + index}
                              href={source.url}
                              target="_blank"
                              rel="noreferrer"
                            >
                              <span className="grow" dir="auto">
                                {source.title || source.url}
                              </span>
                              {source.official ? <Pill tone="good">{t("Official")}</Pill> : null}
                              <bdi dir="ltr" className="sc-muted">
                                {Math.round(source.quality * 100)}%
                              </bdi>
                              <ExternalLink aria-hidden="true" />
                            </a>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div className="spacecall-ai-footer">
                  <p>
                    {t(
                      "Apply selected changes draft fields only. Save remains manual; stock, price, permissions, and order state stay protected.",
                    )}
                  </p>
                  <button
                    type="button"
                    onClick={applySelected}
                    disabled={
                      !result ||
                      !applicableSuggestions.some((item) => selected.has(item.field)) ||
                      Boolean(loadingAction)
                    }
                    className={`spacecall-ai-apply sc-btn is-tall${result ? " is-primary" : ""}`}
                  >
                    <Check aria-hidden="true" />
                    <span>
                      {t("Apply selected")} (
                      {count(
                        applicableSuggestions.filter((item) => selected.has(item.field)).length,
                      )}
                      )
                    </span>
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

function ActionButton({
  label,
  icon,
  active,
  disabled,
  onClick,
}: {
  label: string;
  icon: ReactNode;
  active: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="sc-btn is-tall">
      {active ? <Loader2 className="animate-spin" aria-hidden="true" /> : icon}
      {label}
    </button>
  );
}
