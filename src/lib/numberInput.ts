/**
 * Number fields are plain text inputs with a numeric keyboard: a browser
 * `type="number"` input silently empties itself when a merchant types Arabic
 * digits (١٥٠). This turns Arabic-Indic and Persian digits and separators into
 * Latin ones and keeps everything else, so validation still reports bad input.
 */
export function latinNumberInput(value: string): string {
  return value
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[٫]/g, ".")
    .replace(/[٬\s]/g, "")
    .replace(/[−‒–]/g, "-");
}
