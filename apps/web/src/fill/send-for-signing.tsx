// Send for signing (adr/0222): the filled version goes to people who each sign some of its signature
// blocks, in turn or all at once. Their links are mailed (mail is mocked) and shown here once; the
// requests of the template are listed with their progress and the signed copy.
import type { JsonValue } from '@pageloom/core';
import { Alert, Button, Input, Label, NativeSelect } from '@pageloom/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Send, Trash2 } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { t } from '../i18n';
import {
  ApiError,
  download,
  type SigningRequestInfo,
  type SigningStatus,
  signingRequests,
} from '../lib/api';

/** The data paths of the template's signature blocks, wherever they stand. */
export function signatureFields(template: unknown): string[] {
  const found = new Set<string>();
  const walk = (node: unknown, depth: number) => {
    if (depth > 200 || node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
      return;
    }
    const record = node as Record<string, unknown>;
    if (record.t === 'signature' && typeof record.field === 'string') found.add(record.field);
    for (const value of Object.values(record)) walk(value, depth + 1);
  };
  walk(template, 0);
  return [...found];
}

interface Row {
  key: number;
  name: string;
  email: string;
  fields: string[];
}

const statusText = (status: SigningStatus) =>
  ({
    pending: t('sendSigning.pending', 'Waiting for signatures'),
    completed: t('sendSigning.completed', 'Signed by everyone'),
    declined: t('sendSigning.declined', 'Declined'),
    canceled: t('sendSigning.canceled', 'Canceled'),
    expired: t('sendSigning.expired', 'Expired'),
  })[status];

