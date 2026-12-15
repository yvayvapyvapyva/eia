#!/usr/bin/env bash
# Выборочная загрузка статики PAD в Yandex Object Storage (s3://eia/pad/).
#
# Обычный деплой обновляет только 4 корневых файла (4 PUT-запроса), а не
# весь бандл из 452 файлов. Картинки pic/ и znaki/ меняются редко и
# загружаются только с флагом --with-assets.
set -euo pipefail

cd "$(dirname "$0")/.."

SRC="pad/deploy-2files"
DST="s3://eia/pad"
WITH_ASSETS=0

for arg in "$@"; do
  case "$arg" in
    --with-assets) WITH_ASSETS=1 ;;
    *)
      echo "Неизвестный аргумент: $arg" >&2
      echo "Использование: $0 [--with-assets]" >&2
      exit 2
      ;;
  esac
done

for f in index.html pad.html viewer.html version.txt; do
  yc storage s3 cp "$SRC/$f" "$DST/$f" --only-show-errors
done

if [[ "$WITH_ASSETS" == "1" ]]; then
  yc storage s3 cp --recursive "$SRC/pic/" "$DST/pic/" --only-show-errors
  yc storage s3 cp --recursive "$SRC/znaki/" "$DST/znaki/" --only-show-errors
fi

echo "PAD static uploaded to $DST (assets: $([[ "$WITH_ASSETS" == "1" ]] && echo yes || echo no))"
