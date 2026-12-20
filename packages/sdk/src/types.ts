// Shapes of the Pageloom API v1, as the server sends them (docs/api/openapi.json is the full
// reference). Dates are ISO 8601 strings. Additive fields may appear at any time.

export type Environment = 'staging' | 'production';

/** Pin a published version: an environment, or a version number (one of the two). */
export interface Pin {
  environment?: Environment;
  version?: number;
}

/** A template: model v2 JSON, or an HTML template (`{ kind: 'html', html, css, ... }`). */
export type TemplateJson = Record<string, unknown>;

export interface Problem {
  code: string;
  message: string;
  path?: string;
  stage: string;
  details?: Record<string, unknown>;
}

export interface LintIssue {
  code: string;
  severity: string;
  message: string;
  path?: string;
}

export interface TemplateSummary {
  id: string;
  name: string;
  /** `''` for the top, else folder names joined by `/`. */
  folder: string;
  /** Lower case labels. */
  tags: string[];
  kind: 'designed' | 'html';
  draftRevision: number;
  latestVersion: number | null;
  environments: { staging: number | null; production: number | null };
  updatedAt: string;
}

/** A starter template to begin from (adr/0163). */
export interface StarterSummary {
  id: string;
  name: string;
  description: string;
  category: string;
  tags: string[];
  /** The document kind, the same in every style. */
  layout: string;
  /** The style's name, such as `Swiss`. */
  style: string;
  /** The first section's page in points. */
  page: { width: number; height: number };
}

export interface StarterDetail extends StarterSummary {
  template: TemplateJson;
}

export interface TemplateDetail extends TemplateSummary {
  draft: TemplateJson;
  warnings: LintIssue[];
}

export interface VersionSummary {
  number: number;
  hash: string;
  engineVersion: string;
  profile: string;
  requires: { engine: string; plugins: Record<string, number> };
  createdAt: string;
}

/** A note from a layout: an engine warning, a design check issue or an error. */
export interface RegressionNote {
  code: string;
  message: string;
  path?: string;
}

/** One layout of one sample data set in a regression check. */
export interface RegressionSide {
  pages: number;
  /** SHA-256 of each page's display list: equal hashes draw equal pages. */
  pageHashes: string[];
  warnings: RegressionNote[];
  errors: (RegressionNote & { stage: string })[];
}

/** A data schema change from the published version to the draft (adr/0162). */
export interface SchemaChange {
  code: string;
  /** The data path, such as `items[].qty`; `''` for the data itself. */
  path: string;
  message: string;
  /** Data the old schema accepted may be refused by the new one. */
  breaking: boolean;
}

/** The draft against a published version, set by set (adr/0162). */
export interface Regression {
  draftRevision: number;
  against?: { number: number; engineVersion: string; profile: string };
  schema: { changes: SchemaChange[]; breaking: boolean };
  engine: {
    from?: { version: string; profile: string };
    to: { version: string; profile: string };
    notes: string[];
    sets: {
      id: string;
      name: string;
      changedPages: number[];
      pagesBefore: number;
      pagesAfter: number;
    }[];
  };
  sets: {
    id: string;
    name: string;
    before?: RegressionSide;
    after: RegressionSide;
    /** Page numbers, from 1, that draw differently or are on one side only. */
    changedPages: number[];
    newWarnings: RegressionNote[];
    goneWarnings: RegressionNote[];
  }[];
}

export interface VersionDetail extends VersionSummary {
  template: TemplateJson;
}

export interface Deployment {
  environment: Environment;
  version: number;
  rollback: boolean;
  createdAt: string;
}

export interface Validation {
  ok: boolean;
  version: number;
  errors: Problem[];
  warnings: Problem[];
  pages?: number;
}

export interface HtmlValidation {
  ok: boolean;
  errors: Problem[];
  warnings: Problem[];
  pages?: number;
}

