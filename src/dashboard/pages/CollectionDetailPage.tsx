import "@/dashboard/styles/catalog.css";
import "@/dashboard/styles/collections.css";
import { ExternalLink, Loader2, Save, Trash2 } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { useLocation } from "wouter";
import DashboardConfirmDialog from "@/dashboard/components/DashboardConfirmDialog";
import DashboardLoadError from "@/dashboard/components/DashboardLoadError";
import ContentAiAssist from "@/dashboard/components/ai/ContentAiAssist";
import CollectionDetails from "@/dashboard/components/collections/CollectionDetails";
import CollectionProducts from "@/dashboard/components/collections/CollectionProducts";
import { useCollectionText } from "@/dashboard/components/collections/useCollectionText";
import {
  deleteDashboardCollection,
  getDashboardCollection,
  updateDashboardCollection,
  type DashboardCollectionListItem,
} from "@/dashboard/data/collections";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { mergeCollectionEdits } from "@/dashboard/lib/collectionEdits";
import { CollectionError, collectionErrorCode } from "@/dashboard/lib/collectionErrors";
import {
  changedCollectionFields,
  collectionFieldErrors,
  collectionInput,
  EMPTY_COLLECTION,
  storedCollectionInput,
  type CollectionFieldErrors,
  type CollectionInput,
} from "@/dashboard/lib/collectionForm";
import { formatDateTime, formatShortTime } from "@/dashboard/lib/format";
import { dashboardListHref } from "@/dashboard/lib/listContext";
import { useDashboardRecordLabel } from "@/dashboard/lib/recordLabel";
import { toast } from "@/dashboard/lib/toast";

type Tab = "details" | "products";
const TABS: readonly Tab[] = ["details", "products"];
const FIELD_LABELS: Record<keyof CollectionInput, string> = {
  title: "Title",
  titleAr: "Arabic title",
  handle: "Handle",
  description: "Description",
  imageUrl: "Image URL",
  isActive: "Active",
  isFeatured: "Featured",
  seoTitle: "SEO title",
  seoDescription: "SEO description",
};

/** One editor for each collection, so nothing of the previous one can be saved into the next. */
export default function CollectionDetailPage({ id }: { id: string }) {
  return <CollectionEditor key={id} id={id} />;
}

