// What a PDF says about itself: its Info dictionary and its XMP packet, which always agree
// (adr/0048). Nothing here reads the clock: dates are given, or left out.
import { PdfError } from './error';
import type { ObjectBody } from './object';
import { utf16Hex } from './syntax';

export interface PdfMetadata {
  title?: string;
  author?: string;
  subject?: string;
  keywords?: readonly string[];
  /** What made the content, such as the name of the application. */
  creator?: string;
  /** A language tag, such as `en` or `pt-BR`. */
  language?: string;
  /** Both are left out if not given, so the same input gives the same file. */
  created?: Date;
  modified?: Date;
}

// The software that wrote the file.
export const PRODUCER = 'Pageloom';

const LONGEST = 2048;
const MOST_KEYWORDS = 100;

/** A string of whole characters that XML can hold, and not a very long one. */
function checked(value: string, what: string): string {
  if (value.length > LONGEST)
    throw new PdfError(`the ${what} is longer than ${LONGEST} characters`);
  for (const char of value) {
    const code = char.codePointAt(0) as number;
    if (code >= 0xd800 && code <= 0xdfff) throw new PdfError(`the ${what} has a lone surrogate`);
    // What XML 1.0 does not allow, and the return, which XML would read as a newline: the Info
    // dictionary and XMP would then say different things.
    const bad = code < 0x20 && code !== 9 && code !== 10;
    if (bad || code === 0xfffe || code === 0xffff) {
      throw new PdfError(`the ${what} has a character that metadata cannot hold`);
    }
  }
  return value;
}

