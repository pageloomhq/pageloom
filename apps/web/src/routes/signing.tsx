// A signer's page (adr/0222): anyone with a signer's link reads the document and signs by typing
// their name or drawing, after agreeing to sign electronically, or declines. It shows only the
// document's name, the signer's own name and everyone's progress; never the data or other emails.
import { Alert, Badge, Button, Input, Label } from '@pageloom/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createLazyRoute, useParams } from '@tanstack/react-router';
import { Download, Eraser, PenLine } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { t } from '../i18n';
import { ApiError, download, type SignerStatus, type SigningPageInfo, signing } from '../lib/api';

/** The pad's width to its height, as the engine draws strokes (adr/0221). */
const PAD_RATIO = 3;
/** Points closer than this, as a share of the pad's width, are not kept. */
const STEP = 0.004;

const statusText = (status: SignerStatus) =>
  ({
    waiting: t('signing.statusWaiting', 'Waiting'),
    asked: t('signing.statusAsked', 'Asked to sign'),
    signed: t('signing.statusSigned', 'Signed'),
    declined: t('signing.statusDeclined', 'Declined'),
  })[status];

/** A pad to sign on with a mouse, pen or finger: strokes from 0 to 1 across and down. */
function SignaturePad({ onChange }: { onChange: (strokes: number[][]) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<number[][]>([]);
  const drawing = useRef(false);
  const redraw = () => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    if (!element || !context) return;
    const { width, height } = element;
    context.clearRect(0, 0, width, height);
    context.lineWidth = 2.5;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.strokeStyle = '#14286f';
    for (const stroke of strokes.current) {
      context.beginPath();
      for (let i = 0; i < stroke.length; i += 2) {
        const x = (stroke[i] as number) * width;
        const y = (stroke[i + 1] as number) * height;
        if (i === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      }
      context.stroke();
    }
  };
  const at = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const clamp = (n: number) => Math.min(1, Math.max(0, n));
    return [
      Math.round(clamp((event.clientX - box.left) / box.width) * 1000) / 1000,
      Math.round(clamp((event.clientY - box.top) / box.height) * 1000) / 1000,
    ] as const;
  };
  useEffect(redraw, []);
  return (
    <div className="grid gap-2">
      <canvas
        ref={canvas}
        width={600}
        height={600 / PAD_RATIO}
        role="img"
        aria-label={t('signing.drawHere', 'Draw your signature here')}
        className="w-full touch-none rounded-md border bg-surface"
        style={{ aspectRatio: `${PAD_RATIO} / 1` }}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          drawing.current = true;
          strokes.current.push([...at(event)]);
          redraw();
        }}
        onPointerMove={(event) => {
          if (!drawing.current) return;
          const stroke = strokes.current.at(-1);
          if (!stroke) return;
          const [x, y] = at(event);
          const lastX = stroke.at(-2) as number;
          const lastY = stroke.at(-1) as number;
          if (Math.abs(x - lastX) < STEP && Math.abs(y - lastY) < STEP) return;
          stroke.push(x, y);
          redraw();
        }}
        onPointerUp={() => {
          drawing.current = false;
          // A tap is a dot: a stroke needs two points.
          strokes.current = strokes.current.map((s) =>
            s.length === 2 ? [...s, (s[0] as number) + STEP, s[1] as number] : s,
          );
          onChange(strokes.current.map((s) => [...s]));
        }}
      />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="justify-self-start"
        onClick={() => {
          strokes.current = [];
          redraw();
          onChange([]);
        }}
      >
        <Eraser /> {t('signing.clear', 'Clear')}
      </Button>
    </div>
  );
}

