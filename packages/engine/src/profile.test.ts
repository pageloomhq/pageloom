import { expect, test } from 'bun:test';
import { LATEST_PROFILE, PROFILES, profileNotes, resolveProfile } from './profile';
import { RenderError } from './render/error';

test('the latest profile is the last one, and names are unique', () => {
  expect(LATEST_PROFILE).toBe(PROFILES[PROFILES.length - 1] as never);
  const names = PROFILES.map((profile) => profile.name);
  expect(new Set(names).size).toBe(names.length);
});

test('no name gives the latest, and a name gives that profile', () => {
  expect(resolveProfile()).toBe(LATEST_PROFILE);
  for (const profile of PROFILES) expect(resolveProfile(profile.name)).toBe(profile);
});

test('an unknown profile is refused with its code, naming the ones there are', () => {
  for (const name of ['', '0', 'latest', '1 ']) {
    try {
      resolveProfile(name);
      throw new Error('accepted');
    } catch (error) {
      expect(error).toBeInstanceOf(RenderError);
      const [first] = (error as RenderError).errors;
      expect(first?.code).toBe('engine.profile');
      expect(first?.message).toContain('1');
    }
  }
});

test('every profile after the first says what it changes; notes run from a profile to the latest', () => {
  for (const profile of PROFILES.slice(1)) expect(profile.notes?.length).toBeGreaterThan(0);
  expect(profileNotes(LATEST_PROFILE.name)).toEqual([]);
  expect(profileNotes('1')).toEqual([...(PROFILES[1]?.notes ?? [])]);
  const three = [...PROFILES, { name: '3', switches: {}, notes: ['c'] }];
  expect(profileNotes('1', three)).toEqual([...(PROFILES[1]?.notes ?? []), 'c']);
  expect(profileNotes('2', three)).toEqual(['c']);
});
