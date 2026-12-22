// Calls to the Pageloom api from the studio: same origin (Vite proxies in development), with the Better
// Auth session cookie. Errors keep the api's code so screens can explain them.

import type { DesignSettings } from '@pageloom/engine';
import type {
  Credits,
  Deployment,
  ImportResult,
  Regression,
  StarterDetail,
  StarterSummary,
  TemplateDetail,
  TemplateSummary,
  VersionDetail,
  VersionSummary,
} from '@pageloom/sdk';

export type {
  Credits,
  Deployment,
  ImportResult,
  Regression,
  StarterDetail,
  StarterSummary,
  TemplateDetail,
  TemplateSummary,
  VersionDetail,
  VersionSummary,
};

export class ApiError extends Error {
  override name = 'ApiError';
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** The api's `details`, such as every problem of a failed import. */
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

type Query = Record<string, string | number | undefined>;

export interface AssistantMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AssistantRequest {
  draft: unknown;
  messages: AssistantMessage[];
  selection?: string[];
}

export interface AssistantReply {
  reply: string;
  commands: { command: string; args: unknown }[];
  choices: string[];
  steps: number;
}

/** An embed token (adr/0194): when set, calls carry it as a bearer token and never send cookies. */
let bearer: string | null = null;

export function setBearer(token: string | null): void {
  bearer = token;
}

/** How a call proves who it is: the session cookie, or the embed token. */
function authInit(headers: Record<string, string> = {}): RequestInit {
  return bearer
    ? { credentials: 'omit', headers: { ...headers, authorization: `Bearer ${bearer}` } }
    : { credentials: 'same-origin', headers };
}

/** Whether the studio runs embedded in a partner's page with an embed token. */
export const embedded = (): boolean => bearer !== null;

/** A file from the API as a blob URL, for an embedded studio, where `src` cannot carry the token. */
export async function blobUrlOf(url: string): Promise<string> {
  const response = await fetch(url, authInit());
  if (!response.ok) throw new ApiError(response.status, 'HTTP_ERROR', response.statusText);
  return URL.createObjectURL(await response.blob());
}

export async function api<T>(
  path: string,
  init: { method?: string; body?: unknown; query?: Query; headers?: Record<string, string> } = {},
): Promise<T> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(init.query ?? {})) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  const url = params.size ? `${path}?${params}` : path;
  const response = await fetch(url, {
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
    ...authInit({
      ...(init.body !== undefined && { 'content-type': 'application/json' }),
      ...init.headers,
    }),
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  return answer<T>(response);
}

/**
 * Every page of a list route that pages with X-Next-Cursor (at most `most` items), as one array.
 */
export async function apiAll<T>(path: string, query: Query = {}, most = 5000): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | null = null;
  do {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== '') params.set(key, String(value));
    }
    if (cursor) params.set('cursor', cursor);
    const response = await fetch(params.size ? `${path}?${params}` : path, authInit());
    out.push(...(await answer<T[]>(response)));
    cursor = response.headers.get('x-next-cursor');
  } while (cursor && out.length < most);
  return out;
}

async function answer<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as {
      code?: string;
      message?: string;
      details?: Record<string, unknown>;
      error?: string | { code?: string; message?: string; details?: Record<string, unknown> };
    };
    // The API's errors carry `code` and `message` at the top, `error` being the status text.
    const error = typeof body.error === 'object' && body.error !== null ? body.error : body;
    throw new ApiError(
      response.status,
      error.code ?? 'HTTP_ERROR',
      error.message ?? response.statusText,
      error.details,
    );
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/** A multipart POST, as file uploads are. */
async function upload<T>(path: string, form: FormData): Promise<T> {
  return answer<T>(await fetch(path, { method: 'POST', ...authInit(), body: form }));
}

export interface TemplateComment {
  id: string;
  templateId: string;
  /** The thread's first comment; null for that comment. */
  threadId: string | null;
  blockId: string | null;
  start: number | null;
  end: number | null;
  quote: string | null;
  /** Empty once deleted. */
  body: string;
  authorId: string | null;
  authorName: string | null;
  resolvedAt: string | null;
  resolvedBy: string | null;
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
}

export interface NewComment {
  body: string;
  threadId?: string;
  blockId?: string;
  start?: number;
  end?: number;
  quote?: string;
}

export interface Suggestion {
  id: string;
  templateId: string;
  baseRevision: number;
  summary: string;
  status: 'open' | 'accepted' | 'rejected' | 'withdrawn';
  authorId: string | null;
  authorName: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  createdAt: string;
  /** The draft was saved since: it can no longer be accepted. */
  stale: boolean;
}

export interface SuggestionChange {
  kind: 'added' | 'removed' | 'changed' | 'moved' | 'settings';
  blockId?: string;
  t?: string;
  area?: string;
  before?: string;
  after?: string;
}

export interface SuggestionDetail extends Suggestion {
  draft: Record<string, unknown>;
  changes: SuggestionChange[];
}

export interface SessionInfo {
  /** `role` is the platform role: `admin` for Pageloom staff. */
  user: { id: string; name: string; email: string; role?: string };
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  role: string;
}

export interface ApiKey {
  id: string;
  name: string;
  mode: 'live' | 'test';
  preview: string;
  scopes: string[];
  environment: 'staging' | 'production' | null;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  lastUsedAt: string | null;
  status: 'active' | 'expired' | 'revoked';
}

export interface AuditEvent {
  id: string;
  seq: number;
  action: string;
  actorId: string | null;
  actorType: string;
  targetType: string;
  targetId: string | null;
  changes: Record<string, unknown> | null;
  createdAt: string;
}

export const SCOPES = ['read', 'generate', 'templates', 'release', 'webhooks', 'audit'] as const;
export type Environment = 'staging' | 'production';

const ws = (workspaceId: string) => `/v1/workspaces/${encodeURIComponent(workspaceId)}`;
const tpl = (workspaceId: string, templateId: string) =>
  `${ws(workspaceId)}/templates/${encodeURIComponent(templateId)}`;