function SignForm({ token, info }: { token: string; info: SigningPageInfo }) {
  const client = useQueryClient();
  const [mode, setMode] = useState<'type' | 'draw'>('type');
  const [typed, setTyped] = useState(info.signer.name);
  const [strokes, setStrokes] = useState<number[][]>([]);
  const [consent, setConsent] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  const typedId = useId();
  const consentId = useId();
  const done = (next: SigningPageInfo) => client.setQueryData(['signing', token], next);
  const sign = useMutation({
    mutationFn: () =>
      signing.sign(token, mode === 'type' ? { typed: typed.trim() } : { strokes: strokes }),
    onSuccess: done,
  });
  const decline = useMutation({
    mutationFn: () => signing.decline(token, reason.trim()),
    onSuccess: done,
  });
  const ready = consent && (mode === 'type' ? typed.trim() !== '' : strokes.length > 0);
  return (
    <form
      className="grid gap-4 rounded-md border p-4"
      aria-label={t('signing.signTheDocument', 'Sign the document')}
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) sign.mutate();
      }}
    >
      <div className="flex gap-2" role="radiogroup" aria-label={t('signing.how', 'How to sign')}>
        <Button
          type="button"
          variant={mode === 'type' ? 'primary' : 'outline'}
          size="sm"
          role="radio"
          aria-checked={mode === 'type'}
          onClick={() => setMode('type')}
        >
          {t('signing.type', 'Type')}
        </Button>
        <Button
          type="button"
          variant={mode === 'draw' ? 'primary' : 'outline'}
          size="sm"
          role="radio"
          aria-checked={mode === 'draw'}
          onClick={() => setMode('draw')}
        >
          <PenLine /> {t('signing.draw', 'Draw')}
        </Button>
      </div>
      {mode === 'type' ? (
        <div className="grid gap-1">
          <Label htmlFor={typedId}>{t('signing.yourName', 'Your name')}</Label>
          <Input
            id={typedId}
            value={typed}
            maxLength={100}
            onChange={(event) => setTyped(event.target.value)}
          />
        </div>
      ) : (
        <SignaturePad onChange={setStrokes} />
      )}
      <div className="flex items-start gap-2">
        <input
          id={consentId}
          type="checkbox"
          className="mt-1"
          checked={consent}
          onChange={(event) => setConsent(event.target.checked)}
        />
        <Label htmlFor={consentId} className="font-normal">
          {t(
            'signing.consent',
            'I agree to sign this document electronically, and that my signature here is as binding as one on paper.',
          )}
        </Label>
      </div>
      {(sign.isError || decline.isError) && (
        <Alert variant="danger">
          {(sign.error ?? decline.error) instanceof ApiError
            ? (sign.error ?? decline.error)?.message
            : t('signing.failed', 'That did not work. Try again later.')}
        </Alert>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!ready || sign.isPending}>
          {sign.isPending ? t('signing.signing', 'Signing…') : t('signing.sign', 'Sign')}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setDeclining(!declining)}>
          {t('signing.decline', 'Decline')}
        </Button>
      </div>
      {declining && (
        <div className="grid gap-2">
          <textarea
            aria-label={t('signing.reason', 'Why you decline (optional)')}
            placeholder={t('signing.reason', 'Why you decline (optional)')}
            className="h-20 rounded-md border bg-surface p-2 text-sm"
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          <Button
            type="button"
            variant="outline"
            className="justify-self-start"
            disabled={decline.isPending}
            onClick={() => decline.mutate()}
          >
            {t('signing.confirmDecline', 'Decline to sign')}
          </Button>
        </div>
      )}
    </form>
  );
}

function SigningPage() {
  const { token } = useParams({ from: '/s/$token' });
  const info = useQuery({
    queryKey: ['signing', token],
    queryFn: () => signing.get(token),
    retry: false,
  });
  const get = useMutation({
    mutationFn: () => signing.pdf(token),
    onSuccess: (blob) => download(blob, info.data?.name ?? 'document'),
  });
  const data = info.data;
  return (
    <main className="min-h-dvh bg-bg">
      <div className="mx-auto grid max-w-2xl gap-5 p-6">
        {info.isError ? (
          <Alert variant="danger">
            {info.error instanceof ApiError && info.error.status === 404
              ? t(
                  'signing.linkGone',
                  'This signing link does not work any more. Ask whoever sent it for a new one.',
                )
              : t('signing.couldNotLoad', 'The document could not be loaded. Try again later.')}
          </Alert>
        ) : !data ? (
          <p className="text-fg-muted">{t('signing.loading', 'Loading…')}</p>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-semibold">{data.name}</h1>
              {data.test && <Badge variant="outline">{t('signing.test', 'Test')}</Badge>}
            </div>
            <p className="text-fg-muted">
              {t('signing.hello', 'Hello {name}.', { name: data.signer.name })}
            </p>
            <ol className="grid gap-1 text-sm">
              {data.signers.map((s, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: signers keep their order.
                <li key={`${i}-${s.name}`} className="flex justify-between gap-4">
                  <span>{s.name}</span>
                  <span className="text-fg-muted">{statusText(s.status)}</span>
                </li>
              ))}
            </ol>
            {(data.status === 'pending' || data.status === 'completed') && (
              <Button
                variant="outline"
                className="justify-self-start"
                disabled={get.isPending}
                onClick={() => get.mutate()}
              >
                <Download />{' '}
                {data.status === 'completed'
                  ? t('signing.downloadSigned', 'Download the signed document')
                  : t('signing.readDocument', 'Download the document to read')}
              </Button>
            )}
            {data.status === 'completed' ? (
              <Alert variant="success">
                {t('signing.allSigned', 'Everyone has signed. The signed document is ready.')}
              </Alert>
            ) : data.status !== 'pending' ? (
              <Alert variant="danger">
                {data.status === 'declined'
                  ? t('signing.wasDeclined', 'Someone declined to sign, so this request is closed.')
                  : t('signing.closed', 'This request is closed.')}
              </Alert>
            ) : data.signer.status === 'asked' ? (
              <SignForm token={token} info={data} />
            ) : (
              <Alert variant="success">
                {data.signer.status === 'signed'
                  ? t(
                      'signing.youSigned',
                      'You have signed. You will get an email when everyone has.',
                    )
                  : t('signing.notYourTurn', 'It is not your turn to sign yet.')}
              </Alert>
            )}
          </>
        )}
        <p className="text-xs text-fg-muted">
          {t('signing.madeWithPageloom', 'Signed with Pageloom.')}
        </p>
      </div>
    </main>
  );
}

export const Route = createLazyRoute('/s/$token')({ component: SigningPage });
