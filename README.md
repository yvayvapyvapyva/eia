# eia

Монорепозиторий Mini Apps для одного Telegram-бота и одного канала.

## Проекты

| Папка | Что это |
|---|---|
| `avtodrom/` | 3D-автодром: площадка, машина, реплеи, упражнения |
| `scep/` | «Сцепление — 3D модель»: тренажёр сцепления и КПП |
| `pad/` | PAD: разбор дорожных ситуаций, сцены и просмотрщик |
| `worker/` | Общий Cloudflare Worker: отчёты о запуске и проверка подписки на канал |

## avtodrom

Исходники и сборка:

```bash
cd avtodrom
node build-deploy.js
```

Результат сборки — `avtodrom/deploy/`. Именно содержимое этой папки
загружается в Yandex Object Storage:

- если бакет на один проект — можно в корень бакета;
- если проектов несколько — в префикс `avtodrom/` (тогда URL приложения
  станет `https://<bucket>/avtodrom/`).

После смены пути обновите URL Mini App в BotFather.

Локальный запуск: открыть `avtodrom/index.html` через HTTP-сервер
(например, Live Server), не через `file://`.

## scep

Сборка:

```bash
cd scep
node build.mjs
```

Результат — `scep/build/index.html` и `scep/build/version.txt`. На хостинг
нужно заливать оба файла плюс корневой `scep/_headers`. Сборка использует
общий воркер с проектом `scep`; приложение не создаёт 3D-сцену, пока
подписка не подтверждена.

## pad

Сборка:

```bash
node pad/build-minified.js
```

Результат — `pad/deploy-2files/` (`pad.html`, `viewer.html`, `pic/`, `znaki/`).
PAD-редактор работает без блокировки, viewer использует проверку подписки;
оба отправляют отчёты через общий воркер (проект `pad`).

Основной хостинг — GitHub Pages:

```text
https://yvayvapyvapyva.github.io/eia/pad/
https://yvayvapyvapyva.github.io/eia/pad/viewer.html
```

## GitHub Pages

Сборка публикуется workflow `.github/workflows/pages.yml`: он собирает
сайт из `avtodrom/deploy` (корень), `scep/build` (`/scep/`) и
`pad/deploy-2files` (`/pad/`).

Что сделать один раз в GitHub:

1. Settings → Pages → Source: **GitHub Actions**.
2. Запушить сборку в `main` (или запустить workflow вручную).

URL проектов:

```text
https://<user>.github.io/eia/            — avtodrom
https://<user>.github.io/eia/scep/       — scep
https://<user>.github.io/eia/pad/        — PAD
https://<user>.github.io/eia/pad/viewer.html — viewer
```

Все пути внутри `deploy` относительные (`vendor/...`, `auto/...`, `video/...`),
поэтому та же сборка работает и из корня домена, и из подпапки, и из
Yandex Object Storage. Главное — сохранять структуру папки `deploy`
и открывать приложение по URL с завершающим `/` (GitHub Pages это делает
автоматически).

## Worker

Инструкция по настройке и деплою: [`worker/README.md`](worker/README.md).