export const auth = {
  session: () => api<SessionInfo | null>('/api/auth/get-session'),
  signIn: (email: string, password: string) =>
    api('/api/auth/sign-in/email', { body: { email, password } }),
  signUp: (name: string, email: string, password: string, invite?: string) =>
    api('/api/auth/sign-up/email', {
      body: { name, email, password },
      ...(invite && { headers: { 'x-pageloom-invite': invite } }),
    }),
  /** Whether anyone may sign up, or only people with a beta invite (adr/0234). */
  signUpMode: () => api<{ mode: 'open' | 'invite' }>('/v1/public/sign-up'),
  invite: (token: string) =>
    api<{ email: string }>(`/v1/public/sign-up/invites/${encodeURIComponent(token)}`),
  signOut: () => api('/api/auth/sign-out', { body: {} }),
  /** Starts single sign-on for the address's domain (adr/0195); answers the identity provider's page. */
  signInSso: (email: string, callbackURL: string) =>
    api<{ url: string }>('/api/auth/sign-in/sso', { body: { email, callbackURL } }),
};

export interface SsoProvider {
  providerId: string;
  type: 'oidc' | 'saml';
  issuer: string;
  domain: string;
  organizationId: string | null;
  domainVerified: boolean;
  oidcConfig?: { clientIdLastFour?: string; discoveryEndpoint?: string };
}

/** A workspace's identity providers, through @better-auth/sso's routes (adr/0195). */
export const sso = {
  list: async (workspaceId: string) =>
    (await api<{ providers: SsoProvider[] }>('/api/auth/sso/providers')).providers.filter(
      (provider) => provider.organizationId === workspaceId,
    ),
  register: (
    workspaceId: string,
    input: {
      providerId: string;
      issuer: string;
      domain: string;
      clientId: string;
      clientSecret: string;
    },
  ) =>
    api<SsoProvider>('/api/auth/sso/register', {
      body: {
        providerId: input.providerId,
        issuer: input.issuer,
        domain: input.domain,
        organizationId: workspaceId,
        oidcConfig: {
          clientId: input.clientId,
          clientSecret: input.clientSecret,
          scopes: ['openid', 'email', 'profile'],
        },
      },
    }),
  requestVerification: (providerId: string) =>
    api<{ domainVerificationToken: string }>('/api/auth/sso/request-domain-verification', {
      body: { providerId },
    }),
  verify: (providerId: string) => api('/api/auth/sso/verify-domain', { body: { providerId } }),
  remove: (providerId: string) => api('/api/auth/sso/delete-provider', { body: { providerId } }),
};

export const workspaces = {
  list: () => api<Workspace[]>('/v1/workspaces'),
  members: (workspaceId: string) => api<WorkspaceMember[]>(`/v1/workspaces/${workspaceId}/members`),
};

export interface WorkspaceMember {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: string;
}

export interface ApprovalRule {
  required: number;
  approvers: string[];
}

export interface PublishRequest {
  id: string;
  templateId: string;
  revision: number;
  note: string;
  status: 'open' | 'approved' | 'rejected' | 'withdrawn' | 'published';
  requestedBy: string | null;
  requesterName: string | null;
  version: number | null;
  createdAt: string;
  closedAt: string | null;
  stale: boolean;
  required: number;
  reviews: {
    reviewerId: string | null;
    reviewerName: string | null;
    decision: 'approve' | 'reject';
    comment: string;
    createdAt: string;
  }[];
}

/** Publishing approvals (adr/0185). */
export const approvals = {
  rule: (workspaceId: string, templateId: string) =>
    api<ApprovalRule>(`/v1/workspaces/${workspaceId}/templates/${templateId}/approvals`),
  setRule: (workspaceId: string, templateId: string, rule: ApprovalRule) =>
    api<ApprovalRule>(`/v1/workspaces/${workspaceId}/templates/${templateId}/approvals`, {
      method: 'PUT',
      body: rule,
    }),
  requests: (workspaceId: string, templateId: string) =>
    api<PublishRequest[]>(`/v1/workspaces/${workspaceId}/templates/${templateId}/publish-requests`),
  request: (workspaceId: string, templateId: string, note: string) =>
    api<PublishRequest>(`/v1/workspaces/${workspaceId}/templates/${templateId}/publish-requests`, {
      method: 'POST',
      body: { note },
    }),
  review: (
    workspaceId: string,
    requestId: string,
    decision: 'approve' | 'reject',
    comment: string,
  ) =>
    api<PublishRequest>(`/v1/workspaces/${workspaceId}/publish-requests/${requestId}/reviews`, {
      method: 'POST',
      body: { decision, comment },
    }),
  withdraw: (workspaceId: string, requestId: string) =>
    api<PublishRequest>(`/v1/workspaces/${workspaceId}/publish-requests/${requestId}`, {
      method: 'DELETE',
    }),
};

