/**
 * Gives the keyboard focus back to a button of a row that moved. Phones show
 * these actions only in the row's menu, so the menu takes the focus there.
 */
export function focusRowAction(row: Element | null | undefined, action: string) {
  const button = row?.querySelector<HTMLElement>(`[data-action="${action}"]`);
  const target = button?.getClientRects().length
    ? button
    : row?.querySelector<HTMLElement>('[aria-haspopup="menu"]');
  target?.focus({ preventScroll: true });
  return Boolean(target);
}
