import Pill from "@/dashboard/components/page/Pill";
import { useLanguage } from "@/dashboard/i18n";
import { mergeTags } from "@/dashboard/lib/customerProfile";
import { X } from "lucide-react";
import { useId, useRef, useState, type HTMLAttributes } from "react";

export function CustomerAvatar({ name, size = 32 }: { name: string; size?: number }) {
  return (
    <span
      className="sc-avatar is-round"
      style={{ "--avatar": `${size}px` } as React.CSSProperties}
      aria-hidden="true"
    >
      {name.trim().charAt(0).toUpperCase() || "#"}
    </span>
  );
}

/** What the shop says about a customer: the VIP mark first, then the tags. */
export function CustomerTags({
  isVip,
  tags,
  max = tags.length,
}: {
  isVip: boolean;
  tags: string[];
  max?: number;
}) {
  const { t } = useLanguage();
  const hidden = tags.slice(max);
  return (
    <>
      {isVip ? <span className="sc-pill sc-customer-tag">{t("VIP")}</span> : null}
      {tags.slice(0, max).map((tag) => (
        <span key={tag} className="sc-pill sc-customer-tag" dir="auto" title={tag}>
          <span>{tag}</span>
        </span>
      ))}
      {hidden.length ? (
        <span className="sc-pill sc-customer-tag" title={hidden.join(", ")}>
          <bdi dir="ltr">+{hidden.length}</bdi>
        </span>
      ) : null}
    </>
  );
}

export function BlockedPill() {
  const { t } = useLanguage();
  return <Pill tone="bad">{t("Blocked")}</Pill>;
}

/** The tags as chips that can be taken off, with a field for the next one. */
export function CustomerTagEditor({
  tags,
  onChange,
}: {
  tags: string[];
  onChange: (tags: string[]) => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [typed, setTyped] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const add = () => {
    const next = mergeTags(tags, typed);
    if (next.length !== tags.length) onChange(next);
    setTyped("");
  };
  return (
    <div className="sc-customer-tag-editor">
      {tags.map((tag) => (
        <span key={tag} className="sc-pill sc-customer-tag is-editable" dir="auto">
          <span>{tag}</span>
          <button
            type="button"
            aria-label={ar ? `شيل الوسم ${tag}` : `Remove tag ${tag}`}
            onClick={() => {
              onChange(tags.filter((known) => known !== tag));
              input.current?.focus();
            }}
          >
            <X aria-hidden="true" />
          </button>
        </span>
      ))}
      <input
        ref={input}
        value={typed}
        dir={textDirection(typed)}
        autoComplete="off"
        aria-label={ar ? "وسم جديد" : "New tag"}
        placeholder={tags.length ? (ar ? "وسم جديد" : "New tag") : t("VIP, Beirut, Wholesale")}
        onChange={(event) => {
          if (/[,،]/.test(event.target.value)) {
            onChange(mergeTags(tags, event.target.value));
            setTyped("");
          } else setTyped(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && typed.trim()) {
            event.preventDefault();
            add();
          }
          if (event.key === "Backspace" && !typed && tags.length) onChange(tags.slice(0, -1));
        }}
        onBlur={add}
      />
    </div>
  );
}

/** Typed words choose their own direction; an empty field follows the page. */
const textDirection = (value: string) => (value ? "auto" : undefined);

export function CustomerField({
  label,
  value,
  onChange,
  type = "text",
  wide = false,
  ltr = false,
  autoComplete = "off",
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: "text" | "email" | "tel";
  wide?: boolean;
  /** Numbers and addresses that read left to right in both languages. */
  ltr?: boolean;
  autoComplete?: string;
  inputMode?: HTMLAttributes<HTMLInputElement>["inputMode"];
}) {
  const id = useId();
  return (
    <div className={`sc-customer-field${wide ? " is-wide" : ""}`}>
      <label htmlFor={id}>{label}</label>
      <span className="sc-field">
        <input
          id={id}
          className="sc-field-input"
          type={type}
          dir={ltr ? "ltr" : textDirection(value)}
          autoComplete={autoComplete}
          inputMode={inputMode}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </span>
    </div>
  );
}

export function CustomerNote({
  label,
  hideLabel = false,
  value,
  onChange,
  disabled,
}: {
  label: string;
  hideLabel?: boolean;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const { lang } = useLanguage();
  const id = useId();
  return (
    <div className="sc-customer-field is-wide">
      <label htmlFor={id} className={hideLabel ? "sr-only" : undefined}>
        {label}
      </label>
      <textarea
        id={id}
        dir={textDirection(value)}
        className="sc-customer-note"
        value={value}
        disabled={disabled}
        placeholder={lang === "ar" ? "أضف ملاحظة عن هذا العميل" : "Add a note about this customer"}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