export const templates = {
  /** A pdfme template, an HTML document or a fillable PDF (an uploaded asset) as a new draft. */
  import: (
    workspaceId: string,
    input: {
      name: string;
      format: 'html' | 'pdfme' | 'pdf-form' | 'bundle';
      source?: unknown;
      assetId?: string;
    },
  ) => api<ImportResult>(`${ws(workspaceId)}/templates/import`, { body: input }),
  /** The draft (or a published version) as a bundle with its files: a link the browser downloads. */
  exportUrl: (workspaceId: string, templateId: string, version?: number) =>
    `${tpl(workspaceId, templateId)}/export${version === undefined ? '' : `?version=${version}`}`,
  list: (workspaceId: string, query: { q?: string; folder?: string; tag?: string } = {}) =>
    apiAll<TemplateSummary>(`${ws(workspaceId)}/templates`, query),
  get: (workspaceId: string, templateId: string) =>
    api<TemplateDetail>(tpl(workspaceId, templateId)),
  /** Blank, or a copy of a starter (adr/0163). */
  create: (
    workspaceId: string,
    input: { name: string; folder?: string; tags?: string[]; starter?: string },
  ) => api<TemplateDetail>(`${ws(workspaceId)}/templates`, { body: input }),
  update: (
    workspaceId: string,
    templateId: string,
    input: { name?: string; folder?: string; tags?: string[] },
  ) => api<TemplateSummary>(tpl(workspaceId, templateId), { method: 'PATCH', body: input }),
  saveDraft: (workspaceId: string, templateId: string, template: unknown, revision: number) =>
    api<{ revision: number; warnings: TemplateDetail['warnings'] }>(
      `${tpl(workspaceId, templateId)}/draft`,
      { method: 'PUT', body: { template, revision } },
    ),
  /** `acceptBreaking` publishes although the data schema changes in a breaking way (adr/0162). */
  publish: (workspaceId: string, templateId: string, acceptBreaking = false) =>
    api<VersionSummary>(`${tpl(workspaceId, templateId)}/publish`, {
      method: 'POST',
      ...(acceptBreaking && { body: { acceptBreaking } }),
    }),
  /** Comments on the template (adr/0183), oldest first. */
  comments: (workspaceId: string, templateId: string) =>
    api<TemplateComment[]>(`${tpl(workspaceId, templateId)}/comments`),
  comment: (workspaceId: string, templateId: string, body: NewComment) =>
    api<TemplateComment>(`${tpl(workspaceId, templateId)}/comments`, { method: 'POST', body }),
  editComment: (workspaceId: string, commentId: string, body: string) =>
    api<TemplateComment>(`/v1/workspaces/${workspaceId}/comments/${commentId}`, {
      method: 'PATCH',
      body: { body },
    }),
  deleteComment: (workspaceId: string, commentId: string) =>
    api<TemplateComment>(`/v1/workspaces/${workspaceId}/comments/${commentId}`, {
      method: 'DELETE',
    }),
  resolveComment: (workspaceId: string, commentId: string, resolved: boolean) =>
    api<TemplateComment>(`/v1/workspaces/${workspaceId}/comments/${commentId}/resolve`, {
      method: 'POST',
      body: { resolved },
    }),
  /** Suggested changes (adr/0184), newest first. */
  suggestions: (workspaceId: string, templateId: string) =>
    api<Suggestion[]>(`${tpl(workspaceId, templateId)}/suggestions`),
  suggest: (
    workspaceId: string,
    templateId: string,
    body: { template: unknown; baseRevision: number; summary: string },
  ) => api<Suggestion>(`${tpl(workspaceId, templateId)}/suggestions`, { method: 'POST', body }),
  suggestion: (workspaceId: string, suggestionId: string) =>
    api<SuggestionDetail>(`/v1/workspaces/${workspaceId}/suggestions/${suggestionId}`),
  decideSuggestion: (workspaceId: string, suggestionId: string, decision: 'accept' | 'reject') =>
    api<Suggestion>(`/v1/workspaces/${workspaceId}/suggestions/${suggestionId}/${decision}`, {
      method: 'POST',
    }),
  withdrawSuggestion: (workspaceId: string, suggestionId: string) =>
    api<Suggestion>(`/v1/workspaces/${workspaceId}/suggestions/${suggestionId}`, {
      method: 'DELETE',
    }),
  /** One turn of the template assistant (adr/0171): commands come back for the studio to apply. */
  assistant: (workspaceId: string, templateId: string, body: AssistantRequest) =>
    api<AssistantReply>(`${tpl(workspaceId, templateId)}/assistant`, { method: 'POST', body }),
  /** The draft against the latest published version, set by set (adr/0162). */
  regression: (workspaceId: string, templateId: string) =>
    api<Regression>(`${tpl(workspaceId, templateId)}/regression`, { method: 'POST', body: {} }),
  version: (workspaceId: string, templateId: string, number: number) =>
    api<VersionDetail>(`${tpl(workspaceId, templateId)}/versions/${number}`),
  versions: (workspaceId: string, templateId: string) =>
    apiAll<VersionSummary>(`${tpl(workspaceId, templateId)}/versions`),
  deployments: (workspaceId: string, templateId: string) =>
    api<Deployment[]>(`${tpl(workspaceId, templateId)}/deployments`),
  deploy: (workspaceId: string, templateId: string, environment: Environment, version: number) =>
    api<Deployment>(`${tpl(workspaceId, templateId)}/environments/${environment}`, {
      method: 'PUT',
      body: { version },
    }),
  /** One PDF of a published version, as a file (costs one credit per page). */
  generate: async (
    workspaceId: string,
    templateId: string,
    input: { version?: number; environment?: Environment; data: unknown; fileName?: string },
  ): Promise<Blob> => {
    const response = await fetch(`${tpl(workspaceId, templateId)}/generate`, {
      method: 'POST',
      credentials: 'same-origin',
      // A double press makes one PDF and takes credits once.
      headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
      body: JSON.stringify(input),
    });
    if (!response.ok) return answer<never>(response);
    return response.blob();
  },
  /** The same, as an editable Word file (adr/0217). */
  docx: async (
    workspaceId: string,
    templateId: string,
    input: { version?: number; environment?: Environment; data: unknown; fileName?: string },
  ): Promise<Blob> => {
    const response = await fetch(`${tpl(workspaceId, templateId)}/docx`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
      body: JSON.stringify(input),
    });
    if (!response.ok) return answer<never>(response);
    return response.blob();
  },
  rollback: (workspaceId: string, templateId: string, environment: Environment) =>
    api<Deployment>(`${tpl(workspaceId, templateId)}/environments/${environment}/rollback`, {
      method: 'POST',
    }),
};

export interface PublicLink {
  id: string;
  templateId: string;
  name: string;
  environment: Environment;
  mode: 'live' | 'test';
  preview: string;
  createdBy: string | null;
  createdAt: string;
  expiresAt: string | null;
  maxUses: number | null;
  uses: number;
  revokedAt: string | null;
  status: 'active' | 'expired' | 'used' | 'revoked';
}

/** Public form links of a template (adr/0163); the token comes once, when the link is made. */
export const publicLinks = {
  list: (workspaceId: string, templateId: string) =>
    api<PublicLink[]>(`${tpl(workspaceId, templateId)}/public-links`),
  create: (
    workspaceId: string,
    templateId: string,
    input: {
      name: string;
      mode: 'live' | 'test';
      environment?: Environment;
      expiresAt?: string;
      maxUses?: number;
    },
  ) =>
    api<PublicLink & { token: string; path: string }>(
      `${tpl(workspaceId, templateId)}/public-links`,
      {
        body: input,
      },
    ),
  revoke: (workspaceId: string, linkId: string) =>
    api<PublicLink>(`${ws(workspaceId)}/public-links/${encodeURIComponent(linkId)}`, {
      method: 'DELETE',
    }),
};

export interface PublicFormInfo {
  name: string;
  dataSchema: Record<string, unknown> | null;
  test: boolean;
}

/** A public form, for anyone with its link: no session. */
export const publicForms = {
  get: (token: string) => api<PublicFormInfo>(`/v1/public/forms/${encodeURIComponent(token)}`),
  /** Reports the form to Pageloom's staff (adr/0189). */
  report: (token: string, reason: string, details: string) =>
    api<{ received: true }>(`/v1/public/forms/${encodeURIComponent(token)}/report`, {
      body: { reason, details },
    }),
  pdf: async (token: string, data: unknown): Promise<Blob> => {
    const response = await fetch(`/v1/public/forms/${encodeURIComponent(token)}/pdf`, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ data }),
    });
    if (!response.ok) return answer<never>(response);
    return response.blob();
  },
};

