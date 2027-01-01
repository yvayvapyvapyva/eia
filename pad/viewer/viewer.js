// Инициализация вьювера: карта, метка пользователя и автопозиционирование.
// Редакторская часть PAD сюда не входит — только показ районов.
(async () => {
    const { YMap, YMapDefaultFeaturesLayer, YMapMarker, YMapListener } = await ymaps3.ready;
    const center = readPadLastPos();
    map = new YMap(document.getElementById('map'), {
        location: { center: center || [43.9968, 56.3269], zoom: 19 },
        zoomRounding: 'smooth',
        zoomRange: { min: 0, max: 21 },
        mode: 'raster',
        projection: ymaps3.projections.sphericalMercator,
        behaviors: appBehaviors
    });
    map.addChild(new YMapDefaultFeaturesLayer({ zIndex: 100000 }));
    map.addChild(new YMapListener({ onUpdate: updateAllPicMarkers }));

    const el = document.createElement('div');
    el.style.cssText = 'width:40px;height:40px;transform:translate(-50%,-50%);display:none;';
    el.innerHTML = userLocSvg;
    userMarker = new YMapMarker({ coordinates: [0, 0] }, el);
    userMarker._el = el;
    map.addChild(userMarker);

    if (center) lastPos = [center[1], center[0]];
    updateMarker();

        const mapEl = document.getElementById('map');
        let mapMovedByUser = false;
        ['pointerdown', 'wheel', 'touchstart'].forEach(type => {
            mapEl.addEventListener(type, () => { mapMovedByUser = true; }, { passive: true });
        });

        let startupSignsCancelled = false;
        let signsSettled = false;
        let signsFitDone = false;
        let pendingUserPos = null;

        // Если район выбран до окончания загрузки знаков — стартовый обзор
        // знаков не нужен, район сам впишется по своим точкам.
        window.addEventListener('padscenestate', function (event) {
            const state = event && event.detail && event.detail.state;
            if (state === 'loading' || state === 'loaded' || state === 'error') {
                startupSignsCancelled = true;
            }
        });

        function fitAllSigns() {
            const signs = (typeof mapSigns !== 'undefined' && Array.isArray(mapSigns)) ? mapSigns : [];
            let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
            signs.forEach(m => {
                const lon = +m._lon, lat = +m._lat;
                if (!isFinite(lon) || !isFinite(lat)) return;
                if (lon < west) west = lon;
                if (lon > east) east = lon;
                if (lat < south) south = lat;
                if (lat > north) north = lat;
            });
            const lines = (typeof mapSignLines !== 'undefined' && Array.isArray(mapSignLines)) ? mapSignLines : [];
            lines.forEach(line => {
                (line.coords || []).forEach(c => {
                    const lon = +c[0], lat = +c[1];
                    if (!isFinite(lon) || !isFinite(lat)) return;
                    if (lon < west) west = lon;
                    if (lon > east) east = lon;
                    if (lat < south) south = lat;
                    if (lat > north) north = lat;
                });
            });
            if (!isFinite(west) || !isFinite(south) || !isFinite(east) || !isFinite(north)) return false;
            if (!map || typeof map.fitBounds !== 'function') return false;
            const safe = (typeof window.padViewerSafeInsets === 'function')
                ? window.padViewerSafeInsets()
                : { top: 0, bottom: 0, left: 0, right: 0 };
            try {
                map.fitBounds([[west, south], [east, north]], {
                    padding: {
                        top: 24 + safe.top,
                        bottom: 92 + safe.bottom,
                        left: 24 + safe.left,
                        right: 24 + safe.right
                    },
                    duration: 0,
                    maxZoom: 16,
                    bearing: 0,
                    pitch: 0,
                    linear: true
                });
                return true;
            } catch (e) {
                return false;
            }
        }

        function centerOnUser(pos) {
            if (!pos || mapMovedByUser || startupSignsCancelled || signsFitDone) return;
            map.update({ location: { center: [pos[0], pos[1]], duration: 0 } });
        }

        getPos().then(pos => {
            if (!pos) return;
            savePadLastPos(pos);
            lastPos = [pos[1], pos[0]];
            updateMarker();
            pendingUserPos = pos;
            if (signsSettled && !signsFitDone) centerOnUser(pos);
        }).catch(() => {});

        const signsPromise = window.padSignsLoadPromise;
        if (signsPromise && typeof signsPromise.then === 'function') {
            signsPromise.then(count => {
                signsSettled = true;
                if (startupSignsCancelled || mapMovedByUser) return;
                if (count > 0 && fitAllSigns()) {
                    signsFitDone = true;
                    return;
                }
                if (pendingUserPos) centerOnUser(pendingUserPos);
            }).catch(() => {
                signsSettled = true;
                if (!startupSignsCancelled && !mapMovedByUser && pendingUserPos) {
                    centerOnUser(pendingUserPos);
                }
            });
        } else {
            signsSettled = true;
            if (pendingUserPos) centerOnUser(pendingUserPos);
        }

    document.getElementById('loading').classList.add('hidden');
})().catch(e => {
    console.error('viewer init failed:', e);
    const loading = document.getElementById('loading');
    if (loading) loading.classList.add('hidden');
});

