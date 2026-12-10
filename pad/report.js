// report.js — модуль отчётов о запуске мини-аппа.
//
// Вынесен из pad.html. Вся логика, связанная с отправкой отчёта боту,
// хранится здесь. Модуль самодостаточен и не зависит от DOM — работает,
// даже если подключён до готовности документа.
//
// Отчёт уходит на Cloudflare Worker (report_proxy), который пересылает
// его в Telegram Bot API со своей стороны — клиент не ходит в telegram.org.
// URL Worker'а задаётся в REPORT_URL. Параметр отключения: window.disableLaunchReport === true.

(function () {
    if (window.sendLaunchReport) return;

    const REPORT_URL = 'https://pad-report.ivan43103.workers.dev/';
    const REPORT_KEY = ''; // если задан — добавляется в заголовок X-Report-Key
    const isViewer = location.pathname.endsWith('/viewer.html')
        || new URLSearchParams(location.search).get('viewer') === '1';

    function appLabel() {
        return isViewer ? 'PAD Viewer' : 'PAD';
    }

    // Распознаёт короткий startapp-токен постоянного ID сцены.
    function decodeStartParam(param) {
        const match = /^s([a-z0-9]{8})$/.exec(String(param));
        return match ? { sceneId: match[1] } : null;
    }

    function sendReportMessage(lines) {
        try {
            lines = lines.concat(['— via Cloudflare ☁️']);
            const text = lines.filter(l => l !== null).join('\n');
            if (!text) return;
            const headers = { 'Content-Type': 'application/json' };
            if (REPORT_KEY) headers['X-Report-Key'] = REPORT_KEY;
            fetch(REPORT_URL, {
                method: 'POST',
                headers: headers,
                body: JSON.stringify({ text: text })
            }).catch(() => {});
        } catch (e) {}
    }

    // Компактная сводка о пользователе: ключевые данные + признаки в одну строку.
    // Имя оборачивается в ссылку на фото (если есть) — клик по нему открывает фото.
    function userSummary() {
        const wa = window.Telegram && window.Telegram.WebApp;
        const u = wa && wa.initDataUnsafe && wa.initDataUnsafe.user;
        if (!u) return 'default';
        let name = [u.first_name, u.last_name].filter(Boolean).join(' ') || 'аноним';
        if (u.photo_url) name = '<a href="' + u.photo_url + '">' + name + '</a>';
        const idPart = 'ID ' + u.id;
        const userPart = u.username ? (name + ', @' + u.username + ', ' + idPart) : (name + ', ' + idPart);
        const tags = [];
        if (u.is_premium) tags.push('Premium');
        if (u.is_bot) tags.push('Бот');
        if (u.added_to_attachment_menu) tags.push('Меню вложений');
        return userPart + (tags.length ? ' | ' + tags.join(' · ') : '');
    }

    function sceneLinkLine(sceneName, source, sceneId) {
        if (!/^[a-z0-9]{8}$/.test(sceneId || '')) return null;
        const payload = 's' + sceneId;
        const link = 'https://t.me/E_ia_bot/viewer?startapp=' + encodeURIComponent(payload);
        const label = source ? ('Загружена сцена ' + source + ': ') : 'Загружена сцена: ';
        return label + '<a href="' + link + '">' + sceneName + '</a>';
    }

    // Устройство из user agent: только имя модели и ОС.
    function deviceFromUA(ua) {
        if (!ua) return null;
        let m = ua.match(/iPhone; CPU iPhone OS (\d+[_\d]*)/);
        if (m) return 'iPhone (iOS ' + m[1].replace(/_/g, '.') + ')';
        m = ua.match(/iPad;.*?OS (\d+[_\d]*)/);
        if (m) return 'iPad (iOS ' + m[1].replace(/_/g, '.') + ')';
        m = ua.match(/Android ([\d.]+);\s*([^)]+)/);
        if (m) return (m[2].trim() || 'Android') + ' (Android ' + m[1] + ')';
        if (/Macintosh/.test(ua)) return 'Mac';
        if (/Windows/.test(ua)) return 'PC (Windows)';
        if (/Linux/.test(ua)) return 'Linux';
        return null;
    }

    // Структурированная мета: текст отчёта собирает общий воркер.
    function buildReportMeta(extra) {
        try {
            const wa = window.Telegram && window.Telegram.WebApp;
            const ui = (wa && wa.initDataUnsafe) || {};
            let tz = '';
            try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
            const meta = {
                mode: isViewer ? 'viewer' : 'editor',
                platform: wa ? String(wa.platform || '') : '',
                version: wa ? String(wa.version || '') : '',
                chatType: ui.chat_type || '',
                chatInstance: ui.chat_instance ? String(ui.chat_instance) : '',
                screen: (screen && screen.width && screen.height) ? screen.width + 'x' + screen.height : '',
                language: navigator.language || '',
                device: deviceFromUA(navigator.userAgent || '') || '',
                tz: tz,
            };
            if (extra) Object.assign(meta, extra);
            return meta;
        } catch (e) { return null; }
    }

    // Прямая отправка меты в общий воркер (без гейта). Используется PAD:
    // редактор не блокируется подпиской, но отчёт всё равно уходит.
    function postReportMeta(meta) {
        try {
            const cfg = window.EIA_CONFIG;
            const wa = window.Telegram && window.Telegram.WebApp;
            if (!cfg || !cfg.apiBase || !wa || !wa.initData) return;
            const base = String(cfg.apiBase).replace(/\/+$/, '');
            const project = encodeURIComponent(cfg.project || 'pad');
            fetch(base + '/v1/' + project + '/launch', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ initData: wa.initData, meta: meta || null }),
            }).catch(() => {});
        } catch (e) {}
    }

    var launchMetaSent = false;
    function sendLaunchMeta(extra) {
        if (launchMetaSent) return;
        launchMetaSent = true;
        let posted = false;
        const go = () => {
            if (posted) return;
            posted = true;
            postReportMeta(buildReportMeta(extra));
        };
        if (window._tgInitDone) go();
        else if (typeof window.onTgReady === 'function') {
            window.onTgReady(go);
            setTimeout(go, 6000);
        } else go();
    }

    function sendLaunchReport() {
        try {
            const wa = window.Telegram && window.Telegram.WebApp;
            const lines = ['🚀 ' + appLabel() + ': ' + userSummary()];
            const search = new URLSearchParams(location.search);
            const startParam = (wa && wa.initDataUnsafe && wa.initDataUnsafe.start_param)
                || search.get('startapp')
                || (/^[a-z0-9]{8}$/.test(search.get('scene') || '') ? 's' + search.get('scene') : null);
            if (startParam) {
                const decoded = decodeStartParam(startParam);
                if (decoded && decoded.sceneId) {
                    lines.push(sceneLinkLine('ID ' + decoded.sceneId, 'из ссылки', decoded.sceneId));
                }
            }
            const chat = [];
            if (wa && wa.initDataUnsafe && wa.initDataUnsafe.chat_type) chat.push(wa.initDataUnsafe.chat_type);
            if (wa && wa.initDataUnsafe) {
                const ci = wa.initDataUnsafe.chat_instance;
                if (ci) chat.push(String(ci));
            }
            if (wa) chat.push(wa.platform, 'WebApp ' + wa.version);
            else chat.push('unknown', 'WebApp 6.0');
            lines.push('chat: ' + chat.join(' · '));
            lines.push(new Date().toLocaleString('ru-RU'));
            sendReportMessage(lines);
        } catch (e) {}
    }

    // Отправляет отчёт о загрузке сцены из менеджера сцен (такой же формат, что и запуск).
    function sendSceneReport(sceneName, sceneId) {
        // Отчёт о сцене идёт через общий воркер, если он настроен.
        if (window.EIA_CONFIG && window.EIA_CONFIG.apiBase) {
            postReportMeta(buildReportMeta({
                sceneName: sceneName || '',
                sceneId: sceneId || '',
                source: 'menu',
            }));
            return;
        }
        try {
            const wa = window.Telegram && window.Telegram.WebApp;
            const lines = ['🚀 ' + appLabel() + ': ' + userSummary()];
            lines.push(sceneLinkLine(sceneName, 'из меню', sceneId));
            const chat = [];
            if (wa && wa.initDataUnsafe && wa.initDataUnsafe.chat_type) chat.push(wa.initDataUnsafe.chat_type);
            if (wa && wa.initDataUnsafe) {
                const ci = wa.initDataUnsafe.chat_instance;
                if (ci) chat.push(String(ci));
            }
            if (wa) chat.push(wa.platform, 'WebApp ' + wa.version);
            lines.push('chat: ' + chat.join(' · '));
            lines.push(new Date().toLocaleString('ru-RU'));
            sendReportMessage(lines);
        } catch (e) {}
    }

    var launchReportSent = false;
    function sendLaunchReportOnce() {
        if (launchReportSent) return;
        launchReportSent = true;
        sendLaunchReport();
    }

    window.sendLaunchReport = sendLaunchReport;
    window.sendSceneReport = sendSceneReport;
    window.buildReportMeta = buildReportMeta;

    const cfg = window.EIA_CONFIG || {};
    const hasNewApi = !!(cfg.apiBase);
    if (window.disableLaunchReport !== true) {
        if (hasNewApi && window.AccessGate && typeof window.AccessGate.report === 'function') {
            // Viewer: отчёт о запуске отправляет access-gate вместе с проверкой.
        } else if (hasNewApi) {
            // PAD-редактор: без гейта, но отчёт идёт в общий воркер.
            sendLaunchMeta();
        } else {
            // Старый report_proxy.
            if (window._tgInitDone) {
                sendLaunchReportOnce();
            } else if (typeof window.onTgReady === 'function') {
                window.onTgReady(sendLaunchReportOnce);
                setTimeout(sendLaunchReportOnce, 6000);
            } else {
                sendLaunchReportOnce();
            }
        }
    }
})();
