// The plugins that come with Pageloom, which hosts give to the engine at start-up.
import type { BlockPlugin, PluginRegistry, StoredBlock } from '@pageloom/engine';
import { barcode } from './barcode';
import { canvas } from './canvas';
import { grid } from './grid';
import { heading } from './heading';
import { horizontalRule } from './horizontal-rule';
import { image } from './image';
import { keyValue } from './key-value';
import { paragraph } from './paragraph';
import { qr } from './qr';
import { row } from './row';
import { shape } from './shape';
import { stack } from './stack';
import { table } from './table';

// A registry holds plugins of every block type; each is only given blocks of its own.
const PLUGINS = new Map(
  (
    [
      paragraph,
      heading,
      table,
      stack,
      row,
      grid,
      horizontalRule,
      keyValue,
      canvas,
      shape,
      qr,
      barcode,
      image,
    ] as unknown as BlockPlugin<StoredBlock>[]
  ).map((plugin) => [plugin.type, plugin]),
);

export const builtinPlugins: PluginRegistry = { get: (type) => PLUGINS.get(type) };