export type SignerStatus = 'waiting' | 'asked' | 'signed' | 'declined';
export type SigningStatus = 'pending' | 'completed' | 'declined' | 'canceled' | 'expired';

export interface SigningPageInfo {
  name: string;
  signer: { name: string; fields: string[]; status: SignerStatus };
  status: SigningStatus;
  order: 'sequential' | 'parallel';
  signers: { name: string; status: SignerStatus }[];
  test: boolean;
  expiresAt: string;
}

export interface SigningRequestInfo {
  id: string;
  templateId: string;
  name: string;
  status: SigningStatus;
  order: 'sequential' | 'parallel';
  pages: number;
  createdAt: string;
  expiresAt: string;
  signers: { id: string; name: string; email: string; fields: string[]; status: SignerStatus }[];
}

export interface NewSigning {
  name: string;
  data: unknown;
  version?: number;
  order: 'sequential' | 'parallel';
  signers: { name: string; email: string; fields: string[] }[];
}

const signingPath = (token: string) => `/v1/public/signing/${encodeURIComponent(token)}`;

/** A signer's page, for anyone with their link: no session (adr/0222). */
export const signing = {
  get: (token: string) => api<SigningPageInfo>(signingPath(token)),
  pdf: async (token: string): Promise<Blob> => {
    const response = await fetch(`${signingPath(token)}/pdf`, { credentials: 'omit' });
    if (!response.ok) return answer<never>(response);
    return response.blob();
  },
  sign: (token: string, signature: { typed: string } | { strokes: number[][] }) =>
    api<SigningPageInfo>(`${signingPath(token)}/sign`, { body: { ...signature, consent: true } }),
  decline: (token: string, reason: string) =>
    api<SigningPageInfo>(`${signingPath(token)}/decline`, { body: reason ? { reason } : {} }),
};

/** A workspace's signing requests (adr/0222). */
export const signingRequests = {
  list: (workspaceId: string) => api<SigningRequestInfo[]>(`${ws(workspaceId)}/signing-requests`),
  create: (workspaceId: string, templateId: string, body: NewSigning) =>
    api<SigningRequestInfo & { links: { signerId: string; token: string; path: string }[] }>(
      `${ws(workspaceId)}/templates/${encodeURIComponent(templateId)}/signing-requests`,
      { body },
    ),
  cancel: (workspaceId: string, requestId: string) =>
    api<SigningRequestInfo>(
      `${ws(workspaceId)}/signing-requests/${encodeURIComponent(requestId)}/cancel`,
      { method: 'POST' },
    ),
  pdf: async (workspaceId: string, requestId: string): Promise<Blob> => {
    const response = await fetch(
      `${ws(workspaceId)}/signing-requests/${encodeURIComponent(requestId)}/pdf`,
      authInit(),
    );
    if (!response.ok) return answer<never>(response);
    return response.blob();
  },
};