/** A tag of letters, digits and hyphens, in the shape language tags have. */
export function checkedLanguage(value: string): string {
  const parts = value.split('-');
  const plain = (part: string) =>
    part.length >= 1 &&
    part.length <= 8 &&
    [...part].every(
      (c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9'),
    );
  const first = parts[0] ?? '';
  const letters = [...first].every((c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z'));
  if (!parts.every(plain) || !letters || value.length > 35) {
    throw new PdfError('the language is not a language tag');
  }
  return value;
}

export function checkedDate(value: Date, what: string): Date {
  const year = value.getUTCFullYear();
  if (Number.isNaN(value.getTime()) || year < 1 || year > 9999) {
    throw new PdfError(`the ${what} date is not a date`);
  }
  return value;
}

const pad = (n: number, size = 2) => String(n).padStart(size, '0');

/** `D:20261206093000Z`, as the Info dictionary writes a date. */
export const pdfDate = (d: Date) =>
  `D:${pad(d.getUTCFullYear(), 4)}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
  `${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;

/** `2026-12-06T09:30:00Z`, as XMP writes one. */
const xmpDate = (d: Date) =>
  `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` +
  `T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}Z`;

const escapeXml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export interface CheckedMetadata {
  title?: string;
  author?: string;
  subject?: string;
  keywords: string[];
  creator?: string;
  language?: string;
  created?: Date;
  modified?: Date;
}

export function checkMetadata(metadata: PdfMetadata = {}): CheckedMetadata {
  const keywords = [...(metadata.keywords ?? [])];
  if (keywords.length > MOST_KEYWORDS) {
    throw new PdfError(`there are more than ${MOST_KEYWORDS} keywords`);
  }
  for (const word of keywords) {
    if (word.includes(',')) throw new PdfError('a keyword has a comma, which would part it in two');
  }
  const text = (value: string | undefined, what: string) =>
    value === undefined ? {} : { [what]: checked(value, what) };
  return {
    ...text(metadata.title, 'title'),
    ...text(metadata.author, 'author'),
    ...text(metadata.subject, 'subject'),
    ...text(metadata.creator, 'creator'),
    keywords: keywords.map((word) => checked(word, 'keyword')),
    ...(metadata.language !== undefined && { language: checkedLanguage(metadata.language) }),
    ...(metadata.created && { created: checkedDate(metadata.created, 'creation') }),
    ...(metadata.modified && { modified: checkedDate(metadata.modified, 'modification') }),
  };
}

/** A text string of a PDF: UTF-16 with its byte order mark, in hex. */
export const textString = (value: string) => `<FEFF${utf16Hex(value)}>`;

/** The Info dictionary. */
export function infoDictionary(metadata: CheckedMetadata): ObjectBody {
  const entries: string[] = [];
  const add = (key: string, value: string | undefined) => {
    if (value !== undefined) entries.push(`/${key} ${textString(value)}`);
  };
  add('Title', metadata.title);
  add('Author', metadata.author);
  add('Subject', metadata.subject);
  if (metadata.keywords.length > 0) add('Keywords', metadata.keywords.join(', '));
  add('Creator', metadata.creator);
  add('Producer', PRODUCER);
  if (metadata.created) entries.push(`/CreationDate (${pdfDate(metadata.created)})`);
  if (metadata.modified) entries.push(`/ModDate (${pdfDate(metadata.modified)})`);
  return { dict: entries.join(' ') };
}

/** The description of PDF/UA's identification schema, for a file that is PDF/A as well. */
const PDFUA_EXTENSION =
  '<rdf:Description rdf:about="" xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/" ' +
  'xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#">' +
  '<pdfaExtension:schemas><rdf:Bag><rdf:li rdf:parseType="Resource">' +
  '<pdfaSchema:schema>PDF/UA Universal Accessibility Schema</pdfaSchema:schema>' +
  '<pdfaSchema:namespaceURI>http://www.aiim.org/pdfua/ns/id/</pdfaSchema:namespaceURI>' +
  '<pdfaSchema:prefix>pdfuaid</pdfaSchema:prefix>' +
  '<pdfaSchema:property><rdf:Seq><rdf:li rdf:parseType="Resource">' +
  '<pdfaProperty:name>part</pdfaProperty:name><pdfaProperty:valueType>Integer</pdfaProperty:valueType>' +
  '<pdfaProperty:category>internal</pdfaProperty:category>' +
  '<pdfaProperty:description>Indicates, which part of ISO 14289 standard is followed</pdfaProperty:description>' +
  '</rdf:li></rdf:Seq></pdfaSchema:property></rdf:li></rdf:Bag></pdfaExtension:schemas></rdf:Description>';

/** The XMP packet, which says what the Info dictionary says. */
export function xmpPacket(metadata: CheckedMetadata, pdfA?: '2b' | '3b', pdfUA?: '1'): ObjectBody {
  const own: string[] = [];
  const language = metadata.language ?? 'x-default';
  if (metadata.title !== undefined) {
    const item = `<rdf:li xml:lang="x-default">${escapeXml(metadata.title)}</rdf:li>`;
    own.push(`<dc:title><rdf:Alt>${item}</rdf:Alt></dc:title>`);
  }
  if (metadata.author !== undefined) {
    own.push(
      `<dc:creator><rdf:Seq><rdf:li>${escapeXml(metadata.author)}</rdf:li></rdf:Seq></dc:creator>`,
    );
  }
  if (metadata.subject !== undefined) {
    const item = `<rdf:li xml:lang="x-default">${escapeXml(metadata.subject)}</rdf:li>`;
    own.push(`<dc:description><rdf:Alt>${item}</rdf:Alt></dc:description>`);
  }
  if (metadata.language !== undefined) {
    own.push(
      `<dc:language><rdf:Bag><rdf:li>${escapeXml(language)}</rdf:li></rdf:Bag></dc:language>`,
    );
  }
  if (metadata.keywords.length > 0) {
    own.push(`<pdf:Keywords>${escapeXml(metadata.keywords.join(', '))}</pdf:Keywords>`);
  }
  own.push(`<pdf:Producer>${PRODUCER}</pdf:Producer>`);
  if (metadata.creator !== undefined) {
    own.push(`<xmp:CreatorTool>${escapeXml(metadata.creator)}</xmp:CreatorTool>`);
  }
  if (metadata.created) own.push(`<xmp:CreateDate>${xmpDate(metadata.created)}</xmp:CreateDate>`);
  if (metadata.modified) own.push(`<xmp:ModifyDate>${xmpDate(metadata.modified)}</xmp:ModifyDate>`);
  const namespaces =
    'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/" ' +
    'xmlns:xmp="http://ns.adobe.com/xap/1.0/"';
  const packet =
    '<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>\n' +
    '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
    `<rdf:Description rdf:about="" ${namespaces}>${own.join('')}</rdf:Description>` +
    (pdfA
      ? '<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">' +
        `<pdfaid:part>${pdfA[0]}</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance></rdf:Description>`
      : '') +
    (pdfUA
      ? '<rdf:Description rdf:about="" xmlns:pdfuaid="http://www.aiim.org/pdfua/ns/id/">' +
        `<pdfuaid:part>${pdfUA}</pdfuaid:part></rdf:Description>`
      : '') +
    // PDF/A allows only the schemas it knows or that the file describes, so PDF/UA's is described.
    (pdfA && pdfUA ? PDFUA_EXTENSION : '') +
    '</rdf:RDF></x:xmpmeta>\n<?xpacket end="w"?>';
  // Not compressed: readers that look for XMP in the file do not inflate it.
  return {
    dict: '/Type /Metadata /Subtype /XML',
    stream: new TextEncoder().encode(packet),
    filter: 'none',
  };
}
