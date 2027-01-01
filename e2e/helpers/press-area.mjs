/** How many pixels tall the area is that presses this control, with what reaches past its edge. */
export const pressHeight = (control) =>
  control.evaluate((element) => {
    element.scrollIntoView({ block: "center" });
    const box = element.getBoundingClientRect();
    const x = box.x + box.width / 2;
    let rows = 0;
    for (let y = Math.floor(box.y) - 29.5; y < box.bottom + 30; y += 1)
      if (element.contains(document.elementFromPoint(x, y))) rows += 1;
    return rows;
  });