/** Saves a PDF the browser was given as a download. */
export function download(blob: Blob, fileName: string, extension: 'pdf' | 'docx' = 'pdf') {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${fileName.replace(/[^\w.-]+/g, '-')}.${extension}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Starter templates for a new template (adr/0163); the same for everyone. */
export const starters = {
  list: () => api<StarterSummary[]>('/v1/starters'),
  get: (starterId: string) =>
    api<StarterDetail & { template: { sampleData?: unknown } }>(
      `/v1/starters/${encodeURIComponent(starterId)}`,
    ),
};

export const apiKeys = {
  list: (workspaceId: string) => api<ApiKey[]>(`${ws(workspaceId)}/api-keys`),
  create: (
    workspaceId: string,
    input: { name: string; mode: 'live' | 'test'; scopes: string[]; environment?: Environment },
  ) => api<ApiKey & { key: string }>(`${ws(workspaceId)}/api-keys`, { body: input }),
  renew: (workspaceId: string, keyId: string) =>
    api<ApiKey & { key: string }>(`${ws(workspaceId)}/api-keys/${keyId}/renew`, { body: {} }),
  revoke: (workspaceId: string, keyId: string) =>
    api<ApiKey>(`${ws(workspaceId)}/api-keys/${keyId}`, { method: 'DELETE' }),
};

export interface AdminWorkspaceHit {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  members: number;
}

export interface AdminUserHit {
  id: string;
  name: string;
  email: string;
  role: string;
  banned: boolean;
  banReason: string | null;
  twoFactorEnabled: boolean;
  createdAt: string;
  workspaces: { id: string; name: string; role: string }[];
}

export interface AdminJob {
  id: string;
  templateId: string;
  version: number;
  output: string;
  status: string;
  records: number;
  done: number;
  fileName: string;
  pages: number | null;
  error: Record<string, unknown> | null;
  test: boolean;
  createdAt: string;
  finishedAt: string | null;
}

export interface AdminWorkspace {
  /** Set when staff suspended the workspace (adr/0189). */
  suspension: { reason: string; suspendedAt: string } | null;
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  plan: string;
  requireTwoFactor: boolean;
  credits: Credits;
  members: {
    userId: string;
    name: string;
    email: string;
    role: string;
    twoFactorEnabled: boolean;
    banned: boolean;
    joinedAt: string;
  }[];
  templates: number;
  usage: {
    source: string;
    templateId: string | null;
    version: number | null;
    pages: number;
    credits: number;
    test: boolean;
    createdAt: string;
  }[];
  jobs: AdminJob[];
  webhooks: { id: string; url: string; status: 'active' | 'paused'; pausedReason: string | null }[];
}

export const PLANS = ['free', 'starter', 'pro', 'business', 'enterprise'] as const;

/** Platform staff only (adr/0164); every look is in the workspace's audit log. */
export const admin = {
  workspaces: (q: string) => api<AdminWorkspaceHit[]>('/v1/admin/workspaces', { query: { q } }),
  users: (q: string) => api<AdminUserHit[]>('/v1/admin/users', { query: { q } }),
  workspace: (workspaceId: string) =>
    api<AdminWorkspace>(`/v1/admin/workspaces/${encodeURIComponent(workspaceId)}`),
  audit: (workspaceId: string) =>
    api<{ events: AuditEvent[]; next: number | null }>(
      `/v1/admin/workspaces/${encodeURIComponent(workspaceId)}/audit-events`,
      { query: { limit: 25 } },
    ),
  setPlan: (workspaceId: string, plan: string) =>
    api<{ plan: string }>(`/v1/admin/workspaces/${encodeURIComponent(workspaceId)}/plan`, {
      method: 'PUT',
      body: { plan },
    }),
  grant: (workspaceId: string, amount: number, note: string) =>
    api<Credits>(`/v1/admin/workspaces/${encodeURIComponent(workspaceId)}/credits`, {
      body: { amount, note },
    }),
  ban: (userId: string, banReason: string) =>
    api('/api/auth/admin/ban-user', { body: { userId, ...(banReason && { banReason }) } }),
  unban: (userId: string) => api('/api/auth/admin/unban-user', { body: { userId } }),
  suspend: (workspaceId: string, reason: string) =>
    api<{ suspended: boolean }>(
      `/v1/admin/workspaces/${encodeURIComponent(workspaceId)}/suspension`,
      { method: 'PUT', body: { reason } },
    ),
  unsuspend: (workspaceId: string) =>
    api<{ suspended: boolean }>(
      `/v1/admin/workspaces/${encodeURIComponent(workspaceId)}/suspension`,
      { method: 'DELETE' },
    ),
  reports: (status: 'open' | 'dismissed' | 'actioned' | undefined) =>
    api<AbuseReport[]>('/v1/admin/reports', { query: { status } }),
  decideReport: (reportId: string, status: 'dismissed' | 'actioned', note: string) =>
    api<AbuseReport>(`/v1/admin/reports/${encodeURIComponent(reportId)}`, {
      body: { status, note },
    }),
};

export interface Invitation {
  id: string;
  email: string;
  role: string;
  status: string;
  expiresAt: string;
}

/** A workspace's people, through Better Auth's organization routes (adr/0237). */
export const team = {
  invitations: async (organizationId: string) =>
    (
      await api<Invitation[]>('/api/auth/organization/list-invitations', {
        query: { organizationId },
      })
    ).filter((i) => i.status === 'pending' && new Date(i.expiresAt) > new Date()),
  invite: (organizationId: string, email: string, role: string, resend = false) =>
    api<Invitation>('/api/auth/organization/invite-member', {
      body: { organizationId, email, role, ...(resend && { resend }) },
    }),
  cancel: (invitationId: string) =>
    api('/api/auth/organization/cancel-invitation', { body: { invitationId } }),
  setRole: (organizationId: string, memberId: string, role: string) =>
    api('/api/auth/organization/update-member-role', { body: { organizationId, memberId, role } }),
  remove: (organizationId: string, memberIdOrEmail: string) =>
    api('/api/auth/organization/remove-member', { body: { organizationId, memberIdOrEmail } }),
  leave: (organizationId: string) =>
    api('/api/auth/organization/leave', { body: { organizationId } }),
  /** An invitation as the person invited sees it; 403 until their address is confirmed. */
  invitation: (id: string) =>
    api<Invitation & { organizationId: string; organizationName: string; inviterEmail: string }>(
      '/api/auth/organization/get-invitation',
      { query: { id } },
    ),
  accept: (invitationId: string) =>
    api('/api/auth/organization/accept-invitation', { body: { invitationId } }),
  sendVerification: (email: string, callbackURL: string) =>
    api('/api/auth/send-verification-email', { body: { email, callbackURL } }),
};

export interface BetaInvite {
  id: string;
  email: string;
  note: string;
  status: 'pending' | 'accepted' | 'expired' | 'revoked';
  sentAt: string;
  expiresAt: string;
  acceptedAt: string | null;
}

export interface SentInvite {
  invite: BetaInvite;
  /** Shown once: only its hash is kept. */
  link: string;
  mailed: boolean;
}

/** Beta invites (adr/0234): platform staff. */
export const invites = {
  list: () => api<BetaInvite[]>('/v1/admin/invites'),
  create: (emails: string[], note: string) =>
    api<{
      sent: SentInvite[];
      skipped: { email: string; reason: 'has_account' | 'already_invited' }[];
    }>('/v1/admin/invites', { body: { emails, ...(note && { note }) } }),
  resend: (id: string) =>
    api<SentInvite>(`/v1/admin/invites/${encodeURIComponent(id)}/resend`, { body: {} }),
  revoke: (id: string) =>
    api<BetaInvite>(`/v1/admin/invites/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

export type FeedbackKind = 'problem' | 'idea' | 'other';

export interface FeedbackEntry {
  id: string;
  kind: FeedbackKind;
  message: string;
  route: string;
  release: string;
  browser: string;
  status: 'open' | 'done';
  createdAt: string;
  workspaceId: string;
  workspaceName: string;
  userName: string | null;
  userEmail: string | null;
}

/** Feedback to the Pageloom team (adr/0235): members send it, platform staff read it. */
export const feedback = {
  send: (
    workspaceId: string,
    body: { kind: FeedbackKind; message: string; route: string; release: string },
  ) => api<{ id: string }>(`${ws(workspaceId)}/feedback`, { body }),
  list: (status: FeedbackEntry['status']) =>
    api<FeedbackEntry[]>('/v1/admin/feedback', { query: { status } }),
  setStatus: (id: string, status: FeedbackEntry['status']) =>
    api<FeedbackEntry>(`/v1/admin/feedback/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { status },
    }),
};

export interface AbuseReport {
  id: string;
  workspaceId: string;
  workspaceName: string;
  linkId: string;
  reason: string;
  details: string;
  status: 'open' | 'dismissed' | 'actioned';
  note: string;
  decidedAt: string | null;
  createdAt: string;
}

export const credits = {
  get: (workspaceId: string) => api<Credits>(`${ws(workspaceId)}/credits`),
  usage: (workspaceId: string) => api<{ pages: number }[]>(`${ws(workspaceId)}/usage`),
};

export interface ArchivedDocument {
  id: string;
  templateId: string | null;
  templateName: string;
  version: number | null;
  source: string;
  sourceId: string | null;
  reference: string | null;
  fileName: string;
  contentType: string;
  bytes: number;
  pages: number;
  sha256: string;
  createdAt: string;
  expiresAt: string;
}

/** The document archive (adr/0187): owners and admins. */
export const archive = {
  days: async (workspaceId: string) =>
    (await api<{ settings: { archiveDays: number | null } }>(ws(workspaceId))).settings.archiveDays,
  setDays: (workspaceId: string, archiveDays: number | null) =>
    api<{ archiveDays: number | null }>(`${ws(workspaceId)}/settings`, {
      method: 'PATCH',
      body: { archiveDays },
    }),
  list: (
    workspaceId: string,
    query: { reference?: string | undefined; before?: string | undefined } = {},
  ) =>
    api<{ documents: ArchivedDocument[]; next: string | null }>(`${ws(workspaceId)}/archive`, {
      query: { ...query, limit: 50 },
    }),
  fileUrl: (workspaceId: string, documentId: string) =>
    `${ws(workspaceId)}/archive/${documentId}/file`,
  remove: (workspaceId: string, documentId: string) =>
    api<ArchivedDocument>(`${ws(workspaceId)}/archive/${documentId}`, { method: 'DELETE' }),
};

