# eia-api

Общий Cloudflare Worker для Mini Apps: отчёт о запуске + проверка подписки
на канал. Один Worker обслуживает все проекты репозитория.

## API

```text
POST /v1/<project>/launch
```

Тело:

```json
{
  "initData": "query_id=...&user=...&auth_date=...&hash=...",
  "report": "🚗 АВТОДРОМ: ...",
  "force": false
}
```

Ответ:

```json
{
  "allowed": true,
  "status": "member"
}
```

Если доступа нет:

```json
{
  "allowed": false,
  "status": "left",
  "subscribeUrl": "https://t.me/..."
}
```

Если Telegram API недоступен:

```json
{
  "allowed": false,
  "status": "error",
  "error": "telegram_unavailable"
}
```

`force: true` обходит кэш подписки — используется кнопкой «Я подписался».

## Как это работает

1. По `<project>` выбирается токен бота этого Mini App.
2. Проверяется подпись `initData` (HMAC-SHA256 с токеном бота).
3. `user.id` берётся только из проверенных данных.
4. Через бота-администратора канала вызывается `getChatMember`.
5. Отчёт отправляется в фоне через `ctx.waitUntil` и не влияет на доступ.

Подписчиком считаются статусы `creator`, `administrator`, `member`,
а также `restricted` с `is_member: true`.

## Настройка

### 1. Боты

Есть два допустимых варианта.

**Один бот на всё:** владеет Mini App, он же администратор канала и
отправитель отчётов. Тогда нужен только один токен:

```text
WEBAPP_BOT_TOKEN_AVTODROM
REPORT_CHAT_ID_AVTODROM
```

`CHANNEL_BOT_TOKEN` и `REPORT_BOT_TOKEN` можно не задавать: воркер
использует токен WebApp-бота для `getChatMember` и `sendMessage`.

**Два бота:** Mini App привязан к одному боту, а канал и отчёты — к другому.
Тогда:

```text
WEBAPP_BOT_TOKEN_AVTODROM   # бот, который подписывает initData
CHANNEL_BOT_TOKEN           # бот-админ канала и отправитель отчётов
REPORT_CHAT_ID_AVTODROM
```

`REPORT_BOT_TOKEN` нужен только если отчёты должен слать отдельный третий бот.
Если его нет, используется `CHANNEL_BOT_TOKEN`.

Для одного общего бота на все проекты можно задать `WEBAPP_BOT_TOKEN`
без суффикса проекта.

### 2. Канал

В `wrangler.toml`:

```toml
CHANNEL_ID = "@your_channel"          # или -100...
SUBSCRIBE_URL = "https://t.me/your_channel"
```

Бот-администратор должен быть добавлен в канал администратором.

### 3. Секреты

Если один бот делает всё:

```bash
cd worker

wrangler secret put WEBAPP_BOT_TOKEN_AVTODROM
wrangler secret put REPORT_CHAT_ID_AVTODROM
```

Если Mini App и канал/отчёты — разные боты:

```bash
wrangler secret put WEBAPP_BOT_TOKEN_AVTODROM
wrangler secret put CHANNEL_BOT_TOKEN
wrangler secret put REPORT_CHAT_ID_AVTODROM
```

Можно залить всё сразу из `.dev.vars`:

```bash
wrangler secret bulk .dev.vars
```

Для локальной разработки скопируйте `.dev.vars.example` в `.dev.vars`.

### 4. Запуск и деплой

```bash
cd worker
wrangler dev          # локально
wrangler deploy       # в Cloudflare
```

После деплоя Wrangler покажет URL вида:

```text
https://eia-api.<account>.workers.dev
```

Этот URL нужно прописать в `avtodrom/config.js` как `apiBase` и включить
`gate: true`.

### 5. Проверка

```bash
curl -sS https://eia-api.<account>.workers.dev/health
```

Должно вернуться `{"ok":true}`.

Проверка доступа с реальным `initData` возможна только из Telegram.
Для отладки удобно открыть Mini App, нажать «Проверить» и смотреть
логи Worker:

```bash
wrangler tail
```

## Кэш подписки

Без KV используется кэш в памяти изолята. Для стабильного кэша между
изолятами создайте KV namespace и раскомментируйте блок в `wrangler.toml`:

```toml
[[kv_namespaces]]
binding = "ACCESS_CACHE"
id = "your_kv_id"
```

Успешная проверка кэшируется на 60 секунд, отказ — на 30 секунд.
Клиент дополнительно перепроверяет подписку при возврате в приложение
(с обходом кэша) и раз в минуту в фоне.

## CORS

`ALLOWED_ORIGINS` — список доменов через запятую. Для отдельного проекта
можно задать `ALLOWED_ORIGINS_<PROJECT>`.

В продакшене лучше не оставлять `*`, а перечислить домены, с которых
открываются Mini Apps. Для Yandex Object Storage это будет домен сайта
бакета (например, `https://<bucket>.website.yandexcloud.net`) или ваш
собственный домен.
