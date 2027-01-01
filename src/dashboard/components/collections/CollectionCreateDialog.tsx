import { useId, useMemo, useRef, useState, type FormEvent } from "react";
import { ChevronDown, Loader2 } from "lucide-react";
import CollectionImageField from "./CollectionImageField";
import CollectionSwitch from "./CollectionSwitch";
import CollectionTextField from "./CollectionTextField";
import { useCollectionText } from "./useCollectionText";
import Dialog from "@/dashboard/components/page/Dialog";
import ContentAiAssist from "@/dashboard/components/ai/ContentAiAssist";
import { createDashboardCollection, type DashboardCollection } from "@/dashboard/data/collections";
import { useDashboardFormGuard } from "@/dashboard/hooks/useDashboardFormGuard";
import { freeCollectionHandle } from "@/dashboard/lib/collectionEdits";
import { CollectionError, collectionErrorCode } from "@/dashboard/lib/collectionErrors";
import {
  collectionFieldErrors,
  EMPTY_COLLECTION,
  SEO_VISIBLE_LENGTH,
  type CollectionFieldErrors,
  type CollectionInput,
  type CollectionTextField as FieldName,
} from "@/dashboard/lib/collectionForm";
import { slugify } from "@/dashboard/lib/collectionWorkspace";
import { toast } from "@/dashboard/lib/toast";

const HANDLE_TAKEN = "Another collection already uses this handle. Choose a different one.";