export const audit = {
  list: (
    workspaceId: string,
    query: { action?: string | undefined; before?: number | undefined } = {},
  ) =>
    api<{ events: AuditEvent[]; next: number | null }>(`${ws(workspaceId)}/audit-events`, {
      query: { ...query, limit: 50 },
    }),
  verify: (workspaceId: string) =>
    api<{ ok: boolean; events: number; brokenAt: number | null }>(
      `${ws(workspaceId)}/audit-events/verify`,
    ),
  exportUrl: (workspaceId: string) => `${ws(workspaceId)}/audit-events/export`,
};

export interface FontFaceInfo {
  id: string;
  family: string;
  weight: number;
  style: 'normal' | 'italic';
  source: 'upload' | 'google';
}

export interface FontFamilyInfo {
  family: string;
  source: 'upload' | 'google';
  faces: FontFaceInfo[];
}

export interface LibraryFamily {
  family: string;
  category: string;
  scripts: string[];
  /** Faces as weight and style, such as `400` or `700italic`. */
  styles: string[];
  /** Whether the API has the letters of the name drawn in the family. */
  preview?: boolean;
}

export interface LibraryQuery {
  q?: string;
  category?: string;
  script?: string;
  sort?: 'popularity' | 'alpha';
  offset?: number;
  limit?: number;
}

/** The design check's settings for the workspace (adr/0161); admins set them. */
export const designCheck = {
  settings: (workspaceId: string) => api<DesignSettings>(`${ws(workspaceId)}/design-check`),
  setSettings: (workspaceId: string, settings: DesignSettings) =>
    api<DesignSettings>(`${ws(workspaceId)}/design-check`, { method: 'PUT', body: settings }),
};

/** The workspace's fonts (My fonts) and the Google Fonts library (fonts.md, "Font picker"). */
export interface EmbedTheme {
  accent?: string;
  accentText?: string;
  radius?: number;
  mode?: 'light' | 'dark' | 'contrast';
  hideBranding?: boolean;
}

export interface EmbedSession {
  id: string;
  templateId: string;
  origin: string;
  theme: EmbedTheme;
  expiresAt: string;
}

/** The embed session of the token in use (adr/0194). */
export const embeds = {
  current: (workspaceId: string) => api<EmbedSession>(`${ws(workspaceId)}/embed-sessions/current`),
};

export const fonts = {
  list: (workspaceId: string) =>
    api<{ families: FontFamilyInfo[]; brand?: string[] }>(`${ws(workspaceId)}/fonts`),
  library: (workspaceId: string, query: LibraryQuery) =>
    api<{ families: LibraryFamily[]; total: number }>(`${ws(workspaceId)}/fonts/library`, {
      query: query as Query,
    }),
  add: (workspaceId: string, family: string, styles?: string[]) =>
    api<FontFamilyInfo>(`${ws(workspaceId)}/fonts/library`, {
      body: styles ? { family, styles } : { family },
    }),
  upload: (workspaceId: string, file: File) => {
    const form = new FormData();
    form.set('file', file);
    return upload<FontFaceInfo>(`${ws(workspaceId)}/fonts`, form);
  },
  setBrand: (workspaceId: string, families: string[]) =>
    api<{ families: string[] }>(`${ws(workspaceId)}/fonts/brand`, {
      method: 'PUT',
      body: { families },
    }),
  previewUrl: (workspaceId: string, family: string) =>
    `${ws(workspaceId)}/fonts/library/preview?family=${encodeURIComponent(family)}`,
  remove: (workspaceId: string, fontId: string) =>
    api<void>(`${ws(workspaceId)}/fonts/${encodeURIComponent(fontId)}`, { method: 'DELETE' }),
  contentUrl: (workspaceId: string, fontId: string) =>
    `${ws(workspaceId)}/fonts/${encodeURIComponent(fontId)}/content`,
};

/** An uploaded picture, cleaned once by the API (adr/0142). */
export interface AssetInfo {
  id: string;
  kind: 'image' | 'pdf';
  name: string;
  mime: string;
  /** In pixels. */
  width: number;
  height: number;
  bytes: number;
  source: 'upload' | 'url-import';
  createdAt: string;
}

export interface AssetPage {
  assets: AssetInfo[];
  /** Pass as `before` for the next page; null on the last. */
  next: string | null;
}

export const assets = {
  upload: (workspaceId: string, file: File) => {
    const form = new FormData();
    form.set('file', file);
    form.set('name', file.name.slice(0, 200) || 'Picture');
    return upload<AssetInfo>(`${ws(workspaceId)}/assets`, form);
  },
  /** "Save a copy" of an https image link: the api fetches it once, safely. */
  importUrl: (workspaceId: string, url: string) =>
    api<AssetInfo>(`${ws(workspaceId)}/assets/import`, { body: { url } }),
  list: (workspaceId: string, query: { q?: string; before?: string; limit?: number } = {}) =>
    api<AssetPage>(`${ws(workspaceId)}/assets`, { query: { kind: 'image', ...query } }),
  remove: (workspaceId: string, assetId: string) =>
    api<void>(`${ws(workspaceId)}/assets/${encodeURIComponent(assetId)}`, { method: 'DELETE' }),
  /** The file: `thumb` (256 px), `normalized` (what PDFs embed) or `original` (a download). */
  content: (workspaceId: string, assetId: string, variant: 'thumb' | 'normalized' | 'original') =>
    `${ws(workspaceId)}/assets/${encodeURIComponent(assetId)}/content?variant=${variant}`,
  base: (workspaceId: string) => `${ws(workspaceId)}/assets`,
};

// Billing (build item 5.1, adr/0167). Amounts are integers in the currency's minor unit.
export type Interval = 'month' | 'year';
export type PaidPlan = 'starter' | 'pro' | 'business';
export type Pack = 'credits-1k' | 'credits-10k' | 'credits-100k';

export interface Catalogue {
  country: string;
  currency: string;
  provider: string;
  plans: { plan: PaidPlan; monthlyCredits: number; prices: Record<Interval, number> }[];
  packs: { pack: Pack; credits: number; price: number }[];
}

