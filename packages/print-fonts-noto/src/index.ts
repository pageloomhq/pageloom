// The Noto fonts of assets/fonts, as print fallbacks by script (spec, section 7). Portable: the caller
// loads the files, so this works in any runtime; `./server` reads them from disk.

/** One font file of the set. */
export interface NotoFace {
  /** The file's name, which `load` is given. */
  file: string;
  family: string;
  weight: number;
  style: 'normal' | 'italic';
  /** ISO 15924 scripts the font is a fallback for; `Zsym` is symbols and `Zsye` emoji. */
  scripts: readonly string[];
  /** SHA-256 of the file, in hex. */
  sha256: string;
}

/** Fallback fonts for a printer: faces by script, loaded only when a print uses the script. */
export interface FontFallbacks {
  /** Names the set, so the resources hash changes when it does. */
  id: string;
  faces: readonly NotoFace[];
  load(face: NotoFace): Promise<Uint8Array>;
}

/** Mirrors assets/fonts/manifest.json; a test keeps them equal. */
export const NOTO_FACES: readonly NotoFace[] = [
  {
    file: 'NotoSans-Regular.ttf',
    family: 'Noto Sans',
    weight: 400,
    style: 'normal',
    scripts: ['Latn', 'Grek', 'Cyrl'],
    sha256: '478c558ea716033cd60c03438f628dfa75694dcf6b5f6d505a2f05fd2b4f3823',
  },
  {
    file: 'NotoSans-Bold.ttf',
    family: 'Noto Sans',
    weight: 700,
    style: 'normal',
    scripts: ['Latn', 'Grek', 'Cyrl'],
    sha256: '1df075a380fc7cb898acf64c1f7b3b4dd780de3caa860178bf929de35817a913',
  },
  {
    file: 'NotoSans-Italic.ttf',
    family: 'Noto Sans',
    weight: 400,
    style: 'italic',
    scripts: ['Latn', 'Grek', 'Cyrl'],
    sha256: '467e3f89eeca4108bb8710a2b9e0cf2281ac56d5b0609211a83776d0505eecb5',
  },
  {
    file: 'NotoSans-BoldItalic.ttf',
    family: 'Noto Sans',
    weight: 700,
    style: 'italic',
    scripts: ['Latn', 'Grek', 'Cyrl'],
    sha256: '1b602a9d6353be42c91df097a4857b69fa2696f26703d7a33b54a15d87c2622c',
  },
  {
    file: 'NotoSansDevanagari-Regular.ttf',
    family: 'Noto Sans Devanagari',
    weight: 400,
    style: 'normal',
    scripts: ['Deva'],
    sha256: '4e3c66638958c3e2ab5d37f47a8deb89fffeb7be9985c665a519bbc7ba762313',
  },
  {
    file: 'NotoSansDevanagari-Bold.ttf',
    family: 'Noto Sans Devanagari',
    weight: 700,
    style: 'normal',
    scripts: ['Deva'],
    sha256: '6a09c8d797cfc803d32cdc731e809424d74cbaff59f503de34ade421a08e5bc2',
  },
  {
    file: 'NotoSansArabic-Regular.ttf',
    family: 'Noto Sans Arabic',
    weight: 400,
    style: 'normal',
    scripts: ['Arab'],
    sha256: 'bdff3e5659d67e67def05b33f749683b9376ae819d65d3dd62ac4640b3aaef48',
  },
  {
    file: 'NotoSansArabic-Bold.ttf',
    family: 'Noto Sans Arabic',
    weight: 700,
    style: 'normal',
    scripts: ['Arab'],
    sha256: '4e5462d2e8be880317b9f49b5b2da109ddb6a3563d91cc604b67f3535832a555',
  },
  {
    file: 'NotoSansHebrew-Regular.ttf',
    family: 'Noto Sans Hebrew',
    weight: 400,
    style: 'normal',
    scripts: ['Hebr'],
    sha256: 'cdefaf8efd47045f6820928eba84db5bed7557539328952b5f828315485e02ee',
  },
  {
    file: 'NotoSansArmenian-Regular.ttf',
    family: 'Noto Sans Armenian',
    weight: 400,
    style: 'normal',
    scripts: ['Armn'],
    sha256: '720df88c332417a235b4d6209d14ec2e2bf4bfe2a954b7453d869ea593bfce1e',
  },
  {
    file: 'NotoSansGeorgian-Regular.ttf',
    family: 'Noto Sans Georgian',
    weight: 400,
    style: 'normal',
    scripts: ['Geor'],
    sha256: 'd3e33254b09e7bb2c5cf0f17e554b80462056c5a107097f258d495168c3a9346',
  },
  {
    file: 'NotoSansBengali-Regular.ttf',
    family: 'Noto Sans Bengali',
    weight: 400,
    style: 'normal',
    scripts: ['Beng'],
    sha256: 'b55c62ee531e3214da6c0701daecea89a52ba42db7d8206b92e6b51f397a3193',
  },
  {
    file: 'NotoSansGurmukhi-Regular.ttf',
    family: 'Noto Sans Gurmukhi',
    weight: 400,
    style: 'normal',
    scripts: ['Guru'],
    sha256: '658d0207da305a1411c539a8b0bbeda64d4146e54fb4827facddb890b6b90d74',
  },
  {
    file: 'NotoSansGujarati-Regular.ttf',
    family: 'Noto Sans Gujarati',
    weight: 400,
    style: 'normal',
    scripts: ['Gujr'],
    sha256: '9b5a7aaeeb649a2e75a49d8b006a1f87db1b61c0df3b001609f4e0725d88dbf6',
  },
  {
    file: 'NotoSansOriya-Regular.ttf',
    family: 'Noto Sans Oriya',
    weight: 400,
    style: 'normal',
    scripts: ['Orya'],
    sha256: 'a16645d056017927406546aa78e4ce15e782fd8783467267b75450453d007415',
  },
  {
    file: 'NotoSansTamil-Regular.ttf',
    family: 'Noto Sans Tamil',
    weight: 400,
    style: 'normal',
    scripts: ['Taml'],
    sha256: '3c0a186feb3c63c7f6d63e1511dcdc144e745ae09b98e217c83f3e317974f6f9',
  },
  {
    file: 'NotoSansTelugu-Regular.ttf',
    family: 'Noto Sans Telugu',
    weight: 400,
    style: 'normal',
    scripts: ['Telu'],
    sha256: 'b274780b69d1d23fe84b55e809a152cb2ac5306d33864b1f87622f6971871aae',
  },
  {
    file: 'NotoSansKannada-Regular.ttf',
    family: 'Noto Sans Kannada',
    weight: 400,
    style: 'normal',
    scripts: ['Knda'],
    sha256: '9ad74dc64838c6855b96f671fc08e425a58921b9d0c71712ea79c328a27e6e38',
  },
  {
    file: 'NotoSansMalayalam-Regular.ttf',
    family: 'Noto Sans Malayalam',
    weight: 400,
    style: 'normal',
    scripts: ['Mlym'],
    sha256: 'c08de7fa8d032a5d6a4d120fb82c78cec60b362a4e73fa26360d89759ff2a7f9',
  },
  {
    file: 'NotoSansSinhala-Regular.ttf',
    family: 'Noto Sans Sinhala',
    weight: 400,
    style: 'normal',
    scripts: ['Sinh'],
    sha256: '9e32612d47004552f3125e78648a9e2e7899a216ccd3cefbb93a9b5f4c809feb',
  },
  {
    file: 'NotoSansThai-Regular.ttf',
    family: 'Noto Sans Thai',
    weight: 400,
    style: 'normal',
    scripts: ['Thai'],
    sha256: '61cf814eec46b294d6ea4401ac295d0cecd5207bd2331dcc5a15e7301d30ee44',
  },
  {
    file: 'NotoSansLao-Regular.ttf',
    family: 'Noto Sans Lao',
    weight: 400,
    style: 'normal',
    scripts: ['Laoo'],
    sha256: '0a86e5e1ccfe34ca78c43fac6829dc751b42bcc469272a9a55325aae587bfbe7',
  },
  {
    file: 'NotoSansKhmer-Regular.ttf',
    family: 'Noto Sans Khmer',
    weight: 400,
    style: 'normal',
    scripts: ['Khmr'],
    sha256: 'e66675f2082788f0511a714bef5a1748928294b38c8e286a96ea73a864b5e605',
  },
  {
    file: 'NotoSansMyanmar-Regular.ttf',
    family: 'Noto Sans Myanmar',
    weight: 400,
    style: 'normal',
    scripts: ['Mymr'],
    sha256: 'fafce4db400bc0b214907ccdbfb0ad2f18a57bfefd08c8a571830b84088cf2fc',
  },
  {
    file: 'NotoSansEthiopic-Regular.ttf',
    family: 'Noto Sans Ethiopic',
    weight: 400,
    style: 'normal',
    scripts: ['Ethi'],
    sha256: 'f6f7fc379db9438959a2b0527e7a2cf36ea9c84626d56ec444fff37fc24c3c10',
  },
  {
    file: 'NotoSansSymbols-Regular.ttf',
    family: 'Noto Sans Symbols',
    weight: 400,
    style: 'normal',
    scripts: ['Zsym'],
    sha256: 'd0e98e9a2c046594c5021437273943be7e79e0fd980fde125279e22302212595',
  },
  {
    file: 'NotoSansSymbols2-Regular.ttf',
    family: 'Noto Sans Symbols 2',
    weight: 400,
    style: 'normal',
    scripts: ['Zsym'],
    sha256: 'c4a0a80f0041ce4be81e2478faad22776d23edb98ae3f0d19bd37044820ecf9d',
  },
  {
    file: 'NotoSansMath-Regular.ttf',
    family: 'Noto Sans Math',
    weight: 400,
    style: 'normal',
    scripts: ['Zsym', 'Zmth'],
    sha256: 'd51afd5739c7ba6c44fcab35a88160e25dfb69a2d4ad0bd99533f8d894af1f96',
  },
  {
    // Monospaced, for code (adr/0230): not a Noto font, and no script's fallback.
    file: 'JetBrainsMono-Regular.ttf',
    family: 'JetBrains Mono',
    weight: 400,
    style: 'normal',
    scripts: [],
    sha256: 'a0bf60ef0f83c5ed4d7a75d45838548b1f6873372dfac88f71804491898d138f',
  },
  {
    // Monospaced, for code (adr/0230): not a Noto font, and no script's fallback.
    file: 'JetBrainsMono-Italic.ttf',
    family: 'JetBrains Mono',
    weight: 400,
    style: 'italic',
    scripts: [],
    sha256: '9d0a1f7a708e6af183f1193b7e81d40da294f5c67682c085d8401c60aac8ded4',
  },
  {
    // Monospaced, for code (adr/0230): not a Noto font, and no script's fallback.
    file: 'JetBrainsMono-Bold.ttf',
    family: 'JetBrains Mono',
    weight: 700,
    style: 'normal',
    scripts: [],
    sha256: '5590990c82e097397517f275f430af4546e1c45cff408bde4255dad142479dcb',
  },
  {
    // Monospaced, for code (adr/0230): not a Noto font, and no script's fallback.
    file: 'JetBrainsMono-BoldItalic.ttf',
    family: 'JetBrains Mono',
    weight: 700,
    style: 'italic',
    scripts: [],
    sha256: '4039d5ce0ed225bf9c8b2c8c6436290ae2f356b7e90d70fa666227238324aa3b',
  },
  {
    // Colour emoji (adr/0124): not a Noto font, but the set's fallback for emoji.
    file: 'TwemojiMozilla-Regular.ttf',
    family: 'Twemoji Mozilla',
    weight: 400,
    style: 'normal',
    scripts: ['Zsye'],
    sha256: '6d90152ee0d29e82fe2a87793af5aa4b7ad13e6538360889e141e81ed299ee8e',
  },
];

/** The set's ID: changes whenever a file does. */
export const NOTO_ID = `noto-${NOTO_FACES.map((face) => face.sha256.slice(0, 8)).join('')}`;

/** The Noto fallbacks, with the caller's way to read a file by its name. */
export function notoFonts(load: (file: string) => Promise<Uint8Array>): FontFallbacks {
  return { id: NOTO_ID, faces: NOTO_FACES, load: (face) => load(face.file) };
}
