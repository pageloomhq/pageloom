import { lintError, type Rule } from '../issue';

export const componentCycles: Rule = ({ componentOrder }) =>
  componentOrder.cycles.map(({ use, names, length }) =>
    lintError('lint.component_cycle', use.path, { components: names, length }),
  );
