// A style (docs/specs/templates-as-code.md): the tokens every layout draws with. A layout never writes a
// colour, size or space of its own, so every layout works with every style.

export interface TextLook {
  size: number;
  lineHeight: number;
  bold?: boolean;
  letterSpacing?: number;
}

export interface TemplateStyle {
  /** Lower case; the suffix of a starter's ID (`invoice-swiss`), empty for the default style. */
  id: string;
  name: string;
  /** One sentence for the gallery. */
  description: string;
  /** A built-in family. */
  family: string;
  color: {
    /** Body text. */
    ink: string;
    /** Secondary text: labels, notes, footers (at least 4.5:1 on white and on `shade`). */
    muted: string;
    /** Totals, titles and rules that draw the eye (at least 4.5:1 on white). */
    accent: string;
    /** Hairlines and table borders. */
    line: string;
    /** Panels behind text. */
    shade: string;
    /** Rows that need attention, such as a short shipment (at least 4.5:1 on white). */
    danger: string;
  };
  type: {
    body: TextLook;
    small: TextLook;
    label: TextLook;
    title: TextLook;
    h2: TextLook;
    strong: TextLook;
    total: TextLook;
    /** The big name on a certificate. */
    display: TextLook;
  };
  space: {
    /** Between the big parts of a page. */
    section: number;
    /** Between blocks side by side. */
    gap: number;
    /** Inside panels. */
    pad: number;
  };
  /** Width of hairlines in points. */
  rule: number;
  /** How a note panel looks: a shaded box, or a line above. */
  panel: 'shade' | 'line';
}
