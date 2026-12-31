// Shared A4 PDF container for browser-rendered, 1240 × 1754 JPEG pages.
export const IMAGE_PDF_WIDTH = 1240;
export const IMAGE_PDF_HEIGHT = 1754;

export function buildImagePdf(images: Uint8Array[]) {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let length = 0;

  const push = (chunk: string | Uint8Array) => {
    const bytes = typeof chunk === "string" ? encoder.encode(chunk) : chunk;
    chunks.push(bytes);
    length += bytes.length;
  };
  const object = (id: number, body: Array<string | Uint8Array>) => {
    offsets[id] = length;
    push(`${id} 0 obj\n`);
    body.forEach(push);
    push("\nendobj\n");
  };

  push("%PDF-1.4\n% Space Call invoice\n");
  object(1, ["<</Type /Catalog /Pages 2 0 R>>"]);

  const pageIds = images.map((_, index) => 3 + index * 3);
  object(2, [
    `<</Type /Pages /Count ${images.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}]>>`,
  ]);

  images.forEach((jpeg, index) => {
    const pageId = 3 + index * 3;
    const imageId = pageId + 1;
    const contentId = pageId + 2;
    object(imageId, [
      `<</Type /XObject /Subtype /Image /Width ${IMAGE_PDF_WIDTH} /Height ${IMAGE_PDF_HEIGHT} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length}>>\nstream\n`,
      jpeg,
      "\nendstream",
    ]);
    const content = `q\n595 0 0 842 0 0 cm\n/Im${index} Do\nQ`;
    object(contentId, [`<</Length ${content.length}>>\nstream\n${content}\nendstream`]);
    object(pageId, [
      `<</Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources <</XObject <</Im${index} ${imageId} 0 R>>>> /Contents ${contentId} 0 R>>`,
    ]);
  });

  const xrefOffset = length;
  const maxId = 2 + images.length * 3;
  push(`xref\n0 ${maxId + 1}\n`);
  push("0000000000 65535 f \n");
  for (let id = 1; id <= maxId; id += 1) {
    push(`${String(offsets[id] ?? 0).padStart(10, "0")} 00000 n \n`);
  }
  push(`trailer\n<</Size ${maxId + 1} /Root 1 0 R>>\nstartxref\n${xrefOffset}\n%%EOF`);

  return new Blob(chunks as BlobPart[], { type: "application/pdf" });
}
