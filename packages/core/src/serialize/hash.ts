import type { TemplateDocument } from '../model/types';
import { canonicalTemplate } from './canonical';

/**
 * SHA-256, in hex, of the compact canonical JSON in UTF-8. Templates with the same canonical form
 * have the same hash. The template must be valid.
 */
export async function hashTemplate(template: TemplateDocument): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(canonicalTemplate(template)));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
