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
        getPos().then(pos => {
            if (!pos) return;
            savePadLastPos(pos);
            lastPos = [pos[1], pos[0]];
            updateMarker();
            if (mapMovedByUser) return;
            map.update({ location: { center: [pos[0], pos[1]], duration: 600 } });
        }).catch(() => {});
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
        if (typeof window.closeSceneManager === 'function') window.closeSceneManager();
        modal.classList.add('visible');
    };
    window.closeViewerHelp = function () { modal.classList.remove('visible'); };
    btn.addEventListener('click', window.openViewerHelp);
    if (close) close.addEventListener('click', window.closeViewerHelp);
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
    }
    if (padBaseBtn && padBasePanel) {
        padBaseBtn.addEventListener('click', function (event) {
            event.stopPropagation();
            setPadBasePanel(!padBasePanel.classList.contains('visible'));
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
            chip.classList.remove('visible', 'error');
            return;
        }
        const loading = state === 'loading';
        const error = state === 'error';
        chip.classList.add('visible');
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
                chip.classList.remove('visible', 'error');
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

// Нажатие любой кнопки интерфейса закрывает открытую шторку менеджера сцен.
document.addEventListener('pointerdown', (e) => {
    if (typeof window.closeSceneManager !== 'function') return;
    const t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('.scene-io-modal')) return; // клики внутри шторки её не закрывают
    if (t.closest('#saveBtn')) return; // кнопка менеджера сама переключает шторку
    if (t.closest('.fab') || t.closest('#pddBtn') || t.closest('#savePddGroup')) {
        window.closeSceneManager();
    }
}, true);
