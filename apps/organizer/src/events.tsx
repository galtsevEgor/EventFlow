import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  ArrowUpRight,
  FileEdit,
  Image as ImageIcon,
  ImageOff,
  Pencil,
  Plus,
  ScanLine,
  Sliders,
} from 'lucide-react';
import { Button, Dialog, EmptyState, Field, Loading } from '@eventflow/ui';
import { RollingNumber } from '@eventflow/ui/motion';
import { api, queryClient, unwrap, type Schemas } from './api';
import { ErrorMessage } from './feedback';
import { EventCover } from './event-cover';
import { eventListOptions, invalidateEventList } from './event-queries';
import { EventPublication } from './event-publication';
import { WaitlistSettings } from './waitlist';
import { hasPendingCopy } from './collaboration/cache';

const CollaborativeEditor = lazy(() =>
  import('./collaboration/editor').then((module) => ({ default: module.CollaborativeEditor })),
);
const EventConfiguration = lazy(() =>
  import('./event-configuration').then((module) => ({ default: module.EventConfiguration })),
);
const CheckIn = lazy(() => import('./check-in').then(({ CheckIn }) => ({ default: CheckIn })));

const input = z.object({
  title: z.string().trim().min(2, 'Минимум 2 символа').max(160, 'Максимум 160 символов'),
  description: z.string().trim().max(5000),
});

