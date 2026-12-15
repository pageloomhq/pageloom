// The parser entry of css-tree, which (unlike the package root) loads no data through Node's `module`.
declare module 'css-tree/parser' {
  import type { CssNode, ParseOptions } from 'css-tree';

  const parse: (text: string, options?: ParseOptions) => CssNode;
  export default parse;
}
