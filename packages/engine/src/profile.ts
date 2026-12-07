// Compatibility profiles: frozen layout behaviour that a fix would otherwise change (adr/0056).
import { renderError } from './render/error';

/**
 * What a profile decides. A layout-changing fix adds a named switch here, reads it where the
 * behaviour differs, and gives each profile its value; the profiles that already exist keep the
 * old one, so a published template renders as it did.
 */
export type ProfileSwitches = Record<string, string | number | boolean>;

export interface Profile {
  name: string;
  switches: Readonly<ProfileSwitches>;
}

/**
 * Every profile this engine has, oldest first. Profile 2 splits paragraphs between lines and keeps headings with what follows (adr/0061, 0062).
 */
export const PROFILES: readonly Profile[] = [
  { name: '1', switches: {} },
  { name: '2', switches: { splitParagraphs: true, keepHeadingsWithNext: true } },
];

export const LATEST_PROFILE: Profile = PROFILES[PROFILES.length - 1] as Profile;

/**
 * The named profile, or the latest of `profiles` if none is named. An unknown name is
 * `engine.profile`. `profiles` is only given by tests of this mechanism.
 */
export function resolveProfile(name?: string, profiles: readonly Profile[] = PROFILES): Profile {
  if (name === undefined) return profiles[profiles.length - 1] as Profile;
  const found = profiles.find((profile) => profile.name === name);
  if (!found) {
    const have = profiles.map((profile) => profile.name).join(', ');
    throw renderError('engine.profile', 'profile', `"${name}" is not one of: ${have}.`);
  }
  return found;
}