export function Events({ id, role }: { id: string; role: Schemas['Role'] }) {
  const subject = queryClient.getQueryData<Schemas['Session']>(['session'])?.user?.sub ?? '';
  const [collaborating, setCollaborating] = useState<Schemas['Draft'] | null>(null);
  const [cacheRevision, setCacheRevision] = useState(0);
  const wasCollaborating = useRef(false);
  useEffect(() => {
    if (wasCollaborating.current && collaborating === null) {
      setCacheRevision((v) => v + 1);
    }
    wasCollaborating.current = collaborating !== null;
  }, [collaborating]);
  const events = useQuery(eventListOptions(id));
  const [editing, setEditing] = useState<Schemas['Draft'] | 'new' | null>(null);
  const [configuring, setConfiguring] = useState<Schemas['Draft'] | null>(null);
  const [cover, setCover] = useState<Schemas['Draft'] | null>(null);
  const [admission, setAdmission] = useState<Schemas['Draft'] | null>(null);
  const form = useForm({
    resolver: zodResolver(input),
    defaultValues: { title: '', description: '' },
  });
  const save = useMutation({
    mutationFn: async (body: z.infer<typeof input>) =>
      editing && editing !== 'new'
        ? unwrap(
            await api.client.PATCH('/api/v1/organizations/{id}/events/{eventId}', {
              params: { path: { id, eventId: editing.id } },
              body,
            }),
          )
        : unwrap(
            await api.client.POST('/api/v1/organizations/{id}/events', {
              params: { path: { id } },
              body,
            }),
          ),
    onSuccess: async () => {
      setEditing(null);
      await invalidateEventList(id);
    },
  });
  const canEdit = role !== 'STAFF';
  function edit(draft: Schemas['Draft'] | 'new') {
    save.reset();
    form.reset(draft === 'new' ? { title: '', description: '' } : draft);
    setEditing(draft);
  }
  const allEvents = events.data?.events ?? [];
  const publishedCount = allEvents.filter((item) => item.publication?.state === 'PUBLISHED').length;
  const draftCount = allEvents.length - publishedCount;
  const pendingCopyMap = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const item of allEvents) {
      if (!item.publication) {
        map.set(item.id, hasPendingCopy(subject, id, item.id));
      }
    }
    return map;
  }, [allEvents, subject, id, cacheRevision]);

  return (
    <>
      <div className="section-heading">
        <div>
          <h3>Мероприятия</h3>
          {!canEdit && <p className="muted">Вам доступны только назначенные мероприятия.</p>}
        </div>
        {canEdit && (
          <Button onClick={() => edit('new')}>
            <Plus size={15} strokeWidth={2.2} aria-hidden="true" />
            Новое мероприятие
          </Button>
        )}
      </div>
      {allEvents.length > 0 && (
        <dl className="studio-kpis" aria-label="Сводка мероприятий">
          <div>
            <dt>Всего</dt>
            <dd>
              <RollingNumber value={String(allEvents.length)} />
            </dd>
          </div>
          <div>
            <dt>Опубликовано</dt>
            <dd>
              <RollingNumber value={String(publishedCount)} />
            </dd>
          </div>
          <div>
            <dt>Черновики</dt>
            <dd>
              <RollingNumber value={String(draftCount)} />
            </dd>
          </div>
        </dl>
      )}
      <ErrorMessage error={events.error} />
      {events.isPending && <Loading />}
      {events.data?.events.length === 0 && (
        <EmptyState title="Пока нет мероприятий">
          {canEdit
            ? 'Создайте первый черновик: добавьте название и описание.'
            : 'Попросите владельца назначить вам мероприятие.'}
        </EmptyState>
      )}
      <div className="event-grid">
        {allEvents.map((event) => (
          <article className="event-card" key={event.id}>
            {event.coverId ? (
              <img
                className="cover-preview"
                loading="lazy"
                decoding="async"
                src={`/api/v1/organizations/${id}/events/${event.id}/cover?v=${event.coverId}`}
                alt={`Афиша: ${event.title}`}
              />
            ) : (
              <div className="event-cover-empty">
                <ImageOff size={18} strokeWidth={1.7} aria-hidden="true" />
                <span>Без афиши</span>
              </div>
            )}
            <div className="event-card-summary">
              <h3>{event.title}</h3>
              <p>{event.description || 'Описание ещё не добавлено.'}</p>
              <EventPublication
                id={id}
                event={event}
                canEdit={canEdit}
                pendingCopy={pendingCopyMap.get(event.id) ?? false}
              />
              {canEdit && event.publication?.state === 'PUBLISHED' && (
                <WaitlistSettings organizationId={id} eventId={event.id} />
              )}
            </div>
            <div className="event-card-actions">
              {event.publication?.state === 'PUBLISHED' && (
                <a className="ef-button ef-button--secondary" href={`/events/${event.id}`}>
                  <ArrowUpRight size={14} strokeWidth={2} aria-hidden="true" />
                  Открыть на витрине
                </a>
              )}
              {!event.publication && (
                <Button variant="secondary" onClick={() => setCollaborating(event)}>
                  <FileEdit size={14} strokeWidth={2} aria-hidden="true" />
                  Совместный редактор
                </Button>
              )}
              {event.publication?.state === 'PUBLISHED' && (
                <Button variant="secondary" onClick={() => setAdmission(event)}>
                  <ScanLine size={14} strokeWidth={2} aria-hidden="true" />
                  Контроль входа
                </Button>
              )}
              {canEdit && (
                <Button variant="secondary" onClick={() => setCover(event)}>
                  <ImageIcon size={14} strokeWidth={2} aria-hidden="true" />
                  Афиша
                </Button>
              )}
              {canEdit && (
                <Button
                  variant="secondary"
                  disabled={!!event.publication}
                  onClick={() => setConfiguring(event)}
                >
                  <Sliders size={14} strokeWidth={2} aria-hidden="true" />
                  Настроить продажи
                </Button>
              )}
              {canEdit && (
                <Button variant="secondary" onClick={() => edit(event)}>
                  <Pencil size={14} strokeWidth={2} aria-hidden="true" />
                  Редактировать
                </Button>
              )}
            </div>
          </article>
        ))}
      </div>
      <Dialog
        open={editing !== null}
        onOpenChange={(value) => {
          if (!value) setEditing(null);
        }}
        title={editing === 'new' ? 'Новое мероприятие' : 'Редактировать мероприятие'}
        description={
          editing !== 'new' && editing?.publication
            ? 'Описание будет обновлено на публичной странице мероприятия.'
            : 'Черновик виден только вашей команде.'
        }
      >
        <form onSubmit={form.handleSubmit((data) => save.mutate(data))}>
          <Field
            label="Название мероприятия"
            readOnly={editing !== 'new' && !!editing?.publication}
            maxLength={160}
            error={form.formState.errors.title?.message}
            {...form.register('title')}
          />
          <label className="ef-field">
            <span>Описание</span>
            <textarea
              rows={5}
              maxLength={5000}
              readOnly={editing !== 'new' && !!editing?.collaborative && !editing.publication}
              {...form.register('description')}
            />
            {editing !== 'new' && editing?.collaborative && !editing.publication && (
              <small>
                Описание доступно в совместном редакторе. Здесь можно изменить название.
              </small>
            )}
          </label>
          <ErrorMessage error={save.error} />
          <Button type="submit" disabled={save.isPending}>
            {editing !== 'new' && editing?.publication
              ? 'Сохранить описание'
              : 'Сохранить черновик'}
          </Button>
        </form>
      </Dialog>
      <Dialog
        wide
        open={collaborating !== null}
        onOpenChange={(open) => {
          if (!open) {
            setCollaborating(null);
            void invalidateEventList(id);
          }
        }}
        title="Совместный редактор"
        description={collaborating?.title ?? 'Описание черновика'}
      >
        {collaborating && (
          <Suspense fallback={<Loading />}>
            <CollaborativeEditor
              key={collaborating.id}
              organizationId={id}
              eventId={collaborating.id}
              subject={subject}
            />
          </Suspense>
        )}
      </Dialog>
      <Dialog
        open={admission !== null}
        onOpenChange={(open) => {
          if (!open) setAdmission(null);
        }}
        title="Контроль входа"
        description={admission ? admission.title : 'Проверка билетов'}
      >
        {admission && (
          <Suspense fallback={<Loading />}>
            <CheckIn key={admission.id} organizationId={id} eventId={admission.id} />
          </Suspense>
        )}
      </Dialog>
      <Dialog
        open={cover !== null}
        onOpenChange={(open) => {
          if (!open) setCover(null);
        }}
        title="Афиша мероприятия"
        description="Статичное изображение JPEG, PNG или WebP, до 5 MiB и 16 мегапикселей."
      >
        {cover && <EventCover id={id} event={cover} onSaved={() => setCover(null)} />}
      </Dialog>
      <Dialog
        wide
        open={configuring !== null}
        onOpenChange={(open) => {
          if (!open) setConfiguring(null);
        }}
        title="Настройки продажи"
        description="Заполните расписание, цены и схему мест. Настройки сохраняются в черновике."
      >
        {configuring && (
          <Suspense fallback={<Loading />}>
            <EventConfiguration
              key={configuring.id}
              id={id}
              event={configuring}
              onSaved={() => setConfiguring(null)}
            />
          </Suspense>
        )}
      </Dialog>
    </>
  );
}
