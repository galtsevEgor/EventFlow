import { lazy, Suspense, useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Activity, BarChart3, Calendar, Pencil, Plus, Receipt, Users } from 'lucide-react';
import { Badge, Button, Dialog, EmptyState, Field, Loading } from '@eventflow/ui';
import { SPRING_TACTILE } from '@eventflow/ui/motion';
import { api, queryClient, roles, unwrap } from './api';
import { ErrorMessage } from './feedback';

const Events = lazy(() => import('./events').then(({ Events }) => ({ default: Events })));
const Team = lazy(() => import('./team').then(({ Team }) => ({ default: Team })));
const ProductAnalytics = lazy(() =>
  import('./product-analytics').then(({ ProductAnalytics }) => ({ default: ProductAnalytics })),
);
const SalesStatistics = lazy(() =>
  import('./sales-statistics').then(({ SalesStatistics }) => ({ default: SalesStatistics })),
);
const OrderRefunds = lazy(() =>
  import('./order-refunds').then(({ OrderRefunds }) => ({ default: OrderRefunds })),
);

const input = z.object({
  name: z.string().trim().min(2, 'Минимум 2 символа').max(100, 'Максимум 100 символов'),
});

export function Organizations({
  selected,
  onSelect,
}: {
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const list = useQuery({
    queryKey: ['organizations'],
    queryFn: async () => unwrap(await api.client.GET('/api/v1/organizations')),
  });
  const form = useForm({ resolver: zodResolver(input), defaultValues: { name: '' } });
  const create = useMutation({
    mutationFn: async (body: z.infer<typeof input>) =>
      unwrap(await api.client.POST('/api/v1/organizations', { body })),
    onSuccess: async (org) => {
      setOpen(false);
      form.reset();
      onSelect(org.id);
      await queryClient.invalidateQueries({ queryKey: ['organizations'] });
    },
  });

  const orgs = list.data?.organizations;
  const validSelected = selected && orgs?.some((org) => org.id === selected) ? selected : null;
  const activeId = orgs ? (validSelected ?? orgs[0]?.id ?? null) : selected;

  useEffect(() => {
    if (!orgs || !selected || validSelected) return;
    if (orgs[0]) {
      onSelect(orgs[0].id);
    } else {
      history.replaceState(null, '', '/organizer/');
    }
  }, [orgs, selected, validSelected, onSelect]);

  return (
    <section className="workspace">
      <div className="section-heading workspace-heading">
        <h1>Организации</h1>
        <Button
          onClick={() => {
            create.reset();
            setOpen(true);
          }}
        >
          <Plus size={16} strokeWidth={2.2} aria-hidden="true" />
          Создать организацию
        </Button>
      </div>
      <ErrorMessage error={list.error} />
      {list.isPending && <Loading />}
      {orgs && orgs.length > 0 && (
        <div className="organization-tabs" aria-label="Организации">
          {orgs.map((org) => {
            const active = org.id === activeId;
            return (
              <button
                type="button"
                className={active ? 'organization-tab active' : 'organization-tab'}
                aria-pressed={active}
                key={org.id}
                onClick={() => onSelect(org.id)}
              >
                {active && (
                  <motion.span
                    layoutId="org-selector-pill"
                    className="organization-tab-pill"
                    transition={reduced ? { duration: 0 } : SPRING_TACTILE}
                    aria-hidden="true"
                  />
                )}
                <span className="organization-tab-content">
                  <span>{org.name}</span>
                  <Badge>{roles[org.role]}</Badge>
                </span>
              </button>
            );
          })}
        </div>
      )}
      {orgs?.length === 0 && (
        <EmptyState title="Начните со своей команды">
          Создайте организацию, пригласите участников и сохраните первое мероприятие.
        </EmptyState>
      )}
      {activeId && <Organization key={activeId} id={activeId} />}
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Новая организация"
        description="Вы станете владельцем и сможете приглашать участников."
      >
        <form onSubmit={form.handleSubmit((data) => create.mutate(data))}>
          <Field
            label="Название организации"
            maxLength={100}
            error={form.formState.errors.name?.message}
            {...form.register('name')}
          />
          <ErrorMessage error={create.error} />
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? 'Создание…' : 'Создать'}
          </Button>
        </form>
      </Dialog>
    </section>
  );
}

type StudioTab = 'events' | 'team' | 'statistics' | 'orders' | 'analytics';

