// leyyo-define:literal
const ITEMS = ['html', 'none'] as const;
/** How the values of the data are escaped in a rendered text: as HTML, or not at all. */
export type TemplateEscape = (typeof ITEMS)[number];
/** The escapes of template engines. */
export const TemplateEscapeItems: readonly [TemplateEscape, ...TemplateEscape[]] = ITEMS;
