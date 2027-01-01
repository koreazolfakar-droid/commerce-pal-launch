import { useEffect, useState } from "react";
import {
  listDashboardBrands,
  listDashboardCategories,
  listDashboardCollections,
} from "@/dashboard/data/catalog";
import { SelectField, TextField } from "@/dashboard/components/homepage/fields";
import { useLanguage } from "@/dashboard/i18n";

export type SourceKind = "collection" | "brand" | "category";
export const isSourceKind = (value: string): value is SourceKind =>
  value === "collection" || value === "brand" || value === "category";
export type SourceOption = { value: string; label: string; names: string[] };

const loaders: Record<SourceKind, () => Promise<(ar: boolean) => SourceOption[]>> = {
  collection: async () => {
    const rows = await listDashboardCollections();
    return () =>
      rows
        .filter((row) => row.active)
        .map((row) => ({
          value: row.handle,
          label: row.title,
          names: [row.id, row.title, row.handle],
        }));
  },
  brand: async () => {
    const rows = await listDashboardBrands();
    return () =>
      rows
        .filter((row) => row.active)
        .map((row) => ({ value: row.slug, label: row.name, names: [row.id, row.name, row.slug] }));
  },
  category: async () => {
    const rows = await listDashboardCategories();
    return (ar) =>
      rows
        .filter((row) => row.active)
        .map((row) => ({
          value: row.slug,
          label: (ar && row.nameAr) || row.name,
          names: [row.id, row.name, row.slug],
        }));
  },
};

/** What can be chosen, read once per kind; null while loading or when it cannot be read. */
export function useSourceOptions(kind: SourceKind | null) {
  const { lang } = useLanguage();
  const [answer, setAnswer] = useState<{
    kind: SourceKind;
    options: ((ar: boolean) => SourceOption[]) | null;
  } | null>(null);
  useEffect(() => {
    if (!kind) return;
    let current = true;
    loaders[kind]()
      .then((options) => current && setAnswer({ kind, options }))
      .catch(() => current && setAnswer({ kind, options: null }));
    return () => {
      current = false;
    };
  }, [kind]);
  const ready = answer && answer.kind === kind ? answer : null;
  return {
    loading: Boolean(kind) && !ready,
    options: ready?.options?.(lang === "ar") ?? null,
  };
}

/**
 * The collection, brand or category that fills a section. The store finds it by
 * its name or its address, so a value typed before stays as it is until changed.
 */
export default function SourceField({
  kind,
  value,
  onChange,
}: {
  kind: SourceKind;
  value: string;
  onChange: (value: string) => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const { loading, options } = useSourceOptions(kind);
  const label = t(kind === "collection" ? "Collection" : kind === "brand" ? "Brand" : "Category");
  // A list from the start, so nobody types in a box that is about to turn into one.
  if (loading)
    return (
      <SelectField
        label={label}
        value={value}
        options={[{ value: "", label: t("Loading…") }]}
        onChange={onChange}
      />
    );
  if (!options)
    return (
      <TextField
        label={label}
        value={value}
        onChange={onChange}
        placeholder={t("Collection, brand or category name / slug")}
        hint={
          ar
            ? "ما قدرنا نحمّل القائمة. اكتب الاسم متل ما هو بالمتجر."
            : "The list could not be loaded. Type the name as it is in the store."
        }
      />
    );
  const match = options.find((option) =>
    option.names.some((name) => name.toLowerCase() === value.trim().toLowerCase()),
  );
  return (
    <SelectField
      label={label}
      value={match?.value ?? value}
      options={[
        { value: "", label: ar ? "اختار…" : "Choose…" },
        ...options.map(({ value: slug, label: name }) => ({ value: slug, label: name })),
      ]}
      onChange={onChange}
      hint={
        value && !match
          ? ar
            ? `«${value}» مش موجود بالمتجر، فالقسم بيضل فاضي.`
            : `“${value}” is not in the store, so the section stays empty.`
          : undefined
      }
    />
  );
}
