<div align="center">

# EventFlow

**Платформа продажи билетов, интерактивного выбора мест, онлайн/офлайн-допуска и аналитики мероприятий**

[![CI](https://github.com/galtsevEgor/EventFlow/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/galtsevEgor/EventFlow/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-194C3F?style=flat-square)](LICENSE)
![Next.js 16](https://img.shields.io/badge/Next.js-16-181715?style=flat-square&logo=nextdotjs&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-181715?style=flat-square&logo=react&logoColor=61DAFB)
![NestJS](https://img.shields.io/badge/NestJS-TypeScript-181715?style=flat-square&logo=nestjs&logoColor=E0234E)
![PixiJS v8](https://img.shields.io/badge/PixiJS-v8%20WebGL-c94d2f?style=flat-square)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Prisma-181715?style=flat-square&logo=postgresql&logoColor=4169E1)
![OpenSearch](https://img.shields.io/badge/OpenSearch-3.9-181715?style=flat-square&logo=opensearch&logoColor=005EB8)
![ClickHouse](https://img.shields.io/badge/ClickHouse-Analytics-181715?style=flat-square&logo=clickhouse&logoColor=FFCC01)
![Temporal](https://img.shields.io/badge/Temporal-Waitlist-181715?style=flat-square&logo=temporal&logoColor=white)

</div>

<p align="center">
  <img src=".github/assets/storefront-home.png" alt="Главная витрина EventFlow с 3D-каруселью афиш и поиском" width="100%" />
</p>

---

## What to verify

EventFlow is a portfolio ticketing system. The [standalone demo](#быстрый-запуск) illustrates the buyer journey. The database and integration tests exercise the failure cases.

| Scenario | Expected behavior | Test |
| --- | --- | --- |
| 100 buyers compete for the last seat across two service instances | One reservation wins | [Booking concurrency](tests/booking/concurrency.integration.mjs) |
| Two operators scan one ticket or the first response gets lost | One admission, same result on replay | [Online admission](tests/tickets/check-in.integration.mjs) |
| A scanner reconnects with stale or future-dated operations | Reject scans outside the permitted clock window and leave the ticket unused | [Offline synchronization](tests/tickets/offline.integration.mjs) |

## Обзор

**EventFlow** — полнофункциональная event-платформа в монорепозитории (`pnpm` + `Turborepo`), спроектированная вокруг строгой доменной изоляции сервисов, предсказуемых транзакций бронирования и тактильного интерфейса в стиле *Soft Modern Editorial*.

Платформа объединяет три клиентских контура (витрину покупателя на Next.js, студию организатора и консоль оператора/офлайн-гейт на React/Vite), API-шлюз BFF на NestJS и 8 доменных микросервисов с разделёнными базами данных, event-driven синхронизацией через RabbitMQ outbox/inbox и встроенным автономным демо-режимом.

---

## Галерея интерфейса

<table>
  <tr>
    <td width="65%" valign="top">
      <a href=".github/assets/event-seatmap.png">
        <img src=".github/assets/event-seatmap.png" alt="Интерактивная WebGL-схема зала на PixiJS v8 с выбором мест и билетной квитанцией" width="100%" />
      </a>
      <p align="center"><sub><b>Интерактивная WebGL-схема зала (PixiJS v8)</b> — зум, панорамирование, доступный дубль списком и мгновенный расчёт брони.</sub></p>
    </td>
    <td width="35%" valign="top">
      <a href=".github/assets/mobile-storefront.png">
        <img src=".github/assets/mobile-storefront.png" alt="Адаптивная мобильная версия витрины EventFlow на экране 390px" width="100%" />
      </a>
      <p align="center"><sub><b>Мобильная витрина (390 px)</b> — компактный хедер без наложений, 3D-стек афиш и плавающий док выбора мест.</sub></p>
    </td>
  </tr>
  <tr>
    <td colspan="2" valign="top">
      <a href=".github/assets/order-tickets.png">
        <img src=".github/assets/order-tickets.png" alt="Подтверждённый заказ и 3D QR-пропуск EventFlow Pass" width="100%" />
      </a>
      <p align="center"><sub><b>Электронные билеты и 3D QR-пропуск</b> — переворот карточки, резервный 32-символьный код допуска и таймер удержания.</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href=".github/assets/organizer-studio.png">
        <img src=".github/assets/organizer-studio.png" alt="Студия организатора EventFlow с организациями и черновиками" width="100%" />
      </a>
      <p align="center"><sub><b>Студия организатора</b> — управление организациями, публикация афиш, редактор зала и статистика.</sub></p>
    </td>
    <td width="50%" valign="top">
      <a href=".github/assets/operator-console.png">
        <img src=".github/assets/operator-console.png" alt="Консоль оператора инцидентов и метрики качества поиска" width="100%" />
      </a>
      <p align="center"><sub><b>Консоль оператора</b> — мониторинг сбоев платежей/приглашений/доставки и метрики качества поиска.</sub></p>
    </td>
  </tr>
</table>

---

## Ключевые возможности

### Покупатель (`apps/storefront`)
- **3D-карусель и афиша**: интерактивный Hero-слайдер с поддержкой клавиатуры, свайпов и `prefers-reduced-motion`, плавный нативный скролл.
- **Поиск и фильтрация**: полнотекстовый поиск OpenSearch с подсказками, опечаточным фоллбэком на SQL-каталог, фильтром по городам, датам и ценовому диапазону.
- **WebGL-схема зала (`@eventflow/seat-map`)**: отрисовка на PixiJS v8 с инкрементальным обновлением мест, плавной камерой, режимом списка для скринридеров и сохранением viewport.
- **Бронирование и оплата**: временный холд 1–6 мест на 10 минут, пошаговый чекаут, тестовый шлюз и интеграция Stripe с идемпотентным подтверждением и возвратами.
- **Электронные билеты**: карточки с 3D-переворотом на SVG/PNG QR-код, 32-символьным кодом ручной проверки и таймером заказа.
- **Лист ожидания и рекомендации**: автоматическая очередь FIFO по категориям на базе Temporal, избранное, персональная лента и карусель похожих событий.

### Организатор (`apps/organizer`)
- **Управление организацией и RBAC**: роли `Owner` / `Manager` / `Staff`, одноразовые приглашения по email, аудит действий.
- **Конструктор площадки и событий**: сетка мест до 1000 позиций с undo/redo, расписание с IANA-часовыми поясами и DST-подсказками, загрузка и очистка афиш в WebP.
- **Совместный редактор описаний**: одновременная работа нескольких сотрудников в реальном времени через Yjs + CodeMirror + WebSocket/Redis presence.
- **Аналитика и финансы**: статистика продаж, продуктовая воронка в ClickHouse (просмотр → выбор → бронь → оплата) и оформление возвратов.

### Оператор и Гейт (`/organizer/ops`, `/organizer/gate/`)
- **Консоль оператора**: единый разбор инцидентов по платежам, приглашениям и доставке билетов с изолированными источниками, трассировкой и контролируемым восстановлением.
- **Офлайн PWA-сканер входа**: подготовка криптографически подписанных Ed25519-снимков, дедупликация в IndexedDB (Dexie + AES-GCM), распознавание QR в Web Worker и гарантированная синхронизация при появлении сети.

---

## Архитектура

```mermaid
flowchart LR
  subgraph Clients["Клиенты"]
    SF["Storefront (Next.js 16)"]
    ORG["Organizer Studio & Ops (React/Vite)"]
    GATE["Gate PWA Scanner (Offline IndexedDB)"]
  end

  subgraph Edge["Шлюз и BFF"]
    GW["Gateway / Reverse Proxy"]
    BFF["BFF (NestJS: OIDC, CSRF, SSE, WS)"]
  end

  subgraph Services["Доменные сервисы"]
    CAT["catalog"]
    BKG["booking"]
    PAY["payments"]
    TKT["tickets"]
    SRC["search"]
    ANL["analytics"]
    WTL["waitlist"]
    REC["recommendations (FastAPI)"]
  end

  subgraph Infra["Хранилища и брокеры"]
    PG[("PostgreSQL (per service)")]
    RD[("Redis")]
    RMQ[("RabbitMQ Outbox/Inbox")]
    OS[("OpenSearch 3.9")]
    CH[("ClickHouse")]
    TMP[("Temporal")]
    KC["Keycloak OIDC"]
    S3[("S3 Media")]
  end

  SF --> GW
  ORG --> GW
  GATE --> GW
  GW --> BFF

  BFF --> CAT
  BFF --> BKG
  BFF --> PAY
  BFF --> TKT
  BFF --> SRC
  BFF --> ANL
  BFF --> WTL
  BFF --> REC
  BFF --> RD
  BFF --> KC

  CAT --> PG
  CAT --> S3
  BKG --> PG
  PAY --> PG
  TKT --> PG
  WTL --> TMP
  SRC --> OS
  ANL --> CH
  REC --> PG

  CAT -.-> RMQ
  BKG -.-> RMQ
  PAY -.-> RMQ
  TKT -.-> RMQ
  RMQ -.-> SRC
  RMQ -.-> ANL
  RMQ -.-> WTL
  RMQ -.-> REC
```

---

## Структура монорепозитория

| Директория | Назначение |
|---|---|
| `apps/storefront` | Публичная витрина на Next.js 16 + встроенный автономный демо-API (`/api/v1/[...path]`) |
| `apps/organizer` | SPA-студия организатора, консоль оператора (`/organizer/ops`) и офлайн PWA-гейт (`/organizer/gate/`) |
| `apps/bff` | Единый BFF-шлюз на NestJS: OIDC-авторизация, Redis-сессии, CSRF, rate-limit, SSE-обновления и Yjs WebSocket-хаб |
| `services/catalog` | Организации, RBAC, черновики, расписания, совместное редактирование описаний, медиаобложки, публичная проекция |
| `services/booking` | Авторитативный инвентарь мест, временные резервации, жизненный цикл заказа, подтверждения и возвраты |
| `services/payments` | Попытки оплаты (Stripe / тестовый провайдер), проверка webhook-подписей, рефанды и сверка |
| `services/tickets` | Выпуск билетов после подтверждения заказа, AES-GCM/SVG QR-удостоверения, онлайн/офлайн check-in и рассылка |
| `services/search` | Поисковая проекция OpenSearch, индексатор с lease-блокировками и автодополнение |
| `services/analytics` | Событийная аналитика ClickHouse + Postgres, воронка покупок и метрики качества поиска |
| `services/waitlist` | Workflow-очередь ожидания на Temporal с автоматическим резервированием освободившихся билетов |
| `services/recommendations` | Python/FastAPI + pgvector сервис похожих событий, интересов и персональной ленты |
| `packages/ui` | Общие UI-примитивы, дизайн-токены (`--ef-*`), доступные диалоги и 60 FPS motion-компоненты |
| `packages/seat-map` | Интерактивная схема зала на PixiJS v8 (WebGL + доступный fallback-список) |
| `packages/api-client` | Сгенерированный OpenAPI-клиент, типы и SSE-клиент обновлений |
| `packages/event-contracts` | Zod-схемы доменных событий, API-контрактов и строгие границы типов |
| `packages/collaboration` | Общие модули синхронизации Yjs-документов и присутствия |
| `packages/messaging` | Надёжный RabbitMQ outbox/inbox-транспорт с идемпотентностью |
| `packages/service-runtime` | Единый runtime-каркас NestJS-сервисов, health-пробы и метрики |
| `packages/telemetry` | OpenTelemetry-трассировка, логирование и Prometheus-инструментарий |
| `infra` | Docker Compose-окружение, конфигурации Postgres/Redis/RabbitMQ/Keycloak/OpenSearch/ClickHouse, Grafana-дашборды |

---

## Быстрый запуск

Требования: **Node.js `24.22.1`** (см. `.node-version`) и **pnpm `10.34.9`**.

### Вариант 1: Быстрый демо-режим без Docker и внешних БД

Поднимает полную витрину, карту зала, чекаут с QR-билетами, лист ожидания, студию организатора, консоль оператора и гейт на предзагруженных демо-данных в памяти/cookie:

```bash
pnpm install --frozen-lockfile
node scripts/build-demo.mjs
EVENTFLOW_DEMO_MODE=true SEARCH_ENABLED=true pnpm --filter @eventflow/storefront exec next dev --hostname 127.0.0.1 --port 18100
```

После запуска доступны маршруты:
- `http://127.0.0.1:18100/` — витрина и 3D-афиша
- `http://127.0.0.1:18100/events/33333333-3333-4333-8333-000000000001` — событие и WebGL-схема зала
- `http://127.0.0.1:18100/orders` — заказы и 3D QR-билеты
- `http://127.0.0.1:18100/organizer/` — студия организатора
- `http://127.0.0.1:18100/organizer/ops` — консоль оператора
- `http://127.0.0.1:18100/organizer/gate/` — офлайн PWA-сканер

### Вариант 2: Полный локальный стек с инфраструктурой (Docker Compose)

Поднимает все 8 сервисов, BFF, Gateway, PostgreSQL, Redis, RabbitMQ, Keycloak, S3, OpenSearch, ClickHouse, Temporal и стек наблюдаемости:

```bash
pnpm install --frozen-lockfile
pnpm env:init
pnpm infra:up
pnpm identity:seed
pnpm db:migrate
pnpm build
pnpm dev
```

---

## Проверки и качество кода

В полном стеке после миграций запустите `pnpm test:booking` для проверки конкуренции и `pnpm test:tickets` для онлайн- и офлайн-допуска. Тест с сотней запросов проверяет единственность брони. Его результат не измеряет пропускную способность сервиса.

Пулы PostgreSQL для Prisma явно задают UTC. Проверка допуска создаёт временную БД с часовым поясом `Europe/Chisinau` и проверяет часовой пояс сессии. При настройке подключения не переопределяйте `options` в URL базы.

```bash
# Политика репозитория, границы модулей, OpenAPI/JSON-схемы, Prettier, ESLint, TypeScript и unit-тесты
pnpm check

# Сборка всех приложений и пакетов + Storybook UI-библиотеки
pnpm build
pnpm storybook:build

# Поиск утечек секретов в истории и индексе (Gitleaks)
pnpm check:secrets

# Полный локальный CI-прогон (инфраструктура, миграции, интеграционные, нагрузочные и Playwright E2E)
pnpm ci:local
```
