/* Общие функции карты для навигатора и редактора. */

const YANDEX_MERC_E = 0.0818191908426;

function calcAzimuth(p1, p2) {
    if (!p1 || !p2) return 0;
    const [la1, lo1] = p1.map(v => v * Math.PI / 180);
    const [la2, lo2] = p2.map(v => v * Math.PI / 180);
    const y = Math.sin(lo2 - lo1) * Math.cos(la2);
    const x = Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(lo2 - lo1);
    return Math.round((Math.atan2(y, x) * 180 / Math.PI + 360) % 360);
}

/* Яндекс.Спутник: пересчёт проекции EPSG:3395 -> Web Mercator.
   Keyless-тайлы Яндекса отдаются в эллипсоидном Меркаторе, а MapLibre рисует
   сферический Web Mercator: по долготе всё совпадает, а по широте нужен сдвиг.
   Схему 'yandexsat://' перехватывает протокол: он по строке web-тайла считает
   точную строку в сетке Яндекса, берёт её и субпиксельно сдвигает. */

function webRowToLat(R, worldPx) {
    return Math.atan(Math.sinh(Math.PI * (1 - 2 * R / worldPx))) * 180 / Math.PI;
}

function latToYandexRow(lat, worldPx) {
    const b = lat * Math.PI / 180;
    const phi = (1 - YANDEX_MERC_E * Math.sin(b)) / (1 + YANDEX_MERC_E * Math.sin(b));
    const theta = Math.tan(Math.PI / 4 + b / 2) * Math.pow(phi, YANDEX_MERC_E / 2);
    return worldPx * (1 - Math.log(theta) / Math.PI) / 2;
}

function makeCanvas(w, h) {
    if (typeof OffscreenCanvas !== 'undefined') {
        const c = new OffscreenCanvas(w, h);
        return { canvas: c, ctx: c.getContext('2d'), offscreen: true };
    }
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return { canvas: c, ctx: c.getContext('2d'), offscreen: false };
}

async function fetchTileBitmap(url, signal) {
    const res = await fetch(url, { signal, mode: 'cors' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await createImageBitmap(await res.blob());
}

async function buildYandexTile(params, abortController) {
    const m = /yandexsat:\/\/sat\/(\d+)\/(\d+)\/(\d+)/.exec((params && params.url) || '');
    if (!m) throw new Error('Некорректный URL тайла Яндекса');
    const z = +m[1], x = +m[2], y = +m[3];
    const n = Math.pow(2, z);
    const worldPx = 256 * n;

    const lat = webRowToLat(256 * y, worldPx);
    const yRow = latToYandexRow(lat, worldPx);
    let srcY = Math.floor(yRow / 256);
    srcY = Math.max(0, Math.min(n - 1, srcY));
    const shiftUp = Math.max(0, Math.min(255.999, yRow - 256 * srcY));

    // Сдвиг округляем до целых пикселей: при дробном сдвиге drawImage
    // пересэмплирует стык двух тайлов и на нём проступает видимая
    // горизонтальная линия. Целочисленный сдвиг линию убирает, а ошибка
    // при этом меньше пикселя.
    const snap = Math.max(0, Math.min(255, Math.round(shiftUp)));

    const base = 'https://core-sat.maps.yandex.net/tiles?l=sat&x=' + x + '&y=';
    const signal = abortController && abortController.signal;
    const secondY = Math.min(n - 1, srcY + 1);
    const [imgA, imgB] = await Promise.all([
        fetchTileBitmap(base + srcY + '&z=' + z, signal),
        snap > 0
            ? fetchTileBitmap(base + secondY + '&z=' + z, signal).catch(() => null)
            : Promise.resolve(null)
    ]);

    const { canvas, ctx, offscreen } = makeCanvas(256, 256);
    ctx.drawImage(imgA, 0, -snap);
    if (imgB) ctx.drawImage(imgB, 0, 256 - snap);
    if (imgA.close) imgA.close();
    if (imgB && imgB.close) imgB.close();

    const data = offscreen ? canvas.transferToImageBitmap() : await createImageBitmap(canvas);
    return { data };
}