function CollectionEditor({ id }: { id: string }) {
  const { t, tr, lang, message } = useCollectionText();
  const [, navigate] = useLocation();
  const [tab, setTab] = useDashboardQueryState<Tab>("tab", "details", TABS);
  const [collection, setCollection] = useState<DashboardCollectionListItem | null>(null);
  useDashboardRecordLabel(
    collection && tr(collection.title, collection.titleAr || collection.title),
  );
  const [form, setForm] = useState<CollectionInput>(EMPTY_COLLECTION);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [showAllErrors, setShowAllErrors] = useState(false);
  const [refused, setRefused] = useState<{
    form: CollectionInput;
    errors: CollectionFieldErrors;
  }>();
  /** Set while someone else's save waits for a decision. */
  const [conflict, setConflict] = useState<DashboardCollectionListItem | null>(null);
  /** What the last save sent when no answer came back. */
  const [unconfirmed, setUnconfirmed] = useState<CollectionInput | null>(null);
  const mounted = useRef(true);
  const lock = useRef(false);
  const attention = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const show = useCallback((next: DashboardCollectionListItem) => {
    setCollection(next);
    setForm(collectionInput(next));
    setConflict(null);
    setUnconfirmed(null);
    setShowAllErrors(false);
    setRefused(undefined);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const next = await getDashboardCollection(id);
      if (!mounted.current) return;
      if (next) show(next);
      else setCollection(null);
    } catch (cause) {
      if (mounted.current) {
        setLoadError(cause instanceof Error ? cause.message : "Unable to load collection.");
      }
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [id, show]);

  useEffect(() => {
    void load();
  }, [load]);

  // "Add products" on the list page opens this address.
  useEffect(() => {
    if (!collection || window.location.hash !== "#add-products") return;
    window.history.replaceState(
      window.history.state,
      "",
      window.location.pathname + window.location.search,
    );
    setTab("products");
    setPicking(true);
  }, [collection, setTab]);

  const saved = useMemo(
    () => (collection ? collectionInput(collection) : form),
    [collection, form],
  );
  const changed = changedCollectionFields(form, saved);
  const dirty = Boolean(collection) && changed.length > 0;
  const errors = useMemo<CollectionFieldErrors>(
    () => ({
      ...collectionFieldErrors(form, saved),
      // What only the database can know, until that field is edited.
      ...Object.fromEntries(
        Object.entries(refused?.errors ?? {}).filter(
          ([key]) =>
            refused?.form[key as keyof CollectionInput] === form[key as keyof CollectionInput],
        ),
      ),
    }),
    [form, refused, saved],
  );
  const busy = savingProfile || deleting;
  const markSaved = useDashboardUnsavedChanges(dirty || savingProfile);
  const edit = (patch: Partial<CollectionInput>) =>
    setForm((current) => ({ ...current, ...patch }));

  const showProblem = (problems: CollectionFieldErrors) => {
    setShowAllErrors(true);
    setTab("details");
    const [first] = Object.keys(problems);
    window.requestAnimationFrame(() => {
      const field = page.current?.querySelector<HTMLElement>(
        `[data-field="${first}"] :is(input, textarea)`,
      );
      field?.focus();
    });
  };
  const showNotice = () =>
    window.requestAnimationFrame(() => {
      attention.current?.focus({ preventScroll: true });
      attention.current?.scrollIntoView({ block: "nearest" });
    });

  /**
   * After a lost answer: what does the database have? Returns the version to
   * continue from, or null when someone else's change needs a decision first.
   */
  const reconcile = async (opened: DashboardCollectionListItem, sent: CollectionInput) => {
    const latest = await getDashboardCollection(id);
    if (!latest) throw new CollectionError("missing", "This collection no longer exists.");
    setUnconfirmed(null);
    const arrived = !changedCollectionFields(collectionInput(latest), sent).length;
    if (arrived || latest.version === opened.version) return { latest, arrived };
    setConflict(latest);
    return null;
  };

  const saveProfile = async () => {
    if (!collection || lock.current || !dirty) return;
    if (conflict) return showNotice();
    if (Object.keys(errors).length) return showProblem(errors);
    lock.current = true;
    const focused = document.activeElement;
    setSavingProfile(true);
    const wanted = storedCollectionInput(form, saved);
    let opened = collection;
    const finish = (next: DashboardCollectionListItem) => {
      show(next);
      toast.success("Collection saved.");
    };
    try {
      if (unconfirmed) {
        const known = await reconcile(opened, unconfirmed);
        if (!known) return showNotice();
        opened = known.latest;
      }
      const next = await updateDashboardCollection(id, wanted, opened.version);
      if (mounted.current) finish({ ...opened, ...next });
    } catch (cause) {
      if (!mounted.current) return;
      const code = collectionErrorCode(cause);
      if (code === "unconfirmed") {
        setUnconfirmed(wanted);
        try {
          const known = await reconcile(opened, wanted);
          if (!mounted.current) return;
          if (known?.arrived) return finish(known.latest);
          if (known) toast.error("The connection was lost and nothing was saved. Try again.");
        } catch {
          // Still no connection. The notice explains it and "Save" checks first.
        }
        showNotice();
      } else if (code === "conflict") {
        const latest = await getDashboardCollection(id).catch(() => null);
        if (latest && mounted.current) setConflict(latest);
        else toast.error(cause instanceof Error ? cause.message : "Save failed.");
        showNotice();
      } else if (cause instanceof CollectionError && cause.field) {
        const problems = { [cause.field]: cause.message };
        setRefused({ form, errors: problems });
        showProblem(problems);
      } else {
        toast.error(cause instanceof Error ? cause.message : "Save failed.");
      }
    } finally {
      lock.current = false;
      if (mounted.current) {
        setSavingProfile(false);
        // The fields and buttons were off while saving, and an element that is off loses the focus.
        window.requestAnimationFrame(() => {
          if (document.activeElement !== document.body) return;
          if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
          if (document.activeElement === document.body) {
            heading.current?.focus({ preventScroll: true });
          }
        });
      }
    }
  };

  const keepMyEdits = () => {
    if (!conflict || !collection) return;
    const { merged } = mergeCollectionEdits(saved, form, collectionInput(conflict));
    setCollection(conflict);
    setForm(merged);
    setConflict(null);
  };

  const removeCollection = async () => {
    if (!collection || lock.current) return;
    lock.current = true;
    setDeleting(true);
    try {
      await deleteDashboardCollection(id);
      if (!mounted.current) return;
      markSaved();
      setDeleteOpen(false);
      toast.success("Collection deleted.");
      navigate(dashboardListHref("/dashboard/collections"));
    } catch (cause) {
      if (mounted.current) toast.error(cause instanceof Error ? cause.message : "Delete failed.");
    } finally {
      lock.current = false;
      if (mounted.current) setDeleting(false);
    }
  };

  const back = (
    <button
      type="button"
      onClick={() => navigate(dashboardListHref("/dashboard/collections"))}
      className="sc-list-text-button"
    >
      {t("Back to collections")}
    </button>
  );
  if (loading && !collection)
    return (
      <div
        role="status"
        aria-label={tr("Loading collection", "جارٍ تحميل المجموعة")}
        className="sc-catalog sc-col sc-col-loading"
      >
        <span className="sc-catalog-skeleton-line" />
        <span className="sc-col-loading-block" />
        <span className="sc-col-loading-block" />
      </div>
    );
  if (loadError)
    return (
      <div className="sc-catalog sc-col space-y-4">
        <DashboardLoadError
          message={message(loadError)}
          busy={loading}
          onRetry={() => void load()}
        />
        {back}
      </div>
    );
  if (!collection)
    return (
      <div className="sc-catalog sc-col">
        <div className="sc-catalog-card sc-catalog-empty">
          <p className="sc-catalog-empty-title">{t("Collection not found.")}</p>
          {back}
        </div>
      </div>
    );

  const storePath = `/collections/${encodeURIComponent(collection.handle)}`;
  const theirs = conflict
    ? mergeCollectionEdits(saved, form, collectionInput(conflict))
    : { theirs: [], both: [] };
  const names = (keys: (keyof CollectionInput)[]) =>
    keys.map((key) => t(FIELD_LABELS[key])).join(tr(", ", "، "));
  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const next = tab === "details" ? "products" : "details";
    setTab(next);
    document.getElementById(`collection-tab-${next}`)?.focus();
  };

  return (
    <div ref={page} className="sc-catalog sc-col">
      <div className="sc-catalog-detail-head">
        <div className="min-w-0">
          <h1 ref={heading} tabIndex={-1} className="sc-catalog-detail-title">
            <bdi>{tr(collection.title, collection.titleAr || collection.title)}</bdi>
          </h1>
          <div className="sc-catalog-detail-meta">
            <span className={`sc-catalog-status ${collection.isActive ? "is-on" : "is-off"}`}>
              {collection.isActive ? t("Active") : t("Draft")}
            </span>
            {collection.isFeatured ? (
              <span className="sc-catalog-flag">{t("Featured")}</span>
            ) : null}
            <span title={formatDateTime(collection.updatedAt, lang)}>
              {tr("Updated", "آخر تحديث")} {formatShortTime(collection.updatedAt, lang)}
            </span>
          </div>
        </div>
        <div className="sc-catalog-detail-actions">
          <ContentAiAssist
            disabled={busy}
            entity="collection"
            query={form.title}
            values={form}
            entityId={id}
            onApply={(patch) => {
              edit(patch);
              setTab("details");
            }}
          />
          {collection.isActive ? (
            <a href={storePath} target="_blank" rel="noreferrer" className="sc-catalog-button">
              <ExternalLink className="size-3.5" aria-hidden="true" />
              {tr("Open in store", "فتح في المتجر")}
            </a>
          ) : (
            <button
              type="button"
              className="sc-catalog-button"
              aria-disabled="true"
              aria-describedby="collection-hidden-note"
              title={tr(
                "A draft has no page in the store. Turn on Active and save first.",
                "المسودة ليس لها صفحة في المتجر. فعّل «نشط» واحفظ أولاً.",
              )}
            >
              <ExternalLink className="size-3.5" aria-hidden="true" />
              {tr("Open in store", "فتح في المتجر")}
              <span id="collection-hidden-note" className="sr-only">
                {tr(
                  "A draft has no page in the store. Turn on Active and save first.",
                  "المسودة ليس لها صفحة في المتجر. فعّل «نشط» واحفظ أولاً.",
                )}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setDeleteOpen(true)}
            disabled={busy}
            className="sc-catalog-button is-danger"
          >
            <Trash2 className="size-3.5" aria-hidden="true" /> {t("Delete")}
          </button>
          <button
            type="submit"
            form="collection-form"
            disabled={!dirty || busy}
            className="dashboard-button dashboard-button-primary"
          >
            {savingProfile ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="size-3.5" aria-hidden="true" />
            )}
            {savingProfile ? t("Saving...") : t("Save")}
          </button>
        </div>
      </div>

      {conflict ? (
        <div ref={attention} tabIndex={-1} role="alert" className="sc-col-notice">
          <div>
            <p className="sc-col-notice-title">
              {tr(
                "Someone else saved this collection after you opened it",
                "حفظ شخص آخر هذه المجموعة بعد أن فتحتها",
              )}
            </p>
            <p>
              {theirs.theirs.length
                ? `${tr("They changed:", "الذي تغيّر:")} ${names(theirs.theirs)}. `
                : ""}
              {theirs.both.length
                ? `${tr("You changed too:", "وعدّلتَ أنت أيضاً:")} ${names(theirs.both)}. `
                : ""}
              {tr(
                "Your edits are still in the form and nothing was overwritten.",
                "تعديلاتك ما زالت في النموذج ولم يُستبدل أي شيء.",
              )}
            </p>
          </div>
          <div className="sc-col-notice-actions">
            <button type="button" className="sc-catalog-button" onClick={() => show(conflict)}>
              {tr("Use their version", "اعتماد نسختهم")}
            </button>
            <button type="button" className="sc-catalog-button is-primary" onClick={keepMyEdits}>
              {tr("Keep my edits", "الاحتفاظ بتعديلاتي")}
            </button>
          </div>
        </div>
      ) : unconfirmed && !savingProfile ? (
        <div ref={attention} tabIndex={-1} role="alert" className="sc-col-notice">
          <div>
            <p className="sc-col-notice-title">
              {tr("The last save is not confirmed", "الحفظ الأخير غير مؤكد")}
            </p>
            <p>
              {tr(
                "The connection was lost before the server answered. Press Save when you are online: it checks what was stored first, so nothing is saved twice.",
                "انقطع الاتصال قبل وصول الرد. اضغط «حفظ» عند عودة الاتصال: يتحقق أولاً مما حُفظ، فلا يُحفظ شيء مرتين.",
              )}
            </p>
          </div>
        </div>
      ) : null}

      <div
        role="tablist"
        aria-label={tr("Collection sections", "أقسام المجموعة")}
        className="sc-section-tabs sc-col-tabs"
      >
        {TABS.map((value) => (
          <button
            key={value}
            id={`collection-tab-${value}`}
            type="button"
            role="tab"
            aria-selected={tab === value}
            aria-controls={`collection-panel-${value}`}
            tabIndex={tab === value ? 0 : -1}
            onClick={() => setTab(value)}
            onKeyDown={onTabKey}
            className={`sc-list-tab${tab === value ? " is-active" : ""}`}
          >
            {value === "details" ? (
              t("Collection details")
            ) : (
              <>
                {tr("Products", "المنتجات")}
                <span className="sc-list-tab-count">{collection.productCount}</span>
              </>
            )}
          </button>
        ))}
      </div>

      <div id={`collection-panel-${tab}`} role="tabpanel" aria-labelledby={`collection-tab-${tab}`}>
        {tab === "products" ? (
          <CollectionProducts
            collectionId={id}
            collectionName={tr(collection.title, collection.titleAr || collection.title)}
            count={collection.productCount}
            picking={picking}
            onPicking={setPicking}
            onCount={(total) =>
              setCollection((current) => current && { ...current, productCount: total })
            }
          />
        ) : null}
        <form
          id="collection-form"
          noValidate
          hidden={tab !== "details"}
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            void saveProfile();
          }}
        >
          <CollectionDetails
            form={form}
            saved={saved}
            errors={errors}
            showAllErrors={showAllErrors}
            disabled={busy}
            onChange={edit}
          />
        </form>
      </div>

      {dirty ? (
        <div className="dashboard-save-bar sc-col-savebar" role="region" aria-label={t("Save")}>
          <span className="sc-col-savebar-text">
            <strong>{t("Unsaved collection changes")}</strong>
            <span>{names(changed)}</span>
          </span>
          <button
            type="button"
            className="sc-catalog-button"
            disabled={busy}
            onClick={() => {
              setForm(saved);
              setShowAllErrors(false);
              setRefused(undefined);
            }}
          >
            {tr("Discard", "تجاهل")}
          </button>
          <button
            type="submit"
            form="collection-form"
            disabled={busy}
            className="sc-catalog-button is-primary"
          >
            {savingProfile ? t("Saving...") : t("Save")}
          </button>
        </div>
      ) : null}

      <DashboardConfirmDialog
        open={deleteOpen}
        title={tr(`Delete "${collection.title}"?`, `حذف «${collection.title}»؟`)}
        description={tr(
          "The collection will be permanently removed, but all products remain in the catalog unchanged.",
          "ستُحذف المجموعة نهائياً، وتبقى كل المنتجات في الكتالوج كما هي.",
        )}
        confirmLabel="Delete collection"
        pendingLabel="Deleting..."
        pending={deleting}
        destructive
        onClose={() => {
          if (!deleting) setDeleteOpen(false);
        }}
        onConfirm={() => void removeCollection()}
      />
    </div>
  );
}
