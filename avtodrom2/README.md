# avtodrom

3D-автодром для Telegram Mini App.

## Запуск

Открывать через HTTP-сервер (Live Server), не через `file://`:

```text
avtodrom/index.html
```

## Сборка

```bash
cd avtodrom
node build-deploy.js
```

Результат — `avtodrom/deploy/`. Содержимое этой папки публикуется
в `/avtodrom/` на GitHub Pages и в Yandex Object Storage:

```text
https://yvayvapyvapyva.github.io/eia/avtodrom/
https://eia.website.yandexcloud.net/avtodrom/
```

## Проверка подписки

Настройки — в `config.js`:

```js
window.EIA_CONFIG = {
  apiBase: '',       // URL общего воркера
  project: 'avtodrom',
  gate: false,       // true — проверять подписку до загрузки модели
  subscribeUrl: '',
};
```

Пока `apiBase` пустой или `gate: false`, приложение работает как раньше,
а отчёты идут на старый report_proxy.

После деплоя `../worker/`:

1. получить URL воркера (`https://eia-api.<account>.workers.dev`);
2. указать его в `apiBase`;
3. поставить `gate: true`;
4. при необходимости указать `subscribeUrl`;
5. пересобрать `deploy`.

Гейт вызывает `POST /v1/avtodrom/launch` до `startModelLoad()`, поэтому
без подписки 26 МБ модели не скачиваются.
