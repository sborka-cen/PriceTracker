-- «Сборка Цен»: схема БД, черновик спринта 0.
-- Версия от 29.10.2026, PostgreSQL 16+. Выведена из docs/SCREENS.md (блоки данных S01–S15)
-- и docs/ARCHITECTURE.md (кэш поисков Авито, очистка, лимиты).
-- В спринте 1 этот файл становится первой миграцией (Alembic). Комментарий «S04» = какой экран это показывает.
--
-- Разделение (ARCHITECTURE.md, принцип 3):
--   общее   — каталог, магазины, цены, поиски и объявления Авито, агрегаты; одна запись на всех;
--   личное  — всё с user_id, удаляется вместе с пользователем (ON DELETE CASCADE);
--   служебное — пакеты sync, очередь заданий, настройки.
-- Лимиты «5 поисков на слот, 30 на пользователя, 1000 объявлений за sync» проверяет API, значения в setting.

BEGIN;

-- ============================================================
-- Перечисления
-- ============================================================

CREATE TYPE slot_kind AS ENUM (
  'cpu', 'gpu', 'motherboard', 'ram', 'storage', 'psu', 'case', 'cooler'
);                                    -- 8 слотов S04
CREATE TYPE price_source AS ENUM ('new', 'used', 'auto');           -- источник цены слота S04
CREATE TYPE listing_status AS ENUM ('active', 'stale', 'removed');  -- stale = давно не видели
CREATE TYPE listing_condition AS ENUM ('new', 'used', 'unknown');   -- эвристика по тексту, можно поправить
CREATE TYPE correction_kind AS ENUM ('is_shop', 'is_private', 'other_model', 'removed', 'still_selling'); -- S15, S13б
CREATE TYPE sync_stop_reason AS ENUM ('pages_limit', 'all_tracked_found', 'no_more_pages', 'captcha', 'user_stopped');
CREATE TYPE sync_kind AS ENUM ('refresh', 'paste', 'import');      -- S13 / «Вставить из скрипта» S12 / S11
CREATE TYPE notification_kind AS ENUM (
  'build_cheaper',       -- сборка подешевела
  'target_reached',      -- деталь дошла до цели
  'below_median',        -- объявление ниже медианы
  'incompatible_swap',   -- замена несовместима
  'search_stale'         -- поиск давно не обновлялся
);                                    -- S09
CREATE TYPE rule_scope AS ENUM ('default', 'build', 'model', 'listing');
CREATE TYPE job_status AS ENUM ('queued', 'running', 'done', 'failed');

-- ============================================================
-- Общее: справочники и каталог
-- ============================================================

CREATE TABLE city (
  id          smallserial PRIMARY KEY,
  code        text NOT NULL UNIQUE,              -- как в пути Авито: 'moskva'
  name        text NOT NULL,
  is_enabled  boolean NOT NULL DEFAULT false     -- в MVP включена только Москва
);

CREATE TABLE model (                             -- S05, S06
  id          bigserial PRIMARY KEY,
  slot        slot_kind NOT NULL,
  brand       text NOT NULL,                     -- 'AMD', 'Palit'
  name        text NOT NULL,                     -- 'Ryzen 7 7800X3D'
  norm_name   text NOT NULL,                     -- нормализованное имя для сопоставления (libs/catalog)
  aliases     text[] NOT NULL DEFAULT '{}',      -- варианты написания в объявлениях Авито
  specs       jsonb NOT NULL DEFAULT '{}',       -- характеристики для S06 и libs/compat:
                                                 -- socket, memory_type, form_factor, tdp_w, length_mm, psu_w…
  key_specs   text,                              -- короткая строка для списка S05: 'AM5 · 8 ядер · 120 Вт'
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (slot, norm_name)
);
CREATE INDEX model_slot_idx  ON model (slot);
CREATE INDEX model_specs_idx ON model USING gin (specs);  -- фильтры S05: сокет, тип памяти, форм-фактор

-- ============================================================
-- Общее: магазины (новое)
-- ============================================================

CREATE TABLE shop (
  id          smallserial PRIMARY KEY,
  code        text NOT NULL UNIQUE,              -- 'regard', 'compday'
  name        text NOT NULL,
  base_url    text NOT NULL,
  is_enabled  boolean NOT NULL DEFAULT true
);

