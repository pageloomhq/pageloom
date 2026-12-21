/** The studio build, set by PAGELOOM_RELEASE at build time ('dev' otherwise). */
declare const __RELEASE__: string;

// nspell 2.1.5 ships no types (adr/0197); the part the spell worker uses.
declare module 'nspell' {
  interface NSpell {
    correct(word: string): boolean;
    suggest(word: string): string[];
    add(word: string): NSpell;
  }
  export default function nspell(aff: string, dic: string): NSpell;
}
