import { describe, expect, test } from 'bun:test';
import { formProblems } from '../fill/form-fill';
import { firstVersion } from './fill';

describe('form-fill page', () => {
  test('fills production, else staging, else the newest version', () => {
    expect(firstVersion({ production: 2, staging: 3 }, [1, 2, 3])).toBe(2);
    expect(firstVersion({ production: null, staging: 3 }, [1, 2, 3, 4])).toBe(3);
    expect(firstVersion({ production: null, staging: null }, [1, 4, 2])).toBe(4);
    expect(firstVersion({ production: null, staging: null }, [])).toBeNull();
  });

  test('names problems by the paths the form uses', () => {
    const schema = {
      type: 'object',
      required: ['name', 'items'],
      properties: {
        name: { type: 'string' },
        items: {
          type: 'array',
          items: { type: 'object', properties: { qty: { type: 'number' } } },
        },
      },
    } as const;
    const problems = formProblems(schema as never, { items: [{ qty: 'x' }] });
    expect(problems.map((p) => p.path)).toEqual(['name', 'items[0].qty']);
  });
});