CREATE TABLE shop_offer (                        -- S06: цены новых по магазинам
  id               bigserial PRIMARY KEY,
  shop_id          smallint NOT NULL REFERENCES shop(id),
  model_id         bigint NOT NULL REFERENCES model(id) ON DELETE CASCADE,
  external_id      text,                         -- id товара в магазине ('500482')
  url              text NOT NULL,
  price            integer,                      -- ₽, последняя известная; NULL = не удалось получить
  in_stock         boolean,
  checked_at       timestamptz,                  -- когда последний раз опросили («когда обновлено»)
  changed_at       timestamptz,                  -- когда цена или наличие последний раз менялись
  fail_count       smallint NOT NULL DEFAULT 0,  -- подряд неудачных опросов (метрика «успешных обновлений»)
  UNIQUE (shop_id, model_id)
);
CREATE INDEX shop_offer_model_idx ON shop_offer (model_id);
CREATE INDEX shop_offer_due_idx   ON shop_offer (checked_at);  -- планировщик: кого опросить

CREATE TABLE shop_price_history (                -- S06/S08 график; пишется только при изменении
  offer_id     bigint NOT NULL REFERENCES shop_offer(id) ON DELETE CASCADE,
  observed_at  timestamptz NOT NULL DEFAULT now(),
  price        integer,
  in_stock     boolean,
  PRIMARY KEY (offer_id, observed_at)
);

-- ============================================================
-- Общее: Авито (б/у). Сервер к Авито не ходит, данные приносит userscript.
-- ============================================================

