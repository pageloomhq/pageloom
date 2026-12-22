/** The addresses in pasted text, once each, in lower case; pieces without an @ are left out. */
export function parseEmails(text: string): string[] {
  const parts = text.split(/[\s,;<>"]+/).map((part) => part.toLowerCase());
  return [...new Set(parts.filter((part) => /^[^@]+@[^@]+$/.test(part)))];
}
