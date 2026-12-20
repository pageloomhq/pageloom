// The plugins that come with Pageloom, which hosts give to the engine at start-up.
import {
  type BlockPlugin,
  createPluginRegistry,
  type PluginRegistry,
  type StoredBlock,
} from '@pageloom/engine';
import { barcode } from './barcode';
import { canvas } from './canvas';
import { chart } from './chart';
import { code } from './code';
import { columns } from './columns';
import { formField, signatureField } from './form-field';
import { formula } from './formula';
import { grid } from './grid';
import { heading } from './heading';
import { horizontalRule } from './horizontal-rule';
import { image } from './image';
import { keyValue } from './key-value';
import { pageBreak } from './page-break';
import { paragraph } from './paragraph';
import { qr } from './qr';
import { row } from './row';
import { shape } from './shape';
import { stack } from './stack';
import { table } from './table';

// Each plugin is only given blocks of its own type.
export const PLUGIN_LIST = [
  paragraph,
  heading,
  table,
  stack,
  row,
  grid,
  columns,
  horizontalRule,
  keyValue,
  canvas,
  shape,
  qr,
  barcode,
  image,
  formula,
  pageBreak,
  formField,
  signatureField,
  chart,
  code,
] as unknown as BlockPlugin<StoredBlock>[];

export const builtinPlugins: PluginRegistry = createPluginRegistry(PLUGIN_LIST);
