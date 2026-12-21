# eia

Монорепозиторий Mini Apps для одного Telegram-бота и одного канала.

## Проекты

| Папка | Что это |
|---|---|
| `avtodrom/` | 3D-автодром: площадка, машина, реплеи, упражнения |
| `scep/` | «Сцепление — 3D модель»: тренажёр сцепления и КПП |
| `pad/` | PAD: разбор дорожных ситуаций, сцены и просмотрщик |
| `ekzlist/` | Отправка ошибок ПДД с геометкой в Telegram |
| `worker/` | Общий Cloudflare Worker: отчёты о запуске и проверка подписки на канал |

## avtodrom

Исходники и сборка:

```bash
cd avtodrom
node build-deploy.js
```

Результат сборки — `avtodrom/deploy/`. Именно содержимое этой папки
публикуется в папку `/avtodrom/`:

```text
https://yvayvapyvapyva.github.io/eia/avtodrom/
https://eia.website.yandexcloud.net/avtodrom/
```

После смены пути обновите URL Mini App в BotFather.

Локальный запуск: открыть `avtodrom/index.html` через HTTP-сервер
(например, Live Server), не через `file://`.

## scep

Сборка:

```bash
cd scep
node build.mjs
```

Результат — `scep/build/index.html` и `scep/build/version.txt`. Сборка
публикуется в папку `/scep/`; `_headers` нужен только для Netlify-подобного
хостинга. Приложение использует общий воркер с проектом `scep` и не создаёт
3D-сцену, пока подписка не подтверждена.

## pad

Сборка:

```bash
node pad/build-minified.js
```

Результат — `pad/deploy-2files/` (`pad.html`, `viewer.html`, `pic/`, `znaki/`).
PAD-редактор работает без блокировки, viewer использует проверку подписки;
оба отправляют отчёты через общий воркер (проект `pad`).

Хостинг — GitHub Pages и зеркало в Yandex Object Storage:

```text
https://yvayvapyvapyva.github.io/eia/pad/
https://yvayvapyvapyva.github.io/eia/pad/viewer.html

https://eia.website.yandexcloud.net/pad/
https://eia.website.yandexcloud.net/pad/viewer.html
```

## ekzlist

Статическая страница в `ekzlist/`: задания и ошибки экзаменационного листа
ГИБДД, разовая отправка текущей геопозиции в канал/чат Telegram через
`sendLocation` без базы данных и сервера. Токен бота, канал и набор
отображаемых пунктов задаются в настройках страницы и хранятся в `localStorage`
браузера.

```text
https://yvayvapyvapyva.github.io/eia/ekzlist/
```

## GitHub Pages

Сборка публикуется workflow `.github/workflows/pages.yml`: он собирает
сайт из `avtodrom/deploy` (`/avtodrom/`), `scep/build` (`/scep/`),
`pad/deploy-2files` (`/pad/`) и `ekzlist/` (`/ekzlist/`). Корневого `index.html` нет, поэтому `/eia/`
отдаёт 404.

Что сделать один раз в GitHub:

1. Settings → Pages → Source: **GitHub Actions**.
2. Запушить сборку в `main` (или запустить workflow вручную).

URL проектов:

```text
https://yvayvapyvapyva.github.io/eia/avtodrom/        — avtodrom
https://yvayvapyvapyva.github.io/eia/scep/            — scep
https://yvayvapyvapyva.github.io/eia/pad/             — PAD
https://yvayvapyvapyva.github.io/eia/pad/viewer.html  — viewer
```

Все пути внутри `deploy` относительные (`vendor/...`, `auto/...`, `video/...`),
поэтому сборка работает из любой подпапки. Главное — сохранять структуру
папки `deploy` и открывать приложение по URL с завершающим `/`.

## Yandex Object Storage

Зеркало публикуется в бакет `eia` с той же структурой папок:

```bash
yc storage s3 cp --recursive avtodrom/deploy/   s3://eia/avtodrom/
yc storage s3 cp --recursive scep/build/        s3://eia/scep/
```

Для PAD не заливайте весь `pad/deploy-2files/` каждый раз: в нём 452 файла,
из которых при обычном обновлении меняются только `index.html`, `pad.html`,
`viewer.html` и `version.txt`. Используйте скрипт, который делает 4 PUT вместо
452:

```bash
pad/deploy-static.sh                 # только 4 корневых файла
pad/deploy-static.sh --with-assets   # плюс pic/ и znaki/, если они менялись
```

URL проектов:

```text
https://eia.website.yandexcloud.net/avtodrom/        — avtodrom
https://eia.website.yandexcloud.net/scep/            — scep
https://eia.website.yandexcloud.net/pad/             — PAD
https://eia.website.yandexcloud.net/pad/viewer.html  — viewer
```

Корень бакета намеренно без `index.html` и отдаёт 404.

## Worker

Инструкция по настройке и деплою: [`worker/README.md`](worker/README.md).
