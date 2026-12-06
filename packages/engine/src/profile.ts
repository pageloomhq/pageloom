// Compatibility profiles: frozen layout behaviour that a fix would otherwise change (adr/0056).
import { renderError } from './render/error';

/**
 * What a profile decides. A layout-changing fix adds a named switch here, reads it where the
 * behaviour differs, and gives each profile its value; the profiles that already exist keep the
 * old one, so a published template renders as it did.
 */
export type ProfileSwitches = Record<never, never>;

export interface Profile {
  name: string;
  switches: Readonly<ProfileSwitches>;
}

/** Every profile this engine has, oldest first. There is one: no fix has needed a second. */
export const PROFILES: readonly Profile[] = [{ name: '1', switches: {} }];

export const LATEST_PROFILE: Profile = PROFILES[PROFILES.length - 1] as Profile;

/** The named profile, or the latest if none is named. An unknown name is `engine.profile`. */
export function resolveProfile(name?: string): Profile {
  if (name === undefined) return LATEST_PROFILE;
  const found = PROFILES.find((profile) => profile.name === name);
  if (!found) {
    const have = PROFILES.map((profile) => profile.name).join(', ');
    throw renderError('engine.profile', 'profile', `"${name}" is not one of: ${have}.`);
  }
  return found;
}
