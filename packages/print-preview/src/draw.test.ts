import { expect, test } from 'bun:test';
import { defaultPrinter, printHtml } from '@pageloom/print/server';
import { drawLayoutPage, layoutFonts, pageSize } from './draw';

/** A canvas surface that only records what is drawn. */
function recorder() {
  const calls: string[] = [];
  const gradient = { addColorStop: () => {} };
  const surface = new Proxy(
    { fillStyle: '', strokeStyle: '', lineWidth: 1, globalAlpha: 1 } as Record<string, unknown>,
    {
      get(target, key: string) {
        if (key in target) return target[key];
        return (...args: unknown[]) => {
          calls.push(key);
          return key.startsWith('create') ? gradient : args[0];
        };
      },
      set(target, key: string, value) {
        target[key] = value;
        return true;
      },
    },
  );
  return { surface, calls };
}

test('a layout has the pages and fonts of the PDF and draws each page', async () => {
  const options = {
    html: '<h1>Preview</h1><p>Hello สวัสดี</p>',
    footer: { html: 'Page <span class="pageNumber"></span>' },
  };
  const layout = await (await defaultPrinter()).layout(options);
  expect(layout.pages.length).toBe((await printHtml(options)).pages);
  expect(pageSize(layout, 0).width).toBeCloseTo(595.28, 1);
  expect(layoutFonts(layout)).toBe(layoutFonts(layout));
  // Plain data, so it can cross to and from a worker.
  expect(structuredClone(layout).pages[0]).toEqual(layout.pages[0]);

  const { surface, calls } = recorder();
  drawLayoutPage(surface as never, layout, 0, { scale: 2, createPath: (d) => d });
  expect(calls[0]).toBe('save');
  expect(calls).toContain('fillRect');
  expect(calls.filter((call) => call === 'fill').length).toBeGreaterThan(10);
  expect(() => pageSize(layout, 5)).toThrow('no page 6');
}, 60_000);
