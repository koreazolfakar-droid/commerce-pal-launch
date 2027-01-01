import { RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLanguage } from "@/dashboard/i18n";

type Device = "phone" | "computer";
/** The width the store is drawn at, before it is made small. */
const STORE_WIDTH: Record<Device, number> = { phone: 390, computer: 1280 };
const MARK_ID = "sc-dashboard-mark";

/**
 * The store's real home page, small, beside the list. It is the saved page: what
 * was changed here shows after "Save changes". It can be scrolled, not pressed.
 */
export default function StorePreview({
  dirty,
  savedCount,
  mark,
  markName,
}: {
  dirty: boolean;
  /** Goes up with every save, so the page is read again. */
  savedCount: number;
  /** The CSS selector of the chosen section in the store's page. */
  mark: string;
  markName: string;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const [device, setDevice] = useState<Device>("phone");
  const [reloads, setReloads] = useState(0);
  const [loaded, setLoaded] = useState(0);
  const [missing, setMissing] = useState(false);
  const [scale, setScale] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);
  const screen = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = screen.current;
    if (!element) return;
    const measure = () => setScale(element.clientWidth / STORE_WIDTH[device]);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [device]);

  // A line around the chosen section, and the page moved to it. The store builds
  // its page in steps, so a section may come a moment later.
  useEffect(() => {
    setMissing(false);
    if (!mark || !loaded) return;
    let tries = 0;
    let timer = 0;
    const find = () => {
      const page = frame.current?.contentDocument;
      if (!page?.head) return;
      let style = page.getElementById(MARK_ID);
      if (!style) {
        style = page.createElement("style");
        style.id = MARK_ID;
        page.head.append(style);
      }
      const blue = getComputedStyle(screen.current ?? document.body)
        .getPropertyValue("--color-primary")
        .trim();
      style.textContent = `${mark}{outline:3px solid ${blue}!important;outline-offset:4px;border-radius:12px}`;
      const section = page.querySelector(mark);
      if (section) {
        setMissing(false);
        // scrollIntoView would also move the small screen around the page.
        const view = frame.current?.contentWindow;
        const box = section.getBoundingClientRect();
        view?.scrollBy(0, box.top - Math.max(0, (view.innerHeight - box.height) / 2));
      } else if ((tries += 1) < 12) {
        // The parts below load when they come near.
        frame.current?.contentWindow?.scrollBy(0, 600);
        timer = window.setTimeout(find, 350);
      } else {
        frame.current?.contentWindow?.scrollTo(0, 0);
        setMissing(true);
      }
    };
    find();
    return () => window.clearTimeout(timer);
  }, [mark, loaded]);

  // The page takes no presses, so the wheel and the finger are passed on.
  useEffect(() => {
    const element = screen.current;
    if (!element) return;
    const scroll = (by: number) => frame.current?.contentWindow?.scrollBy(0, by / (scale || 1));
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      scroll(event.deltaY);
    };
    let last = 0;
    const onTouchStart = (event: TouchEvent) => {
      last = event.touches[0]?.clientY ?? 0;
    };
    const onTouchMove = (event: TouchEvent) => {
      const y = event.touches[0]?.clientY ?? last;
      event.preventDefault();
      scroll(last - y);
      last = y;
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    element.addEventListener("touchstart", onTouchStart, { passive: true });
    element.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => {
      element.removeEventListener("wheel", onWheel);
      element.removeEventListener("touchstart", onTouchStart);
      element.removeEventListener("touchmove", onTouchMove);
    };
  }, [scale]);

  const name = ar ? "معاينة حيّة" : "Live preview";
  return (
    <section className="sc-box hp-preview" aria-label={name}>
      <div className="hp-preview-head">
        <span className="hp-preview-name" role="status">
          {missing
            ? ar
              ? `«${markName}» مش مبيّن بالمتجر هلق`
              : `“${markName}” is not on the store now`
            : dirty
              ? ar
                ? "المتجر الحالي، قبل الحفظ"
                : "The store now, before saving"
              : name}
        </span>
        <button
          type="button"
          className="sc-btn is-icon is-ghost"
          aria-label={ar ? "حدّث المعاينة" : "Refresh the preview"}
          title={ar ? "حدّث المعاينة" : "Refresh the preview"}
          onClick={() => setReloads((count) => count + 1)}
        >
          <RefreshCw aria-hidden="true" />
        </button>
        <div className="sc-seg" role="group" aria-label={ar ? "الجهاز" : "Device"}>
          {(["phone", "computer"] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={device === value}
              onClick={() => setDevice(value)}
            >
              {value === "phone" ? (ar ? "تليفون" : "Phone") : ar ? "كمبيوتر" : "Computer"}
            </button>
          ))}
        </div>
      </div>
      <div className="hp-device" data-device={device}>
        <div
          ref={screen}
          className="hp-device-screen"
          role="region"
          aria-label={ar ? "صفحة المتجر الرئيسية" : "The store's home page"}
          tabIndex={0}
          onKeyDown={(event) => {
            const by = { ArrowDown: 80, ArrowUp: -80, PageDown: 600, PageUp: -600 }[event.key];
            if (!by) return;
            event.preventDefault();
            frame.current?.contentWindow?.scrollBy(0, by);
          }}
        >
          <iframe
            key={`${savedCount}-${reloads}-${device}`}
            ref={frame}
            src="/"
            title={ar ? "معاينة المتجر" : "Store preview"}
            tabIndex={-1}
            loading="lazy"
            // Only to be looked at: no pop-ups, and it cannot take the dashboard away.
            sandbox="allow-scripts allow-same-origin"
            onLoad={() => setLoaded((count) => count + 1)}
            style={
              scale
                ? {
                    width: STORE_WIDTH[device],
                    height: `${100 / scale}%`,
                    transform: `scale(${scale})`,
                  }
                : { visibility: "hidden" }
            }
          />
        </div>
      </div>
    </section>
  );
}