CREATE TABLE avito_search (                      -- общий кэш поисков S12, S13
  id               bigserial PRIMARY KEY,
  norm_url         text NOT NULL UNIQUE,         -- служебные параметры убраны, фильтры отсортированы
  city_id          smallint REFERENCES city(id), -- из пути ссылки; NULL = /all/ (S12 предупреждает)
  query            text,                         -- q= для подписи по умолчанию
  last_synced_at   timestamptz,                  -- «обновлено 2 ч назад»; свежий = моложе setting.search_fresh_hours
  last_synced_by   bigint,                       -- app_user.id; без FK, пользователь может быть удалён
  pages_synced     smallint,                     -- «сколько страниц пройдено»
  stopped_because  sync_stop_reason,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE listing (                           -- объявление, общее для всех; S06, S12б, S15
  id               bigserial PRIMARY KEY,
  avito_id         bigint NOT NULL UNIQUE,
  url              text NOT NULL,                -- без ?context=…
  city_id          smallint REFERENCES city(id), -- NULL = город не указан, в медиану не берём
  model_id         bigint REFERENCES model(id) ON DELETE SET NULL,  -- NULL = «не распознано»
  title            text NOT NULL,
  snippet          text,                         -- кусок описания (вид «список»)
  place            text,
  condition        listing_condition NOT NULL DEFAULT 'unknown',
  seller_name      text,
  seller_rating    numeric(2,1),
  seller_reviews   integer,
  seller_brand_url text,                         -- avito.ru/brands/<id> = витрина магазина
  is_shop          boolean,                      -- эвристика «точка или частник», NULL = не знаем
  badges           text[] NOT NULL DEFAULT '{}', -- 'Продвинуто', 'Авито Гарантия', 'Под заказ'…
  reserved         boolean NOT NULL DEFAULT false, -- «Забронировано»: в медиану не берём
  price            integer NOT NULL,             -- последняя цена, ₽
  status           listing_status NOT NULL DEFAULT 'active',
  first_seen_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX listing_model_city_idx ON listing (model_id, city_id) WHERE status = 'active';  -- медиана
CREATE INDEX listing_last_seen_idx  ON listing (last_seen_at);                              -- очистка

CREATE TABLE listing_observation (               -- S15 график цены объявления; только при изменении
  listing_id   bigint NOT NULL REFERENCES listing(id) ON DELETE CASCADE,
  observed_at  timestamptz NOT NULL DEFAULT now(),
  price        integer NOT NULL,
  reserved     boolean NOT NULL DEFAULT false,
  search_id    bigint REFERENCES avito_search(id) ON DELETE SET NULL,
  user_id      bigint,                           -- кто принёс; без FK, для лимитов и разбора жалоб
  PRIMARY KEY (listing_id, observed_at)
);

CREATE TABLE listing_in_search (                 -- S15 «в каких поисках найдено», S13б «не найдено в первых N»
  search_id     bigint NOT NULL REFERENCES avito_search(id) ON DELETE CASCADE,
  listing_id    bigint NOT NULL REFERENCES listing(id) ON DELETE CASCADE,
  last_page     smallint,
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (search_id, listing_id)
);
CREATE INDEX listing_in_search_listing_idx ON listing_in_search (listing_id);

CREATE TABLE listing_correction (                -- S15 поправки, общие для всех
  id          bigserial PRIMARY KEY,
  listing_id  bigint NOT NULL REFERENCES listing(id) ON DELETE CASCADE,
  user_id     bigint NOT NULL,                   -- без FK: поправка остаётся после удаления автора
  kind        correction_kind NOT NULL,
  model_id    bigint REFERENCES model(id) ON DELETE SET NULL,  -- для 'other_model'
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (listing_id, user_id, kind)             -- один голос пользователя за вид поправки
);

CREATE TABLE model_price_daily (                 -- агрегат по дням для графиков S06, S08; не чистится
  model_id      bigint NOT NULL REFERENCES model(id) ON DELETE CASCADE,
  city_id       smallint NOT NULL REFERENCES city(id),
  day           date NOT NULL,
  new_min       integer,                         -- мин. цена нового среди магазинов
  used_median   integer,                         -- медиана б/у по частникам, без забронированных
  used_min      integer,
  used_max      integer,
  used_count    integer NOT NULL DEFAULT 0,      -- «по 23 объявлениям»
  PRIMARY KEY (model_id, city_id, day)
);

-- ============================================================
-- Личное: пользователь, сессии, Telegram
-- ============================================================

CREATE TABLE app_user (                          -- S01, S02, S10
  id                     bigserial PRIMARY KEY,
  email                  text,
  password_hash          text,                   -- argon2; у гостя нет учётных данных
  city_id                smallint NOT NULL REFERENCES city(id),   -- MVP: Москва
  tg_chat_id             bigint UNIQUE,
  tg_username            text,
  tg_linked_at           timestamptz,
  avito_pages_per_search smallint NOT NULL DEFAULT 3 CHECK (avito_pages_per_search BETWEEN 1 AND 10),
  quiet_from             time,                   -- тихие часы, NULL = выключены
  quiet_to               time,
  userscript_version     text,                   -- последняя версия, которую видел сервер
  userscript_seen_at     timestamptz,
  terms_accepted_at      timestamptz,            -- согласие при регистрации S02
  CONSTRAINT account_credentials CHECK (num_nonnulls(email,password_hash,terms_accepted_at) IN (0,3)),
  created_at             timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX app_user_email_idx ON app_user (lower(email));

CREATE TABLE user_session (                      -- httpOnly-cookie 'session'
  token_hash  bytea PRIMARY KEY,                 -- sha256 от токена; сам токен только в cookie
  user_id     bigint NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL
);
CREATE INDEX user_session_user_idx ON user_session (user_id);

CREATE TABLE telegram_link_code (                -- S10 «Привязать Telegram», бот: /start <code>
  code        text PRIMARY KEY,
  user_id     bigint NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL
);

-- ============================================================
-- Личное: сборки
-- ============================================================

CREATE TABLE build (                             -- S03, S04, S14
  id          bigserial PRIMARY KEY,
  user_id     bigint NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  name        text NOT NULL,
  note        text,                              -- для сборщика: клиент
  budget      integer,                           -- ₽
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX build_user_idx ON build (user_id);

CREATE TABLE build_slot (                        -- S04; строка есть у всех 8 слотов, model_id NULL = пусто
  build_id  bigint NOT NULL REFERENCES build(id) ON DELETE CASCADE,
  slot      slot_kind NOT NULL,
  model_id  bigint REFERENCES model(id) ON DELETE SET NULL,
  source    price_source NOT NULL DEFAULT 'auto',
  PRIMARY KEY (build_id, slot)                   -- одна модель на слот (один накопитель) ❔
);
CREATE INDEX build_slot_model_idx ON build_slot (model_id);  -- движок уведомлений: «сборки с этой моделью»

CREATE TABLE build_slot_search (                 -- S12: сохранённые поиски слота (до 5 на слот, 30 на пользователя)
  id          bigserial PRIMARY KEY,
  build_id    bigint NOT NULL,
  slot        slot_kind NOT NULL,
  search_id   bigint NOT NULL REFERENCES avito_search(id),
  label       text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (build_id, slot) REFERENCES build_slot(build_id, slot) ON DELETE CASCADE,
  UNIQUE (build_id, slot, search_id)
);
CREATE INDEX build_slot_search_search_idx ON build_slot_search (search_id);  -- очистка непривязанных поисков

CREATE TABLE tracked_listing (                   -- «Отслеживать» в S06, S12б, S13б, S15
  build_id    bigint NOT NULL,
  slot        slot_kind NOT NULL,
  listing_id  bigint NOT NULL REFERENCES listing(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (build_id, slot, listing_id),
  FOREIGN KEY (build_id, slot) REFERENCES build_slot(build_id, slot) ON DELETE CASCADE
);
CREATE INDEX tracked_listing_listing_idx ON tracked_listing (listing_id);

CREATE TABLE build_daily (                       -- S03 «за 7 дней», S08 график двух линий
  build_id    bigint NOT NULL REFERENCES build(id) ON DELETE CASCADE,
  day         date NOT NULL,
  total_new   integer,                           -- «всё новое»
  total_best  integer,                           -- «лучшее сочетание»
  confirmed_total_best integer,                  -- сумма по подтверждённым ценам для уведомлений
  PRIMARY KEY (build_id, day)
);

-- ============================================================
-- Личное: правила и уведомления
-- ============================================================

CREATE TABLE notification_rule (                 -- S10 правила по умолчанию, S06 «сообщить, когда дешевле X»
  id             bigserial PRIMARY KEY,
  user_id        bigint NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  scope          rule_scope NOT NULL,
  kind           notification_kind NOT NULL,
  build_id       bigint REFERENCES build(id) ON DELETE CASCADE,
  model_id       bigint REFERENCES model(id) ON DELETE CASCADE,
  listing_id     bigint REFERENCES listing(id) ON DELETE CASCADE,
  threshold_rub  integer,                        -- подешевело на N ₽
  threshold_pct  numeric(5,2),                   -- или на N %; для below_median: ниже медианы на N %
  target_price   integer,                        -- для target_reached
  to_telegram    boolean NOT NULL DEFAULT true,
  is_enabled     boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (scope = 'default' AND build_id IS NULL AND model_id IS NULL AND listing_id IS NULL) OR
    (scope = 'build'   AND build_id IS NOT NULL) OR
    (scope = 'model'   AND model_id IS NOT NULL) OR
    (scope = 'listing' AND listing_id IS NOT NULL)
  )
);
CREATE INDEX notification_rule_user_idx  ON notification_rule (user_id);
CREATE INDEX notification_rule_model_idx ON notification_rule (model_id) WHERE model_id IS NOT NULL;

CREATE TABLE notification (                      -- S09; старше setting.notification_keep_days удаляются
  id          bigserial PRIMARY KEY,
  user_id     bigint NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  kind        notification_kind NOT NULL,
  text        text NOT NULL,
  build_id    bigint REFERENCES build(id) ON DELETE SET NULL,
  model_id    bigint REFERENCES model(id) ON DELETE SET NULL,
  listing_id  bigint REFERENCES listing(id) ON DELETE SET NULL,
  search_id   bigint REFERENCES avito_search(id) ON DELETE SET NULL,
  payload     jsonb NOT NULL DEFAULT '{}',       -- было → стало и прочее для текста и ссылок
  created_at  timestamptz NOT NULL DEFAULT now(),
  read_at     timestamptz,
  tg_sent_at  timestamptz                        -- NULL + to_telegram = ещё отправить (с учётом тихих часов)
);
CREATE INDEX notification_user_idx   ON notification (user_id, created_at DESC);
CREATE INDEX notification_unread_idx ON notification (user_id) WHERE read_at IS NULL;  -- счётчик в меню

-- ============================================================
-- Служебное
-- ============================================================

CREATE TABLE sync_batch (                        -- каждый POST /api/listings/sync; лимит частоты и отчёт S13б
  id           bigserial PRIMARY KEY,
  user_id      bigint REFERENCES app_user(id) ON DELETE SET NULL,
  kind         sync_kind NOT NULL,
  received_at  timestamptz NOT NULL DEFAULT now(),
  script_version text,
  ads_received integer NOT NULL,
  ads_accepted integer NOT NULL,
  ads_rejected integer NOT NULL,                 -- нет id, URL не avito.ru, цена вне пределов
  build_id     bigint REFERENCES build(id) ON DELETE SET NULL,
  report       jsonb NOT NULL                    -- SyncReport из openapi.yaml, отдаётся повторно по id
);
CREATE INDEX sync_batch_user_idx ON sync_batch (user_id, received_at DESC);

CREATE TABLE job (                               -- очередь заданий worker (без Redis/Celery)
  id          bigserial PRIMARY KEY,
  kind        text NOT NULL,                     -- 'shop_poll', 'median_recalc', 'notify', 'cleanup'…
  payload     jsonb NOT NULL DEFAULT '{}',
  status      job_status NOT NULL DEFAULT 'queued',
  run_after   timestamptz NOT NULL DEFAULT now(),
  attempts    smallint NOT NULL DEFAULT 0,
  locked_at   timestamptz,
  last_error  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX job_queue_idx ON job (run_after) WHERE status = 'queued';  -- SELECT … FOR UPDATE SKIP LOCKED

CREATE TABLE setting (                           -- пороги, не в коде (ARCHITECTURE.md)
  key    text PRIMARY KEY,
  value  jsonb NOT NULL,
  note   text
);

-- ============================================================
-- Начальные данные
-- ============================================================

INSERT INTO city (code, name, is_enabled) VALUES ('moskva', 'Москва', true);

-- Решение 29.10: пять магазинов с самого начала, Авито шестой источник (userscript, не через shop).
-- Разведка 29.10: все пять отдают цены в HTML без JS (docs/recon/shops.md). Порядок = порядок парсеров.
INSERT INTO shop (code, name, base_url) VALUES
  ('regard',  'Регард',    'https://www.regard.ru'),     -- №1: __NEXT_DATA__
  ('compday', 'CompDay',   'https://www.compday.ru'),    -- №2: каталог, /search запрещён robots.txt
  ('kns',     'KNS',       'https://www.kns.ru'),        -- №3: /catalog/komplektuyuschie/…
  ('xcom',    'XCOM-shop', 'https://www.xcom-shop.ru'),  -- №4: /catalog/…, на странице SmartCaptcha
  ('nix',     'НИКС',      'https://www.nix.ru');        -- №5: /price/price_list.html?section=…, cp1251

INSERT INTO setting (key, value, note) VALUES
  ('search_fresh_hours',      '6',    'поиск моложе — не открываем на Авито, берём из базы'),
  ('median_window_days',      '14',   'объявления для медианы: подтверждены за N дней'),
  ('cleanup_days',            '21',   'непривязанные поиски и неотслеживаемые объявления старше — удалить'),
  ('notification_keep_days',  '90',   'уведомления старше — удалить'),
  ('searches_per_slot',       '5',    'лимит S12'),
  ('searches_per_user',       '30',   'лимит S12'),
  ('sync_max_ads',            '1000', 'объявлений в одном POST /listings/sync'),
  ('sync_per_minute',         '6',    'запросов sync в минуту на пользователя'),
  ('sync_price_min',          '100',  'цена объявления ниже — отбросить'),
  ('sync_price_max',          '1000000', 'цена объявления выше — отбросить'),
  ('shop_poll_hours',         '6',    'как часто опрашивать одну модель в магазине'),
  ('shop_request_pause_s',    '7',    'пауза между запросами к одному магазину');

COMMIT;
