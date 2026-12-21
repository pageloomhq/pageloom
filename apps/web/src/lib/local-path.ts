/**
 * A path inside the studio: `/` then anything but a second slash or a backslash, which browsers read
 * as another host (`//evil.example`, `/\\evil.example`). Keeps `?next=` from sending people away.
 */
export function isLocalPath(value: string): boolean {
  if (value[0] !== '/' || value[1] === '/' || value[1] === '\\') return false;
  // Browsers drop tabs and line breaks from URLs, so `/\t/evil.example` would become `//evil.example`.
  for (let i = 0; i < value.length; i++) if (value.charCodeAt(i) < 0x20) return false;
  return true;
}
