# TTS: озвучка команд и комментариев

Аудио хранится в Object Storage `eia-tts-navigator3`, манифест — `v1/manifest.json`.
Функция: `navigator3-tts-cache` / `d4e3p0v93d642gadfgoc`.
Ключ объекта — SHA-256 от `текст\0голос\0pitch\0volume`:

- команды: `ru-RU-DmitryNeural`, pitch `-10Hz`;
- комментарии: `ru-RU-SvetlanaNeural`, pitch `+0Hz`;
- volume `+30%`.

Клиент (`navigator3`) вычисляет URL сам,
поэтому ключ в манифесте должен совпадать с этим алгоритмом.

## Полная синхронизация

```bash
cd tts/navigator
python3 sync_all.py           # только отчёт
python3 sync_all.py --apply   # синтез недостающего, чистка манифеста и бакета
python3 sync_all.py --only-route-phrases --apply  # оставить только фразы из маршрутов
python3 sync_all.py --skip-fallbacks --apply      # без fallback Т<номер>, но со служебными фразами
```

`sync_all.py`:

1. читает все `cmd`/`comm` из маршрутов `navigator3` (YDB, таблица `roads`);
2. добавляет служебные фразы навигатора («Сильный удар», «Превышение скорости»,
   «Превышена максимальная скорость») и fallback `Т<номер>` для точек без
   `cmd`/`comm`;
3. синтезирует недостающие mp3 через TTS-функцию `navigator3-tts-cache`;
4. пересобирает `v1/manifest.json` ровно по нужным фразам (правит повреждённые
   записи, убирает лишние);
5. удаляет из бакета `eia-tts-navigator3` mp3, которых нет среди нужных фраз.

Перед изменениями сохраняет манифест и удаляемые файлы в
`/tmp/tts-sync-<дата>-<время>/`.

## Админка

`tts-admin.html` работает с новой функцией `navigator3-tts-cache` и бакетом
`eia-tts-navigator3`. Пароль задаётся переменной окружения `TTS_ADMIN_SECRET`
при деплое (`./deploy.sh`).