export interface BillingAccount {
  country: string;
  currency: string;
  provider: string;
  name: string | null;
  taxId: string | null;
}

export interface BillingSubscription {
  id: string;
  plan: PaidPlan;
  interval: Interval;
  status: 'active' | 'past_due' | 'canceled';
  currency: string;
  amount: number;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  renewableFrom: string;
  endsAt: string;
}

export interface BillingPayment {
  id: string;
  checkoutId: string;
  kind: string;
  status: 'succeeded' | 'failed' | 'refunded';
  currency: string;
  amount: number;
  description: string;
  credits: number;
  reason: string | null;
  createdAt: string;
}

export interface BillingOverview {
  plan: string;
  account: BillingAccount | null;
  subscription: BillingSubscription | null;
  payments: BillingPayment[];
}

export interface CheckoutInfo {
  id: string;
  kind: string;
  status: 'open' | 'paid' | 'failed' | 'expired' | 'cancelled';
  currency: string;
  amount: number;
  description: string;
  url: string | null;
  createdAt: string;
}

export interface MockCheckout {
  id: string;
  state: 'pending' | 'paid' | 'expired' | 'cancelled';
  amount: number;
  currency: string;
  description: string;
  successUrl: string;
  cancelUrl: string;
}

export const billing = {
  catalogue: (country?: string) => api<Catalogue>('/v1/billing/catalogue', { query: { country } }),
  get: (workspaceId: string) => api<BillingOverview>(`${ws(workspaceId)}/billing`),
  setAccount: (
    workspaceId: string,
    body: { country: string; name?: string | null; taxId?: string | null },
  ) => api<BillingAccount>(`${ws(workspaceId)}/billing/account`, { method: 'PUT', body }),
  checkout: (
    workspaceId: string,
    body: { kind: 'plan'; plan: PaidPlan; interval: Interval } | { kind: 'credits'; pack: Pack },
  ) => api<CheckoutInfo>(`${ws(workspaceId)}/billing/checkouts`, { body }),
  checkoutStatus: (workspaceId: string, checkoutId: string) =>
    api<CheckoutInfo>(`${ws(workspaceId)}/billing/checkouts/${encodeURIComponent(checkoutId)}`),
  renew: (workspaceId: string) =>
    api<CheckoutInfo>(`${ws(workspaceId)}/billing/renew`, { method: 'POST' }),
  cancel: (workspaceId: string) =>
    api<BillingOverview>(`${ws(workspaceId)}/billing/cancel`, { method: 'POST' }),
  resume: (workspaceId: string) =>
    api<BillingOverview>(`${ws(workspaceId)}/billing/resume`, { method: 'POST' }),
  /** The mock payment page's checkout (payments are mocked until launch). */
  mockCheckout: (id: string) =>
    api<MockCheckout>(`/v1/billing/mock-checkouts/${encodeURIComponent(id)}`),
  settleMock: (id: string, outcome: 'paid' | 'declined' | 'cancelled') =>
    api<MockCheckout>(`/v1/billing/mock-checkouts/${encodeURIComponent(id)}`, {
      body: { outcome },
    }),
};

// Bulk generation from a spreadsheet (build item 5.2, adr/0168).
export interface SpreadsheetRead {
  sheets: string[];
  sheet: string | null;
  columns: string[];
  rows: number;
  fields: { path: string; type: string | null }[];
  mapping: (string | null)[];
  groupBy: number | null;
  records: Record<string, unknown>[];
  problems: { record: number; code: string; message: string; path?: string }[];
  more: boolean;
}

export interface JobInfo {
  id: string;
  templateId: string;
  version: number;
  output: 'zip' | 'merged';
  status: 'queued' | 'running' | 'succeeded' | 'failed';
  records: number;
  done: number;
  fileName: string;
  pages: number | null;
  error: { code?: string; message?: string } | null;
  test: boolean;
  deliverTo: string[];
  url?: string;
}

export const spreadsheets = {
  read: (
    workspaceId: string,
    file: File,
    options: {
      templateId: string;
      version: number;
      sheet?: string | undefined;
      mapping?: (string | null)[] | undefined;
      groupBy?: number | undefined;
    },
  ) => {
    const form = new FormData();
    form.set('file', file);
    form.set('templateId', options.templateId);
    form.set('version', String(options.version));
    if (options.sheet !== undefined) form.set('sheet', options.sheet);
    if (options.mapping !== undefined) form.set('mapping', JSON.stringify(options.mapping));
    if (options.groupBy !== undefined) form.set('groupBy', String(options.groupBy));
    return upload<SpreadsheetRead>(`${ws(workspaceId)}/spreadsheets/read`, form);
  },
};

export const jobs = {
  create: (
    workspaceId: string,
    body: {
      templateId: string;
      version: number;
      output: 'zip' | 'merged';
      records: unknown[];
      nameField?: string | undefined;
      fileName?: string | undefined;
      deliverTo?: string[] | undefined;
    },
  ) => api<JobInfo>(`${ws(workspaceId)}/jobs`, { body }),
  get: (workspaceId: string, jobId: string) =>
    api<JobInfo>(`${ws(workspaceId)}/jobs/${encodeURIComponent(jobId)}`),
  deliveries: (workspaceId: string, jobId: string) =>
    api<DeliveryInfo[]>(`${ws(workspaceId)}/jobs/${encodeURIComponent(jobId)}/deliveries`),
};

// Delivery (build item 5.3, adr/0169).
export interface EmailSettings {
  kind: 'email';
  to: string[];
  subject?: string;
  message?: string;
  replyTo?: string | null;
}

export interface S3Settings {
  kind: 's3';
  endpoint: string;
  region: string;
  bucket: string;
  prefix?: string;
  accessKeyId: string;
  secretAccessKey?: string;
  pathStyle?: boolean;
}