function Organization({ id }: { id: string }) {
  const reduced = useReducedMotion();
  const org = useQuery({
    queryKey: ['organization', id],
    queryFn: async () =>
      unwrap(await api.client.GET('/api/v1/organizations/{id}', { params: { path: { id } } })),
  });
  const [tab, setTab] = useState<StudioTab>('events');
  const [editing, setEditing] = useState(false);
  const form = useForm({ resolver: zodResolver(input), defaultValues: { name: '' } });
  const rename = useMutation({
    mutationFn: async (body: z.infer<typeof input>) =>
      unwrap(
        await api.client.PATCH('/api/v1/organizations/{id}', { params: { path: { id } }, body }),
      ),
    onSuccess: async () => {
      setEditing(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['organization', id] }),
        queryClient.invalidateQueries({ queryKey: ['organizations'] }),
        queryClient.invalidateQueries({ queryKey: ['audit', id] }),
      ]);
    },
  });
  if (org.isPending) return <Loading />;
  if (org.error || !org.data) return <ErrorMessage error={org.error} />;
  const navItems: Array<{ id: StudioTab; label: string; icon: typeof Calendar; visible: boolean }> =
    [
      { id: 'events', label: 'Мероприятия', icon: Calendar, visible: true },
      { id: 'orders', label: 'Заказы', icon: Receipt, visible: org.data.role !== 'STAFF' },
      {
        id: 'statistics',
        label: 'Статистика',
        icon: BarChart3,
        visible: org.data.role !== 'STAFF',
      },
      {
        id: 'analytics',
        label: 'Аналитика продукта',
        icon: Activity,
        visible: org.data.role !== 'STAFF',
      },
      { id: 'team', label: 'Команда', icon: Users, visible: org.data.role === 'OWNER' },
    ];
  const visibleItems = navItems.filter((item) => item.visible);
  const effectiveTab: StudioTab = visibleItems.some((item) => item.id === tab) ? tab : 'events';

  return (
    <section className="panel organization-panel">
      <div className="section-heading organization-heading">
        <div className="organization-title-group">
          <h2>{org.data.name}</h2>
          <Badge>{roles[org.data.role]}</Badge>
        </div>
        {org.data.role === 'OWNER' && (
          <Button
            variant="secondary"
            onClick={() => {
              form.reset({ name: org.data.name });
              rename.reset();
              setEditing(true);
            }}
          >
            <Pencil size={14} strokeWidth={2} aria-hidden="true" />
            Переименовать
          </Button>
        )}
      </div>
      <div className="organization-layout">
        <nav className="section-tabs" aria-label="Разделы организации">
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const active = effectiveTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className="studio-tab"
                aria-pressed={active}
                onClick={() => setTab(item.id)}
              >
                {active && (
                  <motion.span
                    layoutId={`studio-tab-pill-${id}`}
                    className="studio-tab-pill"
                    transition={reduced ? { duration: 0 } : SPRING_TACTILE}
                    aria-hidden="true"
                  />
                )}
                <span className="studio-tab-content">
                  <Icon size={16} strokeWidth={1.9} aria-hidden="true" />
                  {item.label}
                </span>
              </button>
            );
          })}
        </nav>
        <div className="organization-content">
          <AnimatePresence mode="wait">
            <motion.div
              key={effectiveTab}
              initial={reduced ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
              transition={reduced ? { duration: 0 } : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            >
              <Suspense fallback={<Loading />}>
                {effectiveTab === 'analytics' && org.data.role !== 'STAFF' ? (
                  <ProductAnalytics key={id} id={id} />
                ) : effectiveTab === 'orders' && org.data.role !== 'STAFF' ? (
                  <OrderRefunds key={id} id={id} />
                ) : effectiveTab === 'statistics' && org.data.role !== 'STAFF' ? (
                  <SalesStatistics key={id} id={id} />
                ) : effectiveTab === 'team' && org.data.role === 'OWNER' ? (
                  <Team id={id} />
                ) : (
                  <Events id={id} role={org.data.role} />
                )}
              </Suspense>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
      <Dialog
        open={editing}
        onOpenChange={setEditing}
        title="Название организации"
        description="Новое название будет видно всем участникам."
      >
        <form onSubmit={form.handleSubmit((data) => rename.mutate(data))}>
          <Field
            label="Название"
            error={form.formState.errors.name?.message}
            {...form.register('name')}
          />
          <ErrorMessage error={rename.error} />
          <Button type="submit" disabled={rename.isPending}>
            Сохранить
          </Button>
        </form>
      </Dialog>
    </section>
  );
}
