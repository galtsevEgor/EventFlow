'use client';

import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, Copy, KeyRound, QrCode, RotateCw } from 'lucide-react';
import {
  LIVE_QUERY_RECHECK_INTERVAL_MS,
  unwrap,
  type createApiClient,
  type Schemas,
} from '@eventflow/api-client';
import { Alert, Button, Loading } from '@eventflow/ui';
import { formatEventDateTime } from '../format';

const TICKET_ISSUANCE_POLL_INTERVAL_MS = 3_000;
const COPY_FEEDBACK_DURATION_MS = 2_000;
const SPRING_STAGE = { type: 'spring' as const, stiffness: 240, damping: 28, mass: 0.9 };

type BuyerApi = ReturnType<typeof createApiClient>;

function ManualCode({
  api,
  buyer,
  orderId,
  ticketId,
}: {
  api: BuyerApi;
  buyer: string;
  orderId: string;
  ticketId: string;
}) {
  const reduced = useReducedMotion();
  const code = useQuery({
    queryKey: ['ticket-code', buyer, orderId, ticketId],
    queryFn: async ({ signal }) =>
      unwrap(
        await api.client.GET('/api/v1/orders/{id}/tickets/{ticketId}/code', {
          params: { path: { id: orderId, ticketId } },
          cache: 'no-store',
          signal,
        }),
      ).code,
    gcTime: 0,
    staleTime: Infinity,
  });
  const [feedback, setFeedback] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPY_FEEDBACK_DURATION_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setFeedback('Код скопирован.');
    } catch {
      setCopied(false);
      setFeedback('Выделите и скопируйте код вручную.');
    }
  }

  if (code.isPending)
    return (
      <div className="buyer-ticket-code-loading" aria-busy="true">
        <Loading />
        <span className="sr-only">Загружаем код…</span>
      </div>
    );
  if (code.isError)
    return (
      <Alert>
        Код не загрузился. <Button onClick={() => void code.refetch()}>Повторить</Button>
      </Alert>
    );

  return (
    <div className="buyer-ticket-code">
      <p>Покажите код сотруднику, если QR не считывается.</p>
      <code>{code.data}</code>
      <Button variant="secondary" onClick={() => void copy(code.data)}>
        <span className="copy-icon-slot" aria-hidden="true">
          <AnimatePresence mode="wait" initial={false}>
            {copied ? (
              <motion.span
                key="check"
                className="copy-icon-glyph"
                initial={reduced ? false : { scale: 0.6, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                {...(reduced ? {} : { exit: { scale: 0.6, opacity: 0 } })}
                transition={{ duration: 0.16 }}
              >
                <Check size={14} strokeWidth={2.3} />
              </motion.span>
            ) : (
              <motion.span
                key="copy"
                className="copy-icon-glyph"
                initial={reduced ? false : { scale: 0.6, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                {...(reduced ? {} : { exit: { scale: 0.6, opacity: 0 } })}
                transition={{ duration: 0.16 }}
              >
                <Copy size={14} strokeWidth={2} />
              </motion.span>
            )}
          </AnimatePresence>
        </span>
        {copied ? 'Код скопирован' : 'Скопировать код'}
      </Button>
      {feedback && (
        <p className="buyer-ticket-feedback" role="status">
          {feedback}
        </p>
      )}
    </div>
  );
}

function Ticket({
  orderId,
  ticket,
  api,
  buyer,
}: {
  orderId: string;
  ticket: Schemas['OrderTicket'];
  api: BuyerApi;
  buyer: string;
}) {
  const reduced = useReducedMotion();
  const [showQr, setShowQr] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [showCode, setShowCode] = useState(false);
  const frontRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);

  const seat = `Ряд ${ticket.row}, место ${ticket.number}`;
  const qrSrc = `/api/v1/orders/${orderId}/tickets/${ticket.id}/qr${retryCount > 0 ? `?retry=${retryCount}` : ''}`;

  useEffect(() => {
    if (!showQr || imageFailed) return;
    if (imgRef.current?.complete && imgRef.current.naturalWidth > 0) {
      setImageLoaded(true);
    }
  }, [showQr, imageFailed, qrSrc]);

  function handleFrontMove(event: PointerEvent<HTMLDivElement>) {
    if (reduced || event.pointerType !== 'mouse') return;
    const node = frontRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / Math.max(1, rect.width)) * 100;
    const y = ((event.clientY - rect.top) / Math.max(1, rect.height)) * 100;
    node.style.setProperty('--sheen-x', `${x.toFixed(1)}%`);
    node.style.setProperty('--sheen-y', `${y.toFixed(1)}%`);
    node.style.setProperty('--sheen-o', '1');
  }

  function handleFrontLeave() {
    const node = frontRef.current;
    if (!node) return;
    node.style.setProperty('--sheen-o', '0');
  }

  return (
    <li className="buyer-ticket">
      <div className="ticket-pass-stage">
        <motion.div
          className="ticket-pass-card"
          initial={false}
          animate={{ rotateY: showQr ? 180 : 0 }}
          transition={reduced ? { duration: 0.01 } : SPRING_STAGE}
          style={{ transformStyle: 'preserve-3d' }}
        >
          <div
            ref={frontRef}
            className="ticket-pass-face ticket-pass-face--front"
            aria-hidden={showQr}
            onPointerMove={handleFrontMove}
            onPointerLeave={handleFrontLeave}
          >
            <div className="ticket-pass-sheen" aria-hidden="true" />
            <div className="ticket-pass-top">
              <span className="ticket-pass-brand">EVENTFLOW PASS</span>
              <span className="ticket-pass-category">{ticket.categoryName}</span>
            </div>
            <div className="ticket-pass-seat">
              <h3>{seat}</h3>
              <p className="ticket-pass-hint">Нажмите «Показать QR», чтобы перевернуть билет</p>
            </div>
            <div className="ticket-pass-perforation" aria-hidden="true" />
            <div className="ticket-pass-footer">
              <span>Ряд {ticket.row}</span>
              <span>Место {ticket.number}</span>
            </div>
          </div>
          <div className="ticket-pass-face ticket-pass-face--back" aria-hidden={!showQr}>
            <div className="ticket-pass-back-head">
              <strong>{seat}</strong>
              <span>{ticket.categoryName}</span>
            </div>
            {showQr &&
              (imageFailed ? (
                <Alert>
                  QR не загрузился.{' '}
                  <Button
                    onClick={() => {
                      setImageFailed(false);
                      setImageLoaded(false);
                      setRetryCount((n) => n + 1);
                    }}
                  >
                    Повторить
                  </Button>
                </Alert>
              ) : (
                <div className="buyer-ticket-qr-frame">
                  {!imageLoaded && (
                    <div className="buyer-ticket-qr-placeholder" aria-hidden="true">
                      <Loading />
                    </div>
                  )}
                  <motion.img
                    ref={imgRef}
                    key={qrSrc}
                    className="buyer-ticket-qr"
                    src={qrSrc}
                    alt={`QR для входа. ${seat}`}
                    width={220}
                    height={220}
                    initial={reduced ? false : { opacity: 0 }}
                    animate={{ opacity: imageLoaded ? 1 : 0 }}
                    transition={
                      reduced ? { duration: 0.01 } : { duration: 0.28, ease: [0.22, 1, 0.36, 1] }
                    }
                    onLoad={() => setImageLoaded(true)}
                    onError={() => setImageFailed(true)}
                  />
                </div>
              ))}
          </div>
        </motion.div>
      </div>
      <div className="ticket-pass-actions">
        <Button
          variant="secondary"
          aria-expanded={showQr}
          aria-label={`${showQr ? 'Скрыть QR' : 'Показать QR'}: ${seat}`}
          onClick={() => {
            if (!showQr) {
              setImageFailed(false);
            }
            setShowQr((prev) => !prev);
          }}
        >
          {showQr ? (
            <RotateCw size={15} strokeWidth={2} aria-hidden="true" />
          ) : (
            <QrCode size={15} strokeWidth={2} aria-hidden="true" />
          )}
          {showQr ? 'Лицевая сторона' : 'Показать QR'}
        </Button>
        <Button
          variant="secondary"
          aria-expanded={showCode}
          aria-label={`${showCode ? 'Скрыть код' : 'Показать код для ручного ввода'}: ${seat}`}
          onClick={() => setShowCode((prev) => !prev)}
        >
          <KeyRound size={15} strokeWidth={2} aria-hidden="true" />
          {showCode ? 'Скрыть код' : 'Код вручную'}
        </Button>
      </div>
      {showCode && <ManualCode api={api} buyer={buyer} orderId={orderId} ticketId={ticket.id} />}
    </li>
  );
}

export function TicketsPanel({
  order,
  buyer,
  api,
  live,
}: {
  order: Schemas['Order'];
  buyer: string;
  api: BuyerApi;
  live: boolean;
}) {
  const headingId = useId();
  const tickets = useQuery({
    queryKey: ['tickets', order.id, buyer],
    queryFn: async ({ signal }) => {
      const response = await api.client.GET('/api/v1/orders/{id}/tickets', {
        params: { path: { id: order.id } },
        signal,
        cache: 'no-store',
      });
      if (response.response.status === 404) return null;
      if (!response.data) throw new Error('Не удалось загрузить билеты.');
      return response.data.tickets;
    },
    refetchInterval: (query) =>
      query.state.data === null && !query.state.error
        ? live
          ? LIVE_QUERY_RECHECK_INTERVAL_MS
          : TICKET_ISSUANCE_POLL_INTERVAL_MS
        : false,
  });
  const event = useQuery({
    queryKey: ['ticket-event', order.saleId],
    queryFn: async ({ signal }) =>
      unwrap(
        await api.client.GET('/api/v1/events/{id}', {
          params: { path: { id: order.saleId } },
          signal,
        }),
      ),
  });
  return (
    <section className="tickets-panel" aria-labelledby={headingId}>
      <h2 id={headingId}>Билеты</h2>
      {event.data && (
        <p className="tickets-event-meta">
          <time dateTime={event.data.startsAt}>
            {formatEventDateTime(event.data.startsAt, event.data.timeZone)}
          </time>
          {' · '}
          {event.data.city}, {event.data.address}
        </p>
      )}
      {tickets.isError ? (
        <Alert>
          Не удалось загрузить билеты.{' '}
          <Button onClick={() => void tickets.refetch()}>Повторить</Button>
        </Alert>
      ) : tickets.data ? (
        <>
          <p>Покажите QR своего места на входе.</p>
          <ul className="buyer-tickets">
            {tickets.data.map((ticket) => (
              <Ticket key={ticket.id} ticket={ticket} orderId={order.id} api={api} buyer={buyer} />
            ))}
          </ul>
        </>
      ) : (
        <div className="tickets-loading" aria-busy="true">
          <Loading />
          <span className="sr-only">Готовим билеты…</span>
        </div>
      )}
    </section>
  );
}