export default function CollectionCreateDialog({
  handles,
  onClose,
  onCreated,
}: {
  /** Handles in use, to say so before the database has to. */
  handles: ReadonlySet<string>;
  onClose: () => void;
  onCreated: (collection: DashboardCollection) => void;
}) {
  const { t, tr, message } = useCollectionText();
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  // One id for this draft: a second try after a lost answer cannot add a second collection.
  const [draftId] = useState(() => crypto.randomUUID());
  const [draft, setDraft] = useState<CollectionInput>(EMPTY_COLLECTION);
  const [ownHandle, setOwnHandle] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showAllErrors, setShowAllErrors] = useState(false);
  const [visited, setVisited] = useState<FieldName[]>([]);
  const [refused, setRefused] = useState<{ field: FieldName; value: string; message: string }>();
  const [notice, setNotice] = useState("");
  const { close, dirty, markSaved } = useDashboardFormGuard(true, draft, saving, onClose);

  const errors = useMemo<CollectionFieldErrors>(() => {
    const next = collectionFieldErrors(draft);
    if (!next.handle && handles.has(slugify(draft.handle))) next.handle = HANDLE_TAKEN;
    if (refused && draft[refused.field] === refused.value) next[refused.field] = refused.message;
    return next;
  }, [draft, handles, refused]);

  const edit = (patch: Partial<CollectionInput>) => {
    if (patch.handle !== undefined) setOwnHandle(Boolean(patch.handle));
    setDraft((current) => {
      const next = { ...current, ...patch };
      // The address follows the title until staff write their own.
      if (patch.title !== undefined && patch.handle === undefined && !ownHandle) {
        next.handle = freeCollectionHandle(slugify(patch.title), handles);
      }
      return next;
    });
  };
  const field = (name: FieldName) => ({
    name,
    value: draft[name],
    onChange: (value: string) => edit({ [name]: value }),
    // Only a field that was written in reports its problem early.
    onBlur: () => {
      if (draft[name]) {
        setVisited((current) => (current.includes(name) ? current : [...current, name]));
      }
    },
    error: showAllErrors || visited.includes(name) ? errors[name] : undefined,
  });
  const focusField = (name: string) =>
    window.requestAnimationFrame(() => {
      const target = form.current?.querySelector<HTMLElement>(
        `[data-field="${name}"] :is(input, textarea)`,
      );
      const folded = target?.closest("details");
      if (folded) folded.open = true;
      target?.focus();
    });

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const [first] = Object.keys(errors);
    if (first) {
      setShowAllErrors(true);
      focusField(first);
      return;
    }
    setSaving(true);
    setNotice("");
    try {
      const created = await createDashboardCollection(draft, draftId);
      markSaved();
      toast.success("Collection created.");
      onCreated(created);
    } catch (cause) {
      setSaving(false);
      if (cause instanceof CollectionError && cause.field) {
        setRefused({ field: cause.field, value: draft[cause.field], message: cause.message });
        setShowAllErrors(true);
        focusField(cause.field);
      } else if (collectionErrorCode(cause) === "unconfirmed") {
        setNotice(
          "The connection was lost before the server answered. Press Create again: the same collection is not added twice.",
        );
      } else {
        setNotice(cause instanceof Error ? cause.message : "Collection creation failed.");
      }
    }
  };

  return (
    <Dialog
      wide
      title={t("Create collection")}
      subtitle={tr(
        "The collection opens after it's created, so you can add products.",
        "ستفتح صفحة المجموعة بعد الإنشاء لإضافة المنتجات.",
      )}
      busy={saving}
      typed={dirty}
      onClose={() => void close()}
      footer={
        <>
          <span className="sc-col-ai">
            <ContentAiAssist
              disabled={saving}
              entity="collection"
              query={draft.title}
              values={draft}
              onApply={edit}
            />
          </span>
          <button
            type="button"
            onClick={() => void close()}
            disabled={saving}
            className="sc-btn is-tall"
          >
            {t("Cancel")}
          </button>
          <button
            type="submit"
            form={formId}
            disabled={saving}
            aria-busy={saving}
            className="sc-btn is-tall is-primary"
          >
            {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {saving ? t("Creating…") : t("Create collection")}
          </button>
        </>
      }
    >
      <form
        ref={form}
        id={formId}
        noValidate
        onSubmit={(event) => void create(event)}
        className="sc-col-create"
      >
        {notice ? (
          <p role="alert" className="sc-notice" data-tone="bad">
            <span className="grow">{message(notice)}</span>
          </p>
        ) : null}
        <fieldset disabled={saving} className="sc-col-create-fields">
          <div className="sc-col-create-main">
            <div className="sc-col-pair">
              <CollectionTextField
                {...field("title")}
                label={t("Title")}
                required
                autoFocus
                textLang="en"
              />
              <CollectionTextField
                {...field("titleAr")}
                label={t("Arabic title")}
                textLang="ar"
                dir="rtl"
              />
            </div>
            <CollectionTextField
              {...field("handle")}
              label={t("Handle")}
              dir="ltr"
              required
              prefix="/collections/"
              placeholder="summer-offers"
              hint={tr(
                "The page address. It follows the English title until you write your own.",
                "عنوان الصفحة. يتبع العنوان الإنكليزي إلى أن تكتبه بنفسك.",
              )}
            />
            <CollectionTextField {...field("description")} label={t("Description")} multiline />
            <details className="sc-col-more">
              <summary>
                {tr("Search engine listing", "الظهور في محركات البحث")}
                <ChevronDown aria-hidden="true" />
              </summary>
              <div>
                <CollectionTextField
                  {...field("seoTitle")}
                  label={t("SEO title")}
                  visibleLength={SEO_VISIBLE_LENGTH.seoTitle}
                />
                <CollectionTextField
                  {...field("seoDescription")}
                  label={t("SEO description")}
                  visibleLength={SEO_VISIBLE_LENGTH.seoDescription}
                  multiline
                />
              </div>
            </details>
          </div>
          <div className="sc-col-create-side">
            <CollectionImageField
              value={draft.imageUrl}
              title={tr(draft.title, draft.titleAr || draft.title)}
              error={field("imageUrl").error}
              onChange={field("imageUrl").onChange}
              onBlur={field("imageUrl").onBlur}
            />
            <CollectionSwitch
              label={t("Active")}
              checked={draft.isActive}
              onChange={(isActive) => edit({ isActive })}
              hint={
                draft.isActive
                  ? tr("Shoppers can open it at once.", "يستطيع الزبائن فتحها فوراً.")
                  : tr("Stays hidden until you turn it on.", "تبقى مخفية إلى أن تفعّلها.")
              }
            />
            <CollectionSwitch
              label={t("Featured")}
              checked={draft.isFeatured}
              onChange={(isFeatured) => edit({ isFeatured })}
              hint={tr(
                "Shown first on the store's Collections page.",
                "تظهر أولاً في صفحة المجموعات في المتجر.",
              )}
            />
          </div>
        </fieldset>
      </form>
    </Dialog>
  );
}