// Справка вьювера: кнопка «?» открывает описание машинок и манёвров.
(function () {
    // Единая синхронизация активной подложки для PAD и вьювера.
    function syncAllBaseLayerButtons(mode) {
        document.querySelectorAll('#baseLayerPanel button, #viewerBaseButtons button').forEach(function (b) {
            b.classList.toggle('active', b.getAttribute('data-base-layer') === mode);
        });
    }
    window.padSyncBaseLayerButtons = syncAllBaseLayerButtons;
    window.addEventListener('padbaselayerchange', function (event) {
        const mode = event.detail && event.detail.mode;
        if (mode) syncAllBaseLayerButtons(mode);
    });
    setTimeout(function () {
        if (typeof window.padGetBaseLayer === 'function') {
            syncAllBaseLayerButtons(window.padGetBaseLayer());
        }
    }, 1500);

    const btn = document.getElementById('viewerHelpBtn');
    const modal = document.getElementById('viewerHelpModal');
    const close = document.getElementById('viewerHelpClose');
    if (!btn || !modal) return;
    window.openViewerHelp = function () {
        if (modal.classList.contains('visible')) {
            window.closeViewerHelp();
            return;
        }
        if (typeof window.padCloseBaseLayerPanel === 'function') window.padCloseBaseLayerPanel();
        if (typeof window.closeSceneManager === 'function') window.closeSceneManager();
        modal.classList.add('visible');
        btn.classList.add('active');
        document.body.classList.add('viewer-overlay-open');
    };
    window.closeViewerHelp = function () {
        modal.classList.remove('visible');
        btn.classList.remove('active');
        document.body.classList.remove('viewer-overlay-open');
    };
    btn.addEventListener('click', window.openViewerHelp);
    if (close) close.addEventListener('click', window.closeViewerHelp);

    // Связь с администратором: открываем чат в Telegram.
    const contact = document.getElementById('viewerHelpContact');
    if (contact) {
        contact.addEventListener('click', function () {
            const url = 'https://t.me/Eliseev_I_A';
            const wa = window.Telegram && window.Telegram.WebApp;
            if (wa && typeof wa.openTelegramLink === 'function') {
                wa.openTelegramLink(url);
            } else {
                window.open(url, '_blank', 'noopener');
            }
        });
    }
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') window.closeViewerHelp();
    });

    // Переключение подложки: спутник / схема / гибрид.
    const baseButtons = Array.from(document.querySelectorAll('#viewerBaseButtons button'));
    function syncBaseButtons(mode) {
        if (typeof window.padSyncBaseLayerButtons === 'function') {
            window.padSyncBaseLayerButtons(mode);
            return;
        }
        baseButtons.forEach(function (b) {
            b.classList.toggle('active', b.getAttribute('data-base-layer') === mode);
        });
    }
    baseButtons.forEach(function (b) {
        b.addEventListener('click', function () {
            const mode = b.getAttribute('data-base-layer');
            const applied = typeof window.padSetBaseLayer === 'function'
                ? window.padSetBaseLayer(mode)
                : mode;
            syncBaseButtons(applied);
        });
    });
    syncBaseButtons(typeof window.padGetBaseLayer === 'function' ? window.padGetBaseLayer() : 'sat');

    // Кнопка подложки в PAD: спутник / схема / гибрид.
    const padBaseBtn = document.getElementById('baseLayerBtn');
    const padBasePanel = document.getElementById('baseLayerPanel');
    const padBaseButtons = Array.from(document.querySelectorAll('#baseLayerPanel button'));
    function syncPadBaseButtons(mode) {
        if (typeof window.padSyncBaseLayerButtons === 'function') {
            window.padSyncBaseLayerButtons(mode);
            return;
        }
        padBaseButtons.forEach(function (b) {
            b.classList.toggle('active', b.getAttribute('data-base-layer') === mode);
        });
    }
    function setPadBasePanel(open) {
        if (!padBasePanel || !padBaseBtn) return;
        padBasePanel.classList.toggle('visible', !!open);
        padBaseBtn.classList.toggle('open', !!open);
        if (open) document.body.classList.add('viewer-overlay-open');
        else document.body.classList.remove('viewer-overlay-open');
    }
    window.padCloseBaseLayerPanel = function () { setPadBasePanel(false); };
    if (padBaseBtn && padBasePanel) {
        padBaseBtn.addEventListener('click', function (event) {
            event.stopPropagation();
            const open = !padBasePanel.classList.contains('visible');
            if (open) {
                if (typeof window.closeViewerHelp === 'function') window.closeViewerHelp();
                if (typeof window.closeSceneManager === 'function') window.closeSceneManager();
            }
            setPadBasePanel(open);
        });
        padBaseButtons.forEach(function (b) {
            b.addEventListener('click', function (event) {
                event.stopPropagation();
                const mode = b.getAttribute('data-base-layer');
                const applied = typeof window.padSetBaseLayer === 'function'
                    ? window.padSetBaseLayer(mode)
                    : mode;
                syncPadBaseButtons(applied);
                setPadBasePanel(false);
            });
        });
        document.addEventListener('pointerdown', function (event) {
            if (!padBasePanel.classList.contains('visible')) return;
            const target = event.target;
            if (target && target.closest &&
                (target.closest('#baseLayerPanel') || target.closest('#baseLayerBtn'))) return;
            setPadBasePanel(false);
        }, true);
        syncPadBaseButtons(typeof window.padGetBaseLayer === 'function' ? window.padGetBaseLayer() : 'sat');
    }
})();

