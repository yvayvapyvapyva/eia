(function () {
    'use strict';

    function makeReportId() {
        return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    }

    function pluralPoints(n) {
        n = Number(n) || 0;
        var mod10 = n % 10;
        var mod100 = n % 100;
        if (mod10 === 1 && mod100 !== 11) return n + ' балл';
        if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return n + ' балла';
        return n + ' баллов';
    }

    function pluralErrors(n) {
        var mod10 = n % 10;
        var mod100 = n % 100;
        if (mod10 === 1 && mod100 !== 11) return 'нарушение';
        if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return 'нарушения';
        return 'нарушений';
    }

    function escapeHtml(value) {
        return String(value || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function yandexMapsUrl(latitude, longitude) {
        return 'https://yandex.ru/maps/?pt=' + Number(longitude).toFixed(6) + ',' + Number(latitude).toFixed(6) + '&z=17&l=map';
    }

    function utf8ToBase64(str) {
        var bytes = new TextEncoder().encode(str);
        var bin = '';
        for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return btoa(bin);
    }

    function base64ToUtf8(b64) {
        var bin = atob(b64);
        var bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return new TextDecoder().decode(bytes);
    }

    function encodeReports(reports) {
        var packed = reports.map(function (r) {
            var heading = (r.heading != null && isFinite(r.heading)) ? Math.round(Number(r.heading)) : null;
            var accuracy = (r.accuracy != null && isFinite(r.accuracy)) ? Math.round(Number(r.accuracy)) : null;
            var ts = Math.floor(Number(r.timestamp || Date.now()) / 1000);
            if (r.type === 'error') {
                return [0, String(r.code || ''), Number(r.points) || 0,
                    Number(Number(r.lat).toFixed(5)), Number(Number(r.lon).toFixed(5)), ts, heading, accuracy];
            }
            return [1, String(r.task || ''), 0,
                Number(Number(r.lat).toFixed(5)), Number(Number(r.lon).toFixed(5)), ts, heading, accuracy];
        });
        return utf8ToBase64(JSON.stringify({ v: 1, r: packed }))
            .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    }

    function decodeReports(code) {
        try {
            var b64 = String(code || '').replace(/-/g, '+').replace(/_/g, '/');
            while (b64.length % 4) b64 += '=';
            var obj = JSON.parse(base64ToUtf8(b64));
            if (!obj || obj.v !== 1 || !Array.isArray(obj.r)) return null;
            var errorTitles = {};
            (window.TGBOT_ERROR_GROUPS || []).forEach(function (group) {
                (group.items || []).forEach(function (item) {
                    errorTitles[item.code] = item.title;
                });
            });
            var out = [];
            obj.r.forEach(function (a) {
                if (!Array.isArray(a) || a.length < 7) return;
                var lat = Number(a[3]);
                var lon = Number(a[4]);
                if (!isFinite(lat) || !isFinite(lon)) return;
                var ts = Number(a[5]) * 1000;
                var heading = (a[6] == null || !isFinite(Number(a[6]))) ? null : Number(a[6]);
                var accuracy = (a[7] == null || !isFinite(Number(a[7]))) ? null : Number(a[7]);
                if (Number(a[0]) === 0) {
                    var errCode = String(a[1] || '');
                    out.push({
                        id: makeReportId(),
                        type: 'error',
                        code: errCode,
                        title: errorTitles[errCode] || ('Ошибка ' + errCode),
                        points: Number(a[2]) || 0,
                        lat: lat,
                        lon: lon,
                        accuracy: accuracy,
                        heading: heading,
                        timestamp: ts,
                        stage: 0,
                        locationMessageId: null
                    });
                } else {
                    out.push({
                        id: makeReportId(),
                        type: 'task',
                        task: String(a[1] || ''),
                        lat: lat,
                        lon: lon,
                        accuracy: accuracy,
                        heading: heading,
                        timestamp: ts,
                        stage: 0,
                        locationMessageId: null
                    });
                }
            });
            return out;
        } catch (e) {
            return null;
        }
    }

    window.ReportData = {
        makeReportId: makeReportId,
        pluralPoints: pluralPoints,
        pluralErrors: pluralErrors,
        escapeHtml: escapeHtml,
        yandexMapsUrl: yandexMapsUrl,
        encodeReports: encodeReports,
        decodeReports: decodeReports
    };
})();
