// report.js — отчёт о запуске ekzlist в Telegram Mini App.
// Отправляет структурированную мету в общий воркер eia-api; текст отчёта
// собирается на стороне воркера из проверенного initData.

(function () {
    if (window.sendLaunchReport) return;

    function deviceFromUA(ua) {
        if (!ua) return null;
        var m = ua.match(/iPhone; CPU iPhone OS (\d+[_\d]*)/);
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

    function getTelegramStartParam() {
        var candidates = [];
        try {
            var wa = window.Telegram && window.Telegram.WebApp;
            if (wa && wa.initDataUnsafe && wa.initDataUnsafe.start_param) {
                candidates.push(String(wa.initDataUnsafe.start_param));
            }
        } catch (e) {}
        [location.search, location.hash].forEach(function (part) {
            if (!part) return;
            part.slice(1).split('&').forEach(function (pair) {
                var eq = pair.indexOf('=');
                if (eq < 0) return;
                if (pair.slice(0, eq) !== 'tgWebAppStartParam') return;
                var value = pair.slice(eq + 1);
                try { value = decodeURIComponent(value.replace(/\+/g, ' ')); } catch (e) {}
                candidates.push(value);
            });
        });
        for (var i = 0; i < candidates.length; i++) {
            if (candidates[i]) return candidates[i];
        }
        return '';
    }

    function buildStartLink(startParam) {
        if (!startParam) return '';
        var cfg = window.EKZLIST_TELEGRAM || {};
        var bot = String(cfg.botUsername || '').replace(/^@/, '').trim();
        var app = String(cfg.appShortName || '').trim();
        if (!bot) return '';
        var link = 'https://t.me/' + encodeURIComponent(bot);
        if (app) link += '/' + encodeURIComponent(app);
        return link + '?startapp=' + startParam;
    }

    function buildReportMeta() {
        try {
            var wa = window.Telegram && window.Telegram.WebApp;
            var ui = (wa && wa.initDataUnsafe) || {};
            var tz = '';
            try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
            return {
                platform: wa ? String(wa.platform || '') : '',
                version: wa ? String(wa.version || '') : '',
                chatType: ui.chat_type || '',
                chatInstance: ui.chat_instance ? String(ui.chat_instance) : '',
                screen: (screen && screen.width && screen.height) ? screen.width + 'x' + screen.height : '',
                language: navigator.language || '',
                device: deviceFromUA(navigator.userAgent || '') || '',
                tz: tz,
                startLink: buildStartLink(getTelegramStartParam())
            };
        } catch (e) {
            return null;
        }
    }

    var launchReportSent = false;

    function sendLaunchReport() {
        if (launchReportSent) return;
        var cfg = window.EIA_CONFIG;
        var wa = window.Telegram && window.Telegram.WebApp;
        if (!cfg || !cfg.apiBase || !wa || !wa.initData) return;
        launchReportSent = true;
        var base = String(cfg.apiBase).replace(/\/+$/, '');
        var project = encodeURIComponent(cfg.project || 'ekzlist');
        fetch(base + '/v1/' + project + '/launch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ initData: wa.initData, meta: buildReportMeta() })
        }).catch(function () {});
    }

    var startedAt = Date.now();
    function waitTelegramAndReport() {
        var wa = window.Telegram && window.Telegram.WebApp;
        if (wa && wa.initData) {
            sendLaunchReport();
            return;
        }
        if (Date.now() - startedAt > 15000) return;
        setTimeout(waitTelegramAndReport, 500);
    }

    window.sendLaunchReport = sendLaunchReport;
    window.buildReportMeta = buildReportMeta;

    if (window.disableLaunchReport !== true) {
        waitTelegramAndReport();
    }
})();