// При открытии списка районов закрываем справку и панель слоёв.
document.addEventListener('click', function (event) {
    const target = event.target;
    if (!target || !target.closest) return;
    if (target.closest('#saveBtn')) {
        if (typeof window.padCloseBaseLayerPanel === 'function') window.padCloseBaseLayerPanel();
        if (typeof window.closeViewerHelp === 'function') window.closeViewerHelp();
    }
}, true);

// Плашка активного района: загрузка, открытый район и быстрый переход к списку.
(function () {
    const chip = document.getElementById('viewerSceneChip');
    if (!chip) return;
    const text = document.getElementById('viewerSceneChipText');
    const spinner = document.getElementById('viewerSceneChipSpinner');
    const dot = document.getElementById('viewerSceneChipDot');
    let hideTimer = null;

    function showChip(state, name) {
        if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
        if (state === 'none' || (!name && state !== 'loading')) {
            chip.classList.remove('visible', 'error', 'loading');
            return;
        }
        const loading = state === 'loading';
        const error = state === 'error';
        chip.classList.add('visible');
        chip.classList.toggle('loading', loading);
        chip.classList.toggle('error', error);
        if (spinner) spinner.hidden = !loading;
        if (dot) dot.hidden = loading || error;
        if (text) {
            text.textContent = loading
                ? (name ? 'Загрузка: ' + name : 'Загрузка района…')
                : (error ? 'Не удалось загрузить' : name);
        }
        chip.setAttribute('aria-label', state === 'loaded'
            ? 'Открыть список районов. Открыт: ' + name
            : 'Открыть список районов');
        if (error) {
            hideTimer = setTimeout(function () {
                chip.classList.remove('visible', 'error', 'loading');
                hideTimer = null;
            }, 4000);
        }
    }

    window.addEventListener('padscenestate', function (event) {
        const detail = event.detail || {};
        showChip(detail.state, detail.name);
    });

    chip.addEventListener('click', function () {
        const btn = document.getElementById('saveBtn');
        if (btn) btn.click();
    });
    chip.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
            event.preventDefault();
            chip.click();
        }
    });
})();

// Индикатор активной кнопки нижней панели вьювера.
(function () {
    const bar = document.getElementById('viewerBottomBar');
    if (!bar) return;
    let shownBtn = null;
    let popTimer = null;

    function activeButton() {
        return bar.querySelector('#baseLayerBtn.open, #saveBtn.active, #viewerHelpBtn.active');
    }

    function popButton(btn) {
        if (!btn) return;
        bar.querySelectorAll('.viewer-pill-pop').forEach(b => b.classList.remove('viewer-pill-pop'));
        void btn.offsetWidth;
        btn.classList.add('viewer-pill-pop');
        if (popTimer) clearTimeout(popTimer);
        popTimer = setTimeout(() => btn.classList.remove('viewer-pill-pop'), 430);
    }

    function positionIndicator(btn, animate) {
        const indicator = document.getElementById('viewerPillIndicator');
        if (!indicator) return;
        if (!btn) {
            indicator.style.opacity = '0';
            return;
        }
        const pr = bar.getBoundingClientRect();
        const br = btn.getBoundingClientRect();
        if (!pr.width || !br.width) return;
        const x = br.left - pr.left - bar.clientLeft;
        if (!animate) indicator.classList.add('no-anim');
        indicator.style.width = br.width + 'px';
        indicator.style.transform = 'translate3d(' + x + 'px, 0, 0)';
        indicator.style.opacity = '1';
        if (!animate) {
            void indicator.offsetWidth;
            indicator.classList.remove('no-anim');
        }
    }

    function sync() {
        const btn = activeButton();
        if (btn === shownBtn) return;
        const changed = !!shownBtn && !!btn;
        positionIndicator(btn, changed);
        if (changed) popButton(btn);
        shownBtn = btn;
    }

    window.syncViewerPillIndicator = sync;
    new MutationObserver(sync).observe(bar, {
        attributes: true,
        attributeFilter: ['class'],
        subtree: true
    });
    window.addEventListener('resize', function () { positionIndicator(shownBtn, false); });
    sync();
})();
