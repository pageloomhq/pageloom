// Copies of a font with other embedding flags, for tests. Checksums are left as they were.
export function withFlags(font: Uint8Array, flags: number): Uint8Array {
  const data = font.slice();
  const view = new DataView(data.buffer);
  for (let i = 0; i < view.getUint16(4); i++) {
    const record = 12 + i * 16;
    // "OS/2"
    if (view.getUint32(record) !== 0x4f532f32) continue;
    view.setUint16(view.getUint32(record + 8) + 8, flags);
    return data;
  }
  throw new Error('the font has no OS/2 table');
}
