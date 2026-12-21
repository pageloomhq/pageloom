import { describe, expect, it } from 'bun:test';
import type { Block, TemplateDocument } from '@pageloom/core';
import { withCodeFont } from './code-font';

const doc = (fonts?: TemplateDocument['fonts']): TemplateDocument => ({
  formatVersion: 2,
  ...(fonts && { fonts }),
  sections: [],
});
const code = { id: 'c', t: 'code', code: 'x' } as Block;

describe('withCodeFont (adr/0230)', () => {
  it('lists JetBrains Mono after the default font and sets the block in it', () => {
    const { template, block } = withCodeFont(doc(), code);
    expect(template.fonts?.map((f) => f.family)).toEqual(['Noto Sans', 'JetBrains Mono']);
    expect((block as { font?: string }).font).toBe('jetbrains-mono');
    const again = withCodeFont(template, { ...code, id: 'd' } as Block);
    expect(again.template.fonts).toHaveLength(2);
  });

  it('leaves other blocks and chosen fonts alone', () => {
    const fonts = [{ id: 'body', family: 'Inter', source: 'workspace' as const }];
    const para = { id: 'p', t: 'paragraph', runs: [] } as unknown as Block;
    expect(withCodeFont(doc(fonts), para).template.fonts).toEqual(fonts);
    expect(withCodeFont(doc(fonts), { ...code, font: 'body' } as Block).template.fonts).toEqual(
      fonts,
    );
  });
});
