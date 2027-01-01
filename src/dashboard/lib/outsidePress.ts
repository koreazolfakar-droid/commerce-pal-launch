/**
 * A press that closes an open menu does nothing else: without this, on a phone it
 * would also open the row that happens to lie under the finger. A press on another
 * menu's button still opens that menu.
 */
export function swallowPress(event: PointerEvent) {
  if (event.target instanceof Element && event.target.closest('[aria-haspopup="menu"]')) return;
  const swallow = (click: MouseEvent) => {
    click.preventDefault();
    click.stopPropagation();
    done();
  };
  const done = () => {
    document.removeEventListener("click", swallow, true);
    document.removeEventListener("pointercancel", done);
    document.removeEventListener("pointerdown", done, true);
  };
  document.addEventListener("click", swallow, true);
  document.addEventListener("pointercancel", done);
  // A press that made no click (a drag, a held finger) must not eat the next one.
  window.setTimeout(() => document.addEventListener("pointerdown", done, true));
}
