// Files carried inside a PDF (adr/0052). The writer holds them as the caller gave them: what an
// attachment means, such as the XML of an invoice, is for the caller to say.
import { PdfError } from './error';
import { checkedDate, type InvoiceLevel, invoiceFileName, pdfDate, textString } from './metadata';
import type { ObjectBody } from './object';
import { formatName, formatNumber, hexByte } from './syntax';

export type AttachmentRelationship =
  | 'Data'
  | 'Source'
  | 'Alternative'
  | 'Supplement'
  | 'Unspecified';

export interface PdfAttachment {
  /** The name the file has when taken out, without a folder. */
  name: string;
  data: Uint8Array;
  /** Such as `application/xml`. */
  mime: string;
  description?: string;
  /** How the file stands to the document; `Unspecified` if not said. */
  relationship?: AttachmentRelationship;
  /** Left out of the file if not given. */
  modified?: Date;
}

export const MOST_ATTACHMENTS = 100;
export const LARGEST_ATTACHMENT = 20_000_000;
export const MOST_ATTACHED = 100_000_000;
const LONGEST_NAME = 255;
const RELATIONSHIPS = new Set(['Data', 'Source', 'Alternative', 'Supplement', 'Unspecified']);

/** The characters of a MIME token, which are those of a media type's type and subtype. */
const isAlphanumeric = (char: string) =>
  (char >= 'a' && char <= 'z') || (char >= 'A' && char <= 'Z') || (char >= '0' && char <= '9');
const isToken = (char: string) => isAlphanumeric(char) || '!#$&-^_.+'.includes(char);

function checkMime(mime: string): void {
  const [type, subtype, more] = mime.split('/');
  const token = (part: string | undefined) =>
    part !== undefined &&
    part.length > 0 &&
    part.length <= 127 &&
    // RFC 6838: each begins with a letter or a digit.
    isAlphanumeric(part[0] as string) &&
    [...part].every(isToken);
  if (more !== undefined || !token(type) || !token(subtype)) {
    throw new PdfError('an attachment needs a media type such as application/xml');
  }
}

// Names that Windows takes for devices, with or without an extension.
const DEVICES = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  ...Array.from({ length: 10 }, (_, i) => `COM${i}`),
  ...Array.from({ length: 10 }, (_, i) => `LPT${i}`),
]);

// Control, format and separator characters: invisible ones, or ones that turn the order of what is
// shown around, which can make a name look like another.
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

function checkName(name: string): void {
  if (name === '' || name.length > LONGEST_NAME) {
    throw new PdfError(`an attachment's name has from 1 to ${LONGEST_NAME} characters`);
  }
  for (const char of name) {
    const code = char.codePointAt(0) as number;
    if (code >= 0xd800 && code <= 0xdfff) {
      throw new PdfError('an attachment name has a lone surrogate');
    }
    // A path separator would take the file out of the folder it is saved in, and the rest
    // are not characters of a file's name.
    if (INVISIBLE.test(char) || '/\\:*?"<>|'.includes(char)) {
      throw new PdfError('an attachment name has a character a file name cannot hold');
    }
  }
  if (name === '.' || name === '..') throw new PdfError('an attachment needs a name of its own');
  // Windows takes a dot or a space off the end of a name.
  if (name.endsWith('.') || name.endsWith(' ')) {
    throw new PdfError('an attachment name ends in a dot or a space');
  }
  const stem = (name.split('.')[0] as string).trimEnd().toUpperCase();
  if (DEVICES.has(stem)) throw new PdfError('an attachment name is that of a device on Windows');
}

export function checkAttachments(files: readonly PdfAttachment[] = []): void {
  if (files.length > MOST_ATTACHMENTS) {
    throw new PdfError(`there are more than ${MOST_ATTACHMENTS} attachments`);
  }
  const names = new Set<string>();
  let total = 0;
  for (const file of files) {
    checkName(file.name);
    checkMime(file.mime);
    // Names are compared as a reader's file list is, without regard to case.
    // Names that look alike are one on a disk: letters of other cases, and accents written two ways.
    const key = file.name.normalize('NFC').toLowerCase();
    if (names.has(key)) throw new PdfError('two attachments have the same name');
    names.add(key);
    if (file.data.length > LARGEST_ATTACHMENT) {
      throw new PdfError(`an attachment is larger than ${LARGEST_ATTACHMENT} bytes`);
    }
    total += file.data.length;
    if (total > MOST_ATTACHED)
      throw new PdfError(`the attachments are larger than ${MOST_ATTACHED} bytes`);
    if (file.relationship !== undefined && !RELATIONSHIPS.has(file.relationship)) {
      throw new PdfError('an attachment has a relationship that does not exist');
    }
    if (file.description !== undefined) {
      if (file.description.length > 2048)
        throw new PdfError('an attachment description is too long');
      textString(file.description);
    }
    if (file.modified) checkedDate(file.modified, 'attachment');
  }
}

/** The name as a byte string that old readers can read: other characters are `_`. */
const fallbackName = (name: string) =>
  `<${Array.from(name, (char) =>
    (char.codePointAt(0) as number) < 0x7f ? char.charCodeAt(0) : 0x5f,
  )
    .map((code) => hexByte(code))
    .join('')}>`;

/** The embedded file and the specification that names it, as objects; `file` is its number. */
export function attachmentObjects(
  { name, data, mime, description, relationship = 'Unspecified', modified }: PdfAttachment,
  file: number,
): { stream: ObjectBody; specification: ObjectBody } {
  const params = `/Size ${formatNumber(data.length)}${modified ? ` /ModDate (${pdfDate(modified)})` : ''}`;
  return {
    stream: {
      dict: `/Type /EmbeddedFile /Subtype ${formatName(mime)} /Params << ${params} >>`,
      stream: data,
    },
    specification: {
      dict: [
        '/Type /Filespec',
        `/F ${fallbackName(name)}`,
        `/UF ${textString(name)}`,
        `/EF << /F ${file} 0 R /UF ${file} 0 R >>`,
        `/AFRelationship /${relationship}`,
        ...(description !== undefined ? [`/Desc ${textString(description)}`] : []),
      ].join(' '),
    },
  };
}

/**
 * The attachment that carries an e-invoice's XML: named as readers look for it, data for the
 * smallest profiles and the same invoice (Alternative) for the rest (adr/0175).
 */
export function invoiceAttachment(xml: Uint8Array, level: InvoiceLevel): PdfAttachment {
  return {
    name: invoiceFileName(level),
    data: xml,
    mime: 'text/xml',
    relationship: level === 'MINIMUM' || level === 'BASIC WL' ? 'Data' : 'Alternative',
  };
}
