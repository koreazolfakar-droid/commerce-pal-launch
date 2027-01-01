import Dialog from "@/dashboard/components/page/Dialog";
import {
  sectionIcon,
  sectionTypeDescription,
  sectionTypeLabel,
} from "@/dashboard/components/homepage/sectionText";
import { sectionTypeLabels, type SectionType } from "@/dashboard/data/homepageSections";
import { useLanguage } from "@/dashboard/i18n";

export default function AddSectionDialog({
  onAdd,
  onClose,
}: {
  onAdd: (type: SectionType) => void;
  onClose: () => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  return (
    <Dialog
      wide
      title={t("Add homepage section")}
      subtitle={
        ar
          ? "بينضاف كمسودة، وما بيتثبّت إلا بعد «حفظ التعديلات»."
          : "New sections start as drafts and are saved only after Save changes."
      }
      onClose={onClose}
    >
      <ul className="hp-types">
        {(Object.keys(sectionTypeLabels) as SectionType[]).map((type) => {
          const Icon = sectionIcon(type);
          return (
            <li key={type}>
              <button type="button" onClick={() => onAdd(type)}>
                <span className="hp-row-icon" aria-hidden="true">
                  <Icon />
                </span>
                <span className="grow">
                  <span className="sc-strong">{sectionTypeLabel(type, ar)}</span>
                  <span className="sc-sub-line">{sectionTypeDescription(type, ar)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}
