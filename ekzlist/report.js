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
                tz: tz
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
