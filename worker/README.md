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
  "meta": {
    "platform": "ios",
    "version": "8.0",
    "chatType": "private",
    "screen": "390x844",
    "language": "ru",
    "device": "iPhone (iOS 17.0)",
    "tz": "Europe/Moscow",
    "mode": "viewer",
    "lat": 56.3269,
    "lon": 43.9968,
    "accuracy": 15
  }
}
```

Ответ:

```json
{
  "allowed": true,
  "status": "member"
}
```

### Анонимный отчёт вьювера из браузера

Вне Telegram `initData` нет, поэтому для запуска вьювера в браузере
используется отдельный маршрут:

```text
POST /v1/pad/web-report
```

Тело:

```json
{
  "meta": {
    "screen": "1440x900",
    "language": "ru",
    "device": "Mac",
    "tz": "Europe/Moscow",
    "page": "/pad/viewer.html",
    "referrer": "https://t.me/..."
  }
}
```

Пользователь не проверяется, подписка не проверяется. Отчёт уходит
анонимно в тот же чат. Ответ:

```json
{ "ok": true }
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

Проверка `getChatMember` выполняется при каждом запуске. Кэша нет.
Текст отчёта собирается в воркере из проверенного `user` и `meta`;
клиентский текст отчёта больше не принимается.

## Как это работает

1. По `<project>` выбирается токен бота этого Mini App.
2. Проверяется подпись `initData` (HMAC-SHA256 с токеном бота).
3. `user.id` берётся только из проверенных данных.
4. Через бота-администратора канала вызывается `getChatMember`.
5. Отчёт отправляется в фоне через `ctx.waitUntil` и не влияет на доступ.

Пример отчёта:

```text
[avtodrom]
🚗 АВТОДРОМ: Иван, @ivan, ID 123 | Premium
доступ: подписан (member)
chat: private · 123 · ios · WebApp 8.0
d:390x844,ru,iPhone (iOS 17.0)
geo: RU · Москва · Europe/Moscow
2026-12-10 14:54:03 UTC
```

Если пользователь не подписан:

```text
доступ: не подписан (left)
```

Запуск вьювера PAD приходит с `project=pad` и `meta.mode=viewer`, но в отчёте
показывается отдельным приложением:

```text
[VIEWER]
👁 VIEWER: Иван, @ivan, ID 123 | Premium
gps: 56.32690, 43.99680 (±15 м)
scene: Автозавод (abc) · menu
доступ: подписан (member)
...
```

Строка `mode: viewer` для него не выводится — режим уже виден в заголовке.
Координаты принимаются только для `project=pad` и `mode=viewer`; редактор
и другие проекты их игнорируют. При запуске вьювера (без `sceneId`) воркер
дополнительно отправляет нативную геометку через `sendLocation` — отдельным
сообщением-ответом на отчёт. Если координат нет, отправляется только текст.

Запуск вьювера вне Telegram приходит анонимно:

```text
[VIEWER WEB]
👁 VIEWER (WEB): браузер, без Telegram
доступ: без проверки
d:1440x900,ru,Mac
geo: RU · Москва · Europe/Moscow
gps: 56.32690, 43.99680 (±15 м)
page: /pad/viewer.html
ref: https://t.me/...
...
```

Web-отчёт отправляется быстро, как только понятно, что `initData` пустой.
Если Telegram SDK не загрузился, используется отложенная отправка.
Если гео уже разрешено, добавляется `gps:` и нативная метка через
`sendLocation` — так же, как для запуска из Telegram.
Полноценная защита от спама для этого маршрута не включена.

Подписчиком считаются статусы `creator`, `administrator`, `member`,
а также `restricted` с `is_member: true`.

## Настройка

### 1. Боты

Есть два допустимых варианта.

**Один бот на всё:** владеет Mini App, он же администратор канала и
отправитель отчётов. Тогда задайте глобальные имена без суффикса проекта:

```text
WEBAPP_BOT_TOKEN
REPORT_CHAT_ID
```

Они используются всеми проектами (`avtodrom`, `scep`, …). Проектные
`WEBAPP_BOT_TOKEN_<PROJECT>` / `REPORT_CHAT_ID_<PROJECT>` при необходимости
перекрывают глобальные значения.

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

Текущая схема репозитория — один бот и один канал на все проекты:
`WEBAPP_BOT_TOKEN`, `REPORT_CHAT_ID`, `CHANNEL_ID`, `SUBSCRIBE_URL`.

### 2. Канал

В `wrangler.toml`:

```toml
CHANNEL_ID = "@your_channel"          # или -100...
SUBSCRIBE_URL = "https://t.me/your_channel"
```

Бот-администратор должен быть добавлен в канал администратором.

### 3. Секреты

Если один бот делает всё (текущая схема):

```bash
cd worker

wrangler secret put WEBAPP_BOT_TOKEN
wrangler secret put REPORT_CHAT_ID
```

Если Mini App и канал/отчёты — разные боты:

```bash
wrangler secret put WEBAPP_BOT_TOKEN
wrangler secret put CHANNEL_BOT_TOKEN
wrangler secret put REPORT_CHAT_ID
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

## CORS

`ALLOWED_ORIGINS` — список доменов через запятую. Для отдельного проекта
можно задать `ALLOWED_ORIGINS_<PROJECT>`.

В продакшене лучше не оставлять `*`, а перечислить домены, с которых
открываются Mini Apps. Для этого репозитория это GitHub Pages
(`https://yvayvapyvapyva.github.io`) и зеркало в Yandex Object Storage
(`https://eia.website.yandexcloud.net`).