export interface DeliveryTargetInfo {
  id: string;
  name: string;
  kind: 'email' | 's3';
  settings: Record<string, unknown>;
  enabled: boolean;
  lastError: { code: string; message: string } | null;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface DeliveryInfo {
  id: string;
  jobId: string;
  targetId: string | null;
  targetName: string;
  kind: string;
  status: 'queued' | 'sent' | 'failed';
  attempts: number;
  detail: Record<string, unknown> | null;
  error: { code: string; message: string } | null;
  sentAt: string | null;
}

export const deliveryTargets = {
  list: (workspaceId: string) => api<DeliveryTargetInfo[]>(`${ws(workspaceId)}/delivery-targets`),
  create: (workspaceId: string, body: { name: string; settings: EmailSettings | S3Settings }) =>
    api<DeliveryTargetInfo>(`${ws(workspaceId)}/delivery-targets`, { body }),
  update: (workspaceId: string, id: string, body: { enabled?: boolean; name?: string }) =>
    api<DeliveryTargetInfo>(`${ws(workspaceId)}/delivery-targets/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body,
    }),
  remove: (workspaceId: string, id: string) =>
    api<void>(`${ws(workspaceId)}/delivery-targets/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  test: (workspaceId: string, id: string) =>
    api<{
      ok: boolean;
      detail: Record<string, unknown> | null;
      error: { code: string; message: string } | null;
    }>(`${ws(workspaceId)}/delivery-targets/${encodeURIComponent(id)}/test`, { method: 'POST' }),
};

export type ConnectorKind = 'link' | 'airtable' | 'google-sheets';

export interface ConnectorInfo {
  id: string;
  name: string;
  kind: ConnectorKind;
  /** The settings, without the secret. */
  settings: Record<string, unknown>;
  hasSecret: boolean;
  lastError: { code: string; message: string } | null;
  lastReadAt: string | null;
  createdAt: string;
}

export type ConnectorSettings =
  | { kind: 'link'; url: string; header?: string | null; secret?: string }
  | { kind: 'airtable'; base: string; table: string; view?: string | null; token: string }
  | { kind: 'google-sheets'; url: string };

export interface ConnectorPreview {
  columns: string[] | null;
  mapping: (string | null)[] | null;
  count: number;
  records: unknown[];
}

/** Data connectors (adr/0223): where jobs and schedules read their records. */
export const dataConnectors = {
  list: (workspaceId: string) => api<ConnectorInfo[]>(`${ws(workspaceId)}/data-connectors`),
  create: (workspaceId: string, body: { name: string; settings: ConnectorSettings }) =>
    api<ConnectorInfo>(`${ws(workspaceId)}/data-connectors`, { body }),
  remove: (workspaceId: string, id: string) =>
    api<void>(`${ws(workspaceId)}/data-connectors/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  preview: (workspaceId: string, id: string, templateId: string) =>
    api<ConnectorPreview>(`${ws(workspaceId)}/data-connectors/${encodeURIComponent(id)}/preview`, {
      body: { templateId, environment: 'production' },
    }),
};

export const MARKETPLACE_CATEGORIES = [
  'invoices',
  'certificates',
  'letters',
  'reports',
  'resumes',
  'contracts',
  'labels',
  'other',
] as const;
export type MarketplaceCategory = (typeof MARKETPLACE_CATEGORIES)[number];

export interface ListingInfo {
  id: string;
  name: string;
  summary: string;
  description: string;
  category: MarketplaceCategory;
  tags: string[];
  publisher: string;
  version: number;
  installs: number;
  mine: boolean;
  templateId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NewListingInput {
  version: number;
  summary: string;
  description?: string;
  category: MarketplaceCategory;
  tags?: string[];
  /** The first page as PNG, base64. */
  preview: string;
  agree: true;
}

/** The template marketplace (adr/0224): free sharing of published versions. */
export const marketplace = {
  catalogue: (
    workspaceId: string,
    query: { q?: string; category?: string; sort?: 'popular' | 'new'; page?: number },
  ) =>
    api<{ items: ListingInfo[]; page: number; more: boolean }>(`${ws(workspaceId)}/marketplace`, {
      query: Object.fromEntries(
        Object.entries(query).filter(([, v]) => v !== undefined && v !== ''),
      ) as Record<string, string>,
    }),
  previewUrl: (workspaceId: string, listingId: string) =>
    `${ws(workspaceId)}/marketplace/${encodeURIComponent(listingId)}/preview`,
  install: (workspaceId: string, listingId: string, name?: string) =>
    api<TemplateDetail>(`${ws(workspaceId)}/marketplace/${encodeURIComponent(listingId)}/install`, {
      body: name ? { name } : {},
    }),
  listing: (workspaceId: string, templateId: string) =>
    api<ListingInfo>(`${tpl(workspaceId, templateId)}/listing`),
  list: (workspaceId: string, templateId: string, body: NewListingInput) =>
    api<ListingInfo>(`${tpl(workspaceId, templateId)}/listing`, { method: 'PUT', body }),
  unlist: (workspaceId: string, templateId: string) =>
    api<void>(`${tpl(workspaceId, templateId)}/listing`, { method: 'DELETE' }),
};

/** A mail recipient's unsubscribe link (no session). */
export const unsubscribe = {
  get: (token: string) =>
    api<{ workspace: string; email: string }>(
      `/v1/public/unsubscribe/${encodeURIComponent(token)}`,
    ),
  confirm: (token: string) =>
    api<{ workspace: string; email: string }>(
      `/v1/public/unsubscribe/${encodeURIComponent(token)}`,
      {
        method: 'POST',
      },
    ),
};

// Scheduled generation (build item 5.2, adr/0168).
export interface ScheduleInfo {
  id: string;
  name: string;
  templateId: string;
  environment: string;
  cron: string;
  timeZone: string;
  source: 'records' | 'url' | 'connector';
  url: string | null;
  connectorId: string | null;
  records: number | null;
  output: string;
  enabled: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastJobId: string | null;
  lastError: { code: string; message: string } | null;
  deliverTo: string[];
  createdAt: string;
}

export interface NewScheduleInput {
  name: string;
  templateId: string;
  environment?: 'production' | 'staging';
  cron: string;
  timeZone: string;
  output: 'zip' | 'merged';
  url?: string;
  records?: unknown[];
  connectorId?: string;
  groupBy?: number;
  deliverTo?: string[];
}

export const schedules = {
  list: (workspaceId: string) => api<ScheduleInfo[]>(`${ws(workspaceId)}/schedules`),
  create: (workspaceId: string, body: NewScheduleInput) =>
    api<ScheduleInfo>(`${ws(workspaceId)}/schedules`, { body }),
  update: (workspaceId: string, id: string, body: { enabled?: boolean }) =>
    api<ScheduleInfo>(`${ws(workspaceId)}/schedules/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body,
    }),
  remove: (workspaceId: string, id: string) =>
    api<void>(`${ws(workspaceId)}/schedules/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  run: (workspaceId: string, id: string) =>
    api<ScheduleInfo>(`${ws(workspaceId)}/schedules/${encodeURIComponent(id)}/run`, {
      method: 'POST',
    }),
};
