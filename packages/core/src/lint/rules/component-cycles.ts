import { orderComponents } from '../component-order';
import { lintError, type Rule } from '../issue';

export const componentCycles: Rule = ({ components }) =>
  orderComponents(components).cycles.map(({ use, names }) =>
    lintError('lint.component_cycle', use.path, { components: names }),
  );
