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

- Бот, к которому привязан Mini App, должен подписывать `initData`.
  Его токен — `WEBAPP_BOT_TOKEN_<PROJECT>`.
- Бот-администратор канала нужен для `getChatMember`.
  Его токен — `CHANNEL_BOT_TOKEN`.
- Бот для отчётов — `REPORT_BOT_TOKEN` (может совпадать с предыдущими).

Если все проекты используют одного бота, достаточно общих
`WEBAPP_BOT_TOKEN`, `CHANNEL_BOT_TOKEN`, `REPORT_BOT_TOKEN`.
Для отдельных ботов используйте суффикс проекта, например:

```text
WEBAPP_BOT_TOKEN_AVTODROM
REPORT_BOT_TOKEN_AVTODROM
REPORT_CHAT_ID_AVTODROM
```

### 2. Канал

В `wrangler.toml`:

```toml
CHANNEL_ID = "@your_channel"          # или -100...
SUBSCRIBE_URL = "https://t.me/your_channel"
```

Бот-администратор должен быть добавлен в канал администратором.

### 3. Секреты

```bash
cd worker

wrangler secret put WEBAPP_BOT_TOKEN_AVTODROM
wrangler secret put CHANNEL_BOT_TOKEN
wrangler secret put REPORT_BOT_TOKEN

# Куда присылать отчёты avtodrom
wrangler secret put REPORT_CHAT_ID_AVTODROM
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

Успешная проверка кэшируется на 5 минут, отказ — на 30 секунд.

## CORS

`ALLOWED_ORIGINS` — список доменов через запятую. Для отдельного проекта
можно задать `ALLOWED_ORIGINS_<PROJECT>`.

В продакшене лучше не оставлять `*`, а перечислить домены, с которых
открываются Mini Apps. Для Yandex Object Storage это будет домен сайта
бакета (например, `https://<bucket>.website.yandexcloud.net`) или ваш
собственный домен.