/** What is done to the finished PDF: password, extra pages, watermark (adr/0148). */
export interface PdfOptions {
  password?: {
    user?: string;
    owner: string;
    permissions?: Array<'print' | 'copy' | 'modify' | 'annotate'>;
  };
  /** PDF asset ids whose pages come first. */
  prepend?: string[];
  /** PDF asset ids whose pages come last. */
  append?: string[];
  /** The title a PDF reader shows; for `pdfUA` it defaults to the file name. */
  title?: string;
  /** Archival PDF/A (adr/0123): not with a password or prepend/append; 2b takes no attachments. */
  pdfA?: '2b' | '3b';
  /** Accessible PDF/UA-1 (adr/0174): needs a title and the template's language. */
  pdfUA?: '1';
  /**
   * An e-invoice (Factur-X, ZUGFeRD 2, XRechnung; adr/0175): the invoice's CII XML is attached and the
   * file is PDF/A-3b. The profile is read from the XML unless given.
   */
  invoice?: {
    xml: string;
    profile?: 'MINIMUM' | 'BASIC WL' | 'BASIC' | 'EN 16931' | 'EXTENDED' | 'XRECHNUNG';
  };
  /** Kept with the PDF in the workspace's archive, when it is on (adr/0187): such as an invoice number. */
  archiveReference?: string;
  /**
   * A PAdES signature (adr/0177), on a direct generate only (jobs refuse it): the key is used for
   * this request and kept nowhere. `field` names an empty signature block to sign in.
   */
  signature?: {
    certificate: string;
    privateKey: string;
    reason?: string;
    location?: string;
    field?: string;
    timestampUrl?: string;
  };
  watermark?: {
    text: string;
    opacity?: number;
    angle?: number;
    pages?: 'all' | 'first';
    /** `#rrggbb`. */
    color?: string;
  };
}

/** A finished PDF. */
export interface Pdf {
  bytes: Uint8Array;
  /** The name the server offers the file under. */
  fileName: string | null;
  /** Skipped features and notes (HTML rendering). */
  warnings: Problem[];
  requestId: string | null;
}

export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed';

export interface Job {
  id: string;
  templateId: string;
  version: number;
  output: 'zip' | 'merged';
  status: JobStatus;
  records: number;
  done: number;
  fileName: string;
  pages: number | null;
  size: number | null;
  error: Record<string, unknown> | null;
  test: boolean;
  createdAt: string;
  finishedAt: string | null;
  expiresAt: string | null;
  /** A link to the file, valid for 15 minutes, once the job succeeded. */
  url?: string;
}

export interface NewJob extends Pin {
  templateId: string;
  output: 'zip' | 'merged';
  records: unknown[];
  nameField?: string;
  fileName?: string;
  pdf?: PdfOptions;
}

export interface Asset {
  id: string;
  kind: 'image' | 'pdf';
  name: string;
  checksum: string;
  mime: string;
  width: number;
  height: number;
  hasAlpha: boolean;
  bytes: number;
  sourceFormat: string | null;
  source: 'upload' | 'url-import';
  createdAt: string;
}

export interface AssetPage {
  assets: Asset[];
  /** Pass as `before` for the next page; null on the last page. */
  next: string | null;
}

export interface FontFace {
  id: string;
  family: string;
  weight: number;
  style: 'normal' | 'italic';
  mime: string;
  bytes: number;
  checksum: string;
  source: 'upload' | 'google';
  createdAt: string;
}

export interface FontFamily {
  family: string;
  source: 'upload' | 'google';
  faces: FontFace[];
}

export interface LibraryFamily {
  family: string;
  category: string;
  scripts: string[];
  styles: string[];
}

export interface ImportResult extends TemplateDetail {
  report: { warnings: Problem[]; assets: string[] };
}

export interface LedgerEntry {
  id: string;
  amount: number;
  kind: 'grant' | 'debit' | 'refund' | 'adjust';
  source: string;
  note: string | null;
  createdAt: string;
}

export interface Credits {
  balance: number;
  plan: string;
  entries: LedgerEntry[];
}

export interface UsageEntry {
  source: string;
  templateId: string | null;
  version: number | null;
  pages: number;
  credits: number;
  test: boolean;
  createdAt: string;
}

export type WebhookEventType =
  | 'job.succeeded'
  | 'job.failed'
  | 'template.published'
  | 'template.deployed'
  | 'credits.granted'
  | 'credits.low'
  | 'api_key.created'
  | 'api_key.renewed'
  | 'api_key.revoked'
  | 'audit.recorded'
  | 'webhook.test';

export interface WebhookEndpoint {
  id: string;
  url: string;
  description: string | null;
  events: string[];
  status: 'active' | 'paused';
  pausedReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookDelivery {
  id: string;
  eventId: string;
  type: string;
  status: string;
  attempts: number;
  responseStatus: number | null;
  lastError: string | null;
  nextAttemptAt: string | null;
  createdAt: string;
  finishedAt: string | null;
  replayOf: string | null;
}

/** The body of a webhook request. */
export interface WebhookEvent<T = Record<string, unknown>> {
  id: string;
  type: WebhookEventType;
  createdAt: string;
  workspaceId: string;
  data: T;
}
