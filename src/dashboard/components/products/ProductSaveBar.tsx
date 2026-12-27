import type { ReactNode } from "react";

/**
 * One bar with the save state and the save buttons. It ends the form and sticks
 * to the bottom of the view while the form is longer than the screen, so it has
 * its own space on the page and never hides the last field.
 */
export default function ProductSaveBar({ children }: { children: ReactNode }) {
  return <div className="dashboard-product-footer pf-savebar">{children}</div>;
}
