#!/usr/bin/env python3
"""Локальный сервер просмотрщика знаков Автозавода с сохранением статусов.

Запуск из этой папки или из корня репозитория:
    python3 avtozavod-signs/serve.py
    python3 serve.py

Открыть: http://localhost:8000/
"""
from __future__ import annotations

import json
import os
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SIGNS_FILE = ROOT / "signs.json"
MAX_BODY = 10 * 1024 * 1024


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        kwargs["directory"] = str(ROOT)
        super().__init__(*args, **kwargs)

    def send_json(self, payload, status=200):
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path.split("?", 1)[0] == "/api/ping":
            self.send_json({"ok": True, "editable": True})
            return
        super().do_GET()

    def do_POST(self):
        if self.path.split("?", 1)[0] != "/api/signs":
            self.send_json({"ok": False, "error": "Not found"}, 404)
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
            if length <= 0 or length > MAX_BODY:
                raise ValueError("Некорректный размер данных")
            raw = self.rfile.read(length)
            data = json.loads(raw.decode("utf-8"))
            if not isinstance(data, dict) or not isinstance(data.get("signs"), list):
                raise ValueError("Ожидается объект с массивом signs")
            if data.get("schema") != "avtozavod-signs/1":
                raise ValueError("Неизвестная схема signs.json")
            for sign in data["signs"]:
                if not isinstance(sign, dict) or not sign.get("id") or not sign.get("code"):
                    raise ValueError("Некорректная запись знака")
                if sign.get("status") not in ("needs-check", "checked"):
                    raise ValueError("Некорректный статус знака")
            tmp = SIGNS_FILE.with_suffix(".json.tmp")
            tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            os.replace(tmp, SIGNS_FILE)
            self.send_json({"ok": True, "saved": True, "count": len(data["signs"])})
        except Exception as exc:
            self.send_json({"ok": False, "error": str(exc)}, 400)

    def log_message(self, fmt, *args):
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))


def main():
    port = 8000
    if len(sys.argv) > 1:
        try:
            port = int(sys.argv[1])
        except ValueError:
            print("Порт должен быть числом")
            return 1
    server = None
    for attempt in range(10):
        try:
            server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
            break
        except OSError:
            port += 1
    if server is None:
        print("Не удалось подобрать свободный порт (8000–8009)")
        return 1
    print(f"Просмотрщик: http://localhost:{port}/")
    print(f"Файл данных: {SIGNS_FILE}")
    print("Остановка: Ctrl+C")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nОстановлено")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
