// Arabic words for the spell checker (adr/0229). Ayaspell builds a word from a stem with prefixes
// (the article, and, with, for, like) through continuation classes that nspell does not follow, so
// every word with "ال" would be underlined. The prefixes and the attached pronouns are taken off
// here, and a word is right when its whole form or a stem it leaves is in the dictionary.

// Short vowels, shadda, sukun, dagger alif and tatweel: Ayaspell ignores them too.
const isMark = (c: string) => (c >= '\u064B' && c <= '\u0652') || c === '\u0670' || c === '\u0640';
/** Attached pronouns, longest first. */
const ENCLITICS = ['هما', 'كما', 'هم', 'هن', 'ها', 'كم', 'كن', 'نا', 'ني', 'ه', 'ك', 'ي'];

const MIN_STEM = 2;

/** The word without short vowels and tatweel. */
export function plainArabic(word: string): string {
  let plain = '';
  for (const c of word) if (!isMark(c)) plain += c;
  return plain;
}

/** A prefix taken off and the stem left, longest prefix first; the stem keeps the article. */
export type ArabicSplit = { prefix: string; stem: string };

export function arabicSplits(word: string): ArabicSplit[] {
  const plain = plainArabic(word);
  const splits: ArabicSplit[] = [{ prefix: '', stem: plain }];
  // "and" or "then", then "with", "like" or "for", then the article.
  const conj = plain[0] === 'و' || plain[0] === 'ف' ? (plain[0] as string) : '';
  const next = plain[conj.length];
  const prep = next === 'ب' || next === 'ك' || next === 'ل' ? next : '';
  const article = plain.startsWith('ال', conj.length + prep.length) ? 'ال' : '';
  const add = (prefix: string, stem: string) => {
    if (stem.length >= MIN_STEM && !splits.some((s) => s.prefix === prefix && s.stem === stem))
      splits.unshift({ prefix, stem });
  };
  const rest = plain.slice(conj.length + prep.length + article.length);
  if (conj || prep) add(conj + prep, article + rest);
  if (article) add(conj + prep + article, rest);
  // "for the" is written لل: ل with the article's alif dropped (للطالب = ل + الطالب).
  if (prep === 'ل' && !article && rest.startsWith('ل')) {
    add(`${conj}ل`, `ا${rest}`);
    add(`${conj}لل`, rest.slice(1));
  }
  return splits;
}

/** The forms a stem can stand for once a pronoun or tanween alif is taken off its end. */
function endings(stem: string): string[] {
  const forms = [stem];
  for (const pronoun of ENCLITICS) {
    if (!stem.endsWith(pronoun) || stem.length - pronoun.length < MIN_STEM) continue;
    const base = stem.slice(0, -pronoun.length);
    forms.push(base);
    // مدرستي → مدرسة; أصدقائه → أصدقاء; أبناؤهم → أبناء.
    if (base.endsWith('ت')) forms.push(`${base.slice(0, -1)}ة`);
    if (base.endsWith('ئ') || base.endsWith('ؤ')) forms.push(`${base.slice(0, -1)}ء`);
  }
  // Tanween on an accusative: صباحاً is written صباحا.
  if (stem.endsWith('ا') && stem.length > MIN_STEM) forms.push(stem.slice(0, -1));
  return forms;
}

/** Whether `correct` takes the word, whole or as a stem with its prefixes and pronouns off. */
export function arabicCorrect(word: string, correct: (word: string) => boolean): boolean {
  if (correct(word)) return true;
  return arabicSplits(word).some(({ stem }) => endings(stem).some((form) => correct(form)));
}

/** Suggestions for the stem, with the word's prefix put back. */
export function arabicSuggest(word: string, suggest: (word: string) => string[]): string[] {
  const [first] = arabicSplits(word);
  if (!first || first.prefix === '') return suggest(plainArabic(word));
  return suggest(first.stem).map((stem) => first.prefix + stem);
}