function Requests({ workspaceId, templateId }: { workspaceId: string; templateId: string }) {
  const client = useQueryClient();
  const list = useQuery({
    queryKey: ['signing-requests', workspaceId],
    queryFn: () => signingRequests.list(workspaceId),
  });
  const get = useMutation({
    mutationFn: (request: SigningRequestInfo) =>
      signingRequests.pdf(workspaceId, request.id).then((blob) => ({ blob, request })),
    onSuccess: ({ blob, request }) => download(blob, request.name),
  });
  const cancel = useMutation({
    mutationFn: (id: string) => signingRequests.cancel(workspaceId, id),
    onSuccess: () => client.invalidateQueries({ queryKey: ['signing-requests', workspaceId] }),
  });
  const mine = (list.data ?? []).filter((r) => r.templateId === templateId);
  if (mine.length === 0) return null;
  return (
    <ul className="grid gap-2 text-sm" aria-label={t('sendSigning.sent', 'Sent for signing')}>
      {mine.map((r) => (
        <li key={r.id} className="grid gap-1 rounded-md border p-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">{r.name}</span>
            <span className="text-fg-muted">{statusText(r.status)}</span>
          </div>
          <p className="text-fg-muted">
            {r.signers
              .map((s) => `${s.name}: ${s.status === 'signed' ? '✓' : s.status}`)
              .join(' · ')}
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => get.mutate(r)}>
              {r.status === 'completed'
                ? t('sendSigning.downloadSigned', 'Signed copy')
                : t('sendSigning.downloadCurrent', 'Current copy')}
            </Button>
            {r.status === 'pending' && (
              <Button size="sm" variant="ghost" onClick={() => cancel.mutate(r.id)}>
                {t('sendSigning.cancel', 'Cancel request')}
              </Button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function SendForSigning({
  workspaceId,
  templateId,
  version,
  name,
  fields,
  data,
  valid,
}: {
  workspaceId: string;
  templateId: string;
  version: number;
  name: string;
  fields: string[];
  data: JsonValue;
  valid: boolean;
}) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(name);
  const [order, setOrder] = useState<'sequential' | 'parallel'>('sequential');
  const [rows, setRows] = useState<Row[]>(() =>
    fields.map((field, key) => ({ key, name: '', email: '', fields: [field] })),
  );
  const nextKey = useRef(fields.length);
  const titleId = useId();
  const orderId = useId();
  const send = useMutation({
    mutationFn: () =>
      signingRequests.create(workspaceId, templateId, {
        name: title.trim(),
        data,
        order,
        version,
        signers: rows.map((r) => ({
          name: r.name.trim(),
          email: r.email.trim(),
          fields: r.fields,
        })),
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['signing-requests', workspaceId] }),
  });
  const change = (i: number, next: Partial<Row>) =>
    setRows(rows.map((row, j) => (j === i ? { ...row, ...next } : row)));
  const used = new Set(rows.flatMap((r) => r.fields));
  const ready =
    valid &&
    title.trim() !== '' &&
    rows.length > 0 &&
    rows.every((r) => r.name.trim() && /^\S+@\S+\.\S+$/.test(r.email.trim()) && r.fields.length);
  return (
    <section className="grid gap-3" aria-label={t('sendSigning.title', 'Send for signing')}>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" onClick={() => setOpen(!open)}>
          <Send /> {t('sendSigning.title', 'Send for signing')}
        </Button>
      </div>
      {open && (
        <form
          className="grid gap-3 rounded-md border p-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (ready) send.mutate();
          }}
        >
          <div className="grid gap-1">
            <Label htmlFor={titleId}>{t('sendSigning.name', 'Name of the request')}</Label>
            <Input id={titleId} value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="grid gap-1">
            <Label htmlFor={orderId}>{t('sendSigning.order', 'Who signs when')}</Label>
            <NativeSelect
              id={orderId}
              value={order}
              onChange={(e) => setOrder(e.target.value as 'sequential' | 'parallel')}
            >
              <option value="sequential">{t('sendSigning.inTurn', 'One after another')}</option>
              <option value="parallel">{t('sendSigning.atOnce', 'Everyone at once')}</option>
            </NativeSelect>
          </div>
          {rows.map((row, i) => (
            <fieldset key={row.key} className="grid gap-2 rounded-md border p-2">
              <legend className="px-1 text-sm font-medium">
                {t('sendSigning.signer', 'Signer {n}', { n: i + 1 })}
              </legend>
              <div className="grid gap-2 sm:grid-cols-2">
                <Input
                  aria-label={t('sendSigning.signerName', 'Name')}
                  placeholder={t('sendSigning.signerName', 'Name')}
                  value={row.name}
                  onChange={(e) => change(i, { name: e.target.value })}
                />
                <Input
                  type="email"
                  aria-label={t('sendSigning.signerEmail', 'Email')}
                  placeholder={t('sendSigning.signerEmail', 'Email')}
                  value={row.email}
                  onChange={(e) => change(i, { email: e.target.value })}
                />
              </div>
              <div className="flex flex-wrap gap-3 text-sm">
                {fields.map((field) => {
                  const mine = row.fields.includes(field);
                  return (
                    <label key={field} className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={mine}
                        disabled={!mine && used.has(field)}
                        onChange={(e) =>
                          change(i, {
                            fields: e.target.checked
                              ? [...row.fields, field]
                              : row.fields.filter((f) => f !== field),
                          })
                        }
                      />
                      {field}
                    </label>
                  );
                })}
              </div>
              {rows.length > 1 && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="justify-self-start"
                  onClick={() => setRows(rows.filter((_, j) => j !== i))}
                >
                  <Trash2 /> {t('sendSigning.remove', 'Remove signer')}
                </Button>
              )}
            </fieldset>
          ))}
          {rows.length < 10 && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="justify-self-start"
              onClick={() =>
                setRows([...rows, { key: nextKey.current++, name: '', email: '', fields: [] }])
              }
            >
              <Plus /> {t('sendSigning.add', 'Add a signer')}
            </Button>
          )}
          {send.isError && (
            <Alert variant="danger">
              {send.error instanceof ApiError
                ? send.error.message
                : t('sendSigning.failed', 'The request could not be sent.')}
            </Alert>
          )}
          {send.isSuccess && (
            <Alert variant="success">
              <p>
                {t(
                  'sendSigning.sentDone',
                  'Sent. The signers asked now get their links by email; these are shown only once:',
                )}
              </p>
              <ul className="mt-1 grid gap-1 break-all text-xs">
                {send.data.links.map((link) => (
                  <li key={link.signerId}>{`${window.location.origin}${link.path}`}</li>
                ))}
              </ul>
            </Alert>
          )}
          <Button type="submit" className="justify-self-start" disabled={!ready || send.isPending}>
            {t('sendSigning.send', 'Send')}
          </Button>
          <p className="text-xs text-fg-muted">
            {t('sendSigning.cost', 'Costs one credit per page, once. Signers need no account.')}
          </p>
        </form>
      )}
      <Requests workspaceId={workspaceId} templateId={templateId} />
    </section>
  );
}
