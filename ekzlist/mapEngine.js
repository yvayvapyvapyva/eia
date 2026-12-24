// ekzlist/mapEngine.js — компактная карта отчёта на MapLibre GL JS.
//
// Тайлы Яндекса отдаются без ключа в эллипсоидном Меркаторе (EPSG:3395),
// а MapLibre рисует Web Mercator (EPSG:3857), поэтому строки тайлов
// пересчитываются по широте. Наружу отдаётся только тот набор методов,
// который использует ekzlist/index.html.

(function () {
    'use strict';

    const YANDEX_MERC_E = 0.0818191908426;
    const MAX_ZOOM = 21;
    const BASE_LAYER_KEY = 'ekzlistBaseLayer';
    const BASE_LAYER_MODES = ['sat', 'hybrid', 'map'];

    let protocolRegistered = false;
    let baseLayerMode = 'sat';
    let currentMap = null;

    function webRowToLat(row, worldPx) {
        return Math.atan(Math.sinh(Math.PI * (1 - 2 * row / worldPx))) * 180 / Math.PI;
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
        c.width = w;
        c.height = h;
        return { canvas: c, ctx: c.getContext('2d'), offscreen: false };
    }

    async function fetchTileBitmap(url, signal) {
        const res = await fetch(url, { signal: signal, mode: 'cors' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return await createImageBitmap(await res.blob());
    }

    async function buildYandexTile(params, abortController) {
        const m = /yandexsat:\/\/(sat|skl|map)\/(\d+)\/(\d+)\/(\d+)/.exec((params && params.url) || '');
        if (!m) throw new Error('Некорректный URL тайла Яндекса');
        const layer = m[1];
        const z = +m[2], x = +m[3], y = +m[4];
        const n = Math.pow(2, z);
        const worldPx = 256 * n;

        const lat = webRowToLat(256 * y, worldPx);
        const yRow = latToYandexRow(lat, worldPx);
        let srcY = Math.floor(yRow / 256);
        srcY = Math.max(0, Math.min(n - 1, srcY));
        const shiftUp = Math.max(0, Math.min(255.999, yRow - 256 * srcY));

        // Схема и подписи Яндекса отдаются в 512×512 при scale=2,
        // спутник этот параметр игнорирует.
        const scale = layer === 'sat' ? 1 : 2;
        const scaleSuffix = scale > 1 ? '&scale=' + scale : '';
        const needSecond = Math.round(shiftUp * scale) > 0;

        const host = layer === 'sat' ? 'core-sat' : 'core-renderer-tiles';
        const base = 'https://' + host + '.maps.yandex.net/tiles?l=' + layer + '&x=' + x + '&y=';
        const signal = abortController && abortController.signal;
        const secondY = Math.min(n - 1, srcY + 1);
        const images = await Promise.all([
            fetchTileBitmap(base + srcY + '&z=' + z + scaleSuffix, signal),
            needSecond
                ? fetchTileBitmap(base + secondY + '&z=' + z + scaleSuffix, signal).catch(function () { return null; })
                : Promise.resolve(null)
        ]);
        const imgA = images[0], imgB = images[1];

        const tileW = (imgA && imgA.width) || (256 * scale);
        const tileH = (imgA && imgA.height) || (256 * scale);
        const actualScale = tileH / 256;
        const snap = Math.max(0, Math.min(tileH - 1, Math.round(shiftUp * actualScale)));

        const c = makeCanvas(tileW, tileH);
        c.ctx.drawImage(imgA, 0, -snap);
        if (imgB) c.ctx.drawImage(imgB, 0, tileH - snap);
        if (imgA.close) imgA.close();
        if (imgB && imgB.close) imgB.close();

        const data = (c.offscreen && typeof c.canvas.transferToImageBitmap === 'function')
            ? c.canvas.transferToImageBitmap()
            : await createImageBitmap(c.canvas);
        return { data: data };
    }

    function registerProtocol() {
        if (protocolRegistered) return;
        if (typeof maplibregl === 'undefined' || !maplibregl.addProtocol) return;
        maplibregl.addProtocol('yandexsat', buildYandexTile);
        protocolRegistered = true;
    }

    function yandexStyle() {
        return {
            version: 8,
            sources: {
                'ekzlist-sat': {
                    type: 'raster',
                    tiles: ['yandexsat://sat/{z}/{x}/{y}'],
                    tileSize: 256,
                    minzoom: 0,
                    maxzoom: MAX_ZOOM
                },
                'ekzlist-skl': {
                    type: 'raster',
                    tiles: ['yandexsat://skl/{z}/{x}/{y}'],
                    tileSize: 256,
                    minzoom: 0,
                    maxzoom: MAX_ZOOM
                },
                'ekzlist-map': {
                    type: 'raster',
                    tiles: ['yandexsat://map/{z}/{x}/{y}'],
                    tileSize: 256,
                    minzoom: 0,
                    maxzoom: MAX_ZOOM
                }
            },
            layers: [
                { id: 'ekzlist-sat', type: 'raster', source: 'ekzlist-sat', paint: { 'raster-resampling': 'linear' } },
                { id: 'ekzlist-skl', type: 'raster', source: 'ekzlist-skl', layout: { visibility: 'none' }, paint: { 'raster-resampling': 'linear' } },
                { id: 'ekzlist-map', type: 'raster', source: 'ekzlist-map', layout: { visibility: 'none' }, paint: { 'raster-resampling': 'linear' } }
            ]
        };
    }

    function readSavedBaseLayer() {
        try {
            const value = localStorage.getItem(BASE_LAYER_KEY);
            return BASE_LAYER_MODES.indexOf(value) !== -1 ? value : 'sat';
        } catch (e) {
            return 'sat';
        }
    }

    function saveBaseLayer(mode) {
        try { localStorage.setItem(BASE_LAYER_KEY, mode); } catch (e) {}
    }

    function applyBaseLayer(map, mode) {
        if (!map) return;
        const visibility = {
            'ekzlist-sat': (mode === 'sat' || mode === 'hybrid') ? 'visible' : 'none',
            'ekzlist-skl': mode === 'hybrid' ? 'visible' : 'none',
            'ekzlist-map': mode === 'map' ? 'visible' : 'none'
        };
        Object.keys(visibility).forEach(function (id) {
            try {
                if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visibility[id]);
            } catch (e) {}
        });
    }

    window.padSetBaseLayer = function (mode) {
        if (BASE_LAYER_MODES.indexOf(mode) === -1) return baseLayerMode;
        baseLayerMode = mode;
        saveBaseLayer(mode);
        if (currentMap && currentMap._ready) applyBaseLayer(currentMap._map, mode);
        try {
            window.dispatchEvent(new CustomEvent('padbaselayerchange', { detail: { mode: baseLayerMode } }));
        } catch (e) {}
        return baseLayerMode;
    };

    window.padGetBaseLayer = function () {
        return baseLayerMode;
    };

    class MapMarker {
        constructor(options, element) {
            options = options || {};
            this._element = element;
            this._coords = options.coordinates ? [options.coordinates[0], options.coordinates[1]] : [0, 0];
            this._anchor = options.anchor || 'center';
            this._draggable = !!options.draggable;
            this._onDragStart = typeof options.onDragStart === 'function' ? options.onDragStart : null;
            this._onDrag = typeof options.onDrag === 'function' ? options.onDrag : null;
            this._onDragEnd = typeof options.onDragEnd === 'function' ? options.onDragEnd : null;
            this._marker = null;
        }

        _add(engine) {
            if (this._marker) return;
            const self = this;
            const marker = new maplibregl.Marker({
                element: this._element,
                anchor: this._anchor,
                draggable: this._draggable,
                rotationAlignment: 'viewport',
                pitchAlignment: 'viewport',
                subpixelPositioning: true
            }).setLngLat(this._coords).addTo(engine._map);
            const readCoords = function () {
                const ll = marker.getLngLat();
                return [ll.lng, ll.lat];
            };
            if (this._onDragStart || this._onDrag || this._onDragEnd) {
                marker.on('dragstart', function () {
                    if (self._onDragStart) self._onDragStart(readCoords());
                });
                marker.on('drag', function () {
                    if (self._onDrag) self._onDrag(readCoords());
                });
                marker.on('dragend', function () {
                    const coords = readCoords();
                    self._coords = [coords[0], coords[1]];
                    if (self._onDragEnd) self._onDragEnd(coords);
                });
            }
            this._marker = marker;
        }

        _remove() {
            if (!this._marker) return;
            this._marker.remove();
            this._marker = null;
        }

        setDraggable(flag) {
            this._draggable = !!flag;
            if (this._marker && typeof this._marker.setDraggable === 'function') {
                this._marker.setDraggable(this._draggable);
            }
        }

        getLngLat() {
            if (this._marker) {
                const ll = this._marker.getLngLat();
                return [ll.lng, ll.lat];
            }
            return [this._coords[0], this._coords[1]];
        }

        setLngLat(coords) {
            if (!coords) return;
            this._coords = [Number(coords[0]), Number(coords[1])];
            if (this._marker) this._marker.setLngLat(this._coords);
        }
    }

    class NoopLayer {
        _add() {}
        _remove() {}
    }

    class Map {
        constructor(container, options) {
            options = options || {};
            registerProtocol();

            const loc = options.location || {};
            const zoomRange = options.zoomRange || {};
            const center = loc.center ? [loc.center[0], loc.center[1]] : [43.9968, 56.3269];

            baseLayerMode = readSavedBaseLayer();
            this._map = new maplibregl.Map({
                container: container,
                style: yandexStyle(),
                center: center,
                zoom: loc.zoom != null ? loc.zoom : 17,
                pitch: 0,
                maxPitch: 0,
                minZoom: zoomRange.min != null ? zoomRange.min : 0,
                maxZoom: zoomRange.max != null ? zoomRange.max : MAX_ZOOM,
                attributionControl: false,
                dragRotate: false,
                pitchWithRotate: false,
                touchPitch: false,
                fadeDuration: 0
            });

            if (this._map.boxZoom) this._map.boxZoom.disable();
            if (this._map.keyboard) this._map.keyboard.disable();
            if (this._map.touchZoomRotate) this._map.touchZoomRotate.enableRotation();

            currentMap = this;
            this._children = [];
            this._pending = [];
            this._ready = false;

            const onReady = () => {
                if (this._ready) return;
                this._ready = true;
                applyBaseLayer(this._map, baseLayerMode);
                try {
                    window.dispatchEvent(new CustomEvent('padbaselayerchange', { detail: { mode: baseLayerMode } }));
                } catch (e) {}
                const pending = this._pending;
                this._pending = [];
                pending.forEach(function (fn) { try { fn(); } catch (e) { console.error(e); } });
            };
            this._map.once('style.load', onReady);
            this._map.once('load', onReady);
        }

        update(params) {
            if (!params || !params.location) return;
            const loc = params.location;
            const values = {};
            if (loc.center) values.center = [loc.center[0], loc.center[1]];
            if (loc.zoom != null) values.zoom = loc.zoom;
            if (loc.duration) this._map.easeTo(Object.assign(values, { duration: loc.duration }));
            else this._map.jumpTo(values);
        }

        fitBounds(bounds, options) {
            if (!this._map || !bounds) return;
            this._map.fitBounds(bounds, Object.assign({ padding: 24, maxZoom: 20, duration: 0 }, options || {}));
        }

        addChild(child) {
            if (!child) return;
            this._children.push(child);
            const add = () => {
                if (this._children.indexOf(child) === -1) return;
                if (child._add) child._add(this);
            };
            if (this._ready) add();
            else this._pending.push(add);
        }

        removeChild(child) {
            if (!child) return;
            const index = this._children.indexOf(child);
            if (index !== -1) this._children.splice(index, 1);
            if (child._remove) child._remove();
        }
    }

    const readyValue = {
        YMap: Map,
        YMapMarker: MapMarker,
        YMapDefaultFeaturesLayer: NoopLayer,
        projections: { sphericalMercator: {} }
    };

    window.ymaps3 = {
        ready: Promise.resolve(readyValue),
        YMapMarker: MapMarker,
        projections: { sphericalMercator: {} }
    };
})();
