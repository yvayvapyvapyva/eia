/* ============================================================
   ОКНО НАСТРОЕК: сборка полей из carConfig.js, применение
   с валидацией, сброс к заводским значениям, сохранение
   изменённых настроек в localStorage.
   ============================================================ */

import { SETTINGS, EXPERT_SETTINGS, cfgGet, cfgSet } from './carConfig.js';

const STORAGE_KEY = 'scep.settings.v1';

export function createSettings({ onApply }) {
  const settingsBtn = document.getElementById('settingsBtn');
  const settingsOverlay = document.getElementById('settingsOverlay');
  const settingsBody = document.getElementById('settingsBody');
  const settingsFields = [];
  const defaultValues = {}; // заводские значения — снимок при загрузке

  function renderGroup(g, wrap) {
    const h = document.createElement('h4'); h.textContent = g.title; wrap.appendChild(h);
    if (g.desc) { const p = document.createElement('p'); p.className = 'gdesc'; p.textContent = g.desc; wrap.appendChild(p); }
    g.fields.forEach(f => {
      const row = document.createElement('div'); row.className = 'settingsRow';
      const lab = document.createElement('div'); lab.className = 'slab';
      const name = document.createElement('div'); name.className = 'sname'; name.textContent = f.label;
      const desc = document.createElement('div'); desc.className = 'sdesc'; desc.textContent = f.desc;
      lab.appendChild(name); lab.appendChild(desc);
      const inp = document.createElement('input');
      if (f.type === 'checkbox') {
        inp.type = 'checkbox'; row.classList.add('switchRow');
      } else {
        inp.type = f.type === 'text' ? 'text' : 'number';
      }
      if (f.step != null) inp.step = f.step;
      if (f.min != null) inp.min = f.min;
      if (f.max != null) inp.max = f.max;
      row.appendChild(lab); row.appendChild(inp);
      wrap.appendChild(row);
      settingsFields.push({ f, inp });
      if (!(f.path in defaultValues)) defaultValues[f.path] = cfgGet(f.path);
    });
  }

  function buildSettings() {
    settingsBody.innerHTML = '';
    settingsFields.length = 0;
    SETTINGS.forEach(g => renderGroup(g, settingsBody));
    const expWrap = document.createElement('div');
    expWrap.id = 'expertWrap';
    EXPERT_SETTINGS.forEach(g => renderGroup(g, expWrap));
    settingsBody.appendChild(expWrap);
  }

  function loadSettings() {
    settingsFields.forEach(({ f, inp }) => {
      if (f.type === 'checkbox') inp.checked = !!cfgGet(f.path);
      else inp.value = String(cfgGet(f.path));
    });
  }

  /* Приводит введённое значение к допустимому: NaN/нечисло не применяем,
     число зажимаем в [min, max] из описания поля. */
  function sanitizeValue(f, raw) {
    if (f.type === 'checkbox') return { ok: true, value: !!raw };
    if (f.type === 'text') return { ok: true, value: String(raw).trim() };
    let v = parseFloat(raw);
    if (!Number.isFinite(v)) return { ok: false };
    if (f.min != null && v < f.min) v = f.min;
    if (f.max != null && v > f.max) v = f.max;
    return { ok: true, value: v };
  }

  function applySettings({ close = true } = {}) {
    settingsFields.forEach(({ f, inp }) => {
      const res = sanitizeValue(f, f.type === 'checkbox' ? inp.checked : inp.value);
      if (!res.ok) {
        /* вернуть в поле текущее рабочее значение, чтобы не оставлять мусор */
        if (f.type === 'checkbox') inp.checked = !!cfgGet(f.path);
        else inp.value = String(cfgGet(f.path));
        return;
      }
      cfgSet(f.path, res.value);
      if (f.type === 'number') inp.value = String(res.value);
      else if (f.type === 'checkbox') inp.checked = res.value;
      else inp.value = res.value;
    });
    saveSettings();
    if (onApply) onApply();
    if (close) settingsOverlay.classList.remove('open');
  }

  function saveSettings() {
    try {
      const data = {};
      for (const { f, inp } of settingsFields) {
        if (f.type === 'checkbox') data[f.path] = inp.checked;
        else if (f.type === 'text') data[f.path] = inp.value.trim();
        else {
          const v = parseFloat(inp.value);
          if (Number.isFinite(v)) data[f.path] = v;
        }
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) { /* localStorage может быть недоступен в WebView */ }
  }

  function restoreSettings() {
    let data = null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) data = JSON.parse(raw);
    } catch (e) { data = null; }
    if (!data || typeof data !== 'object') return false;
    let changed = false;
    for (const { f } of settingsFields) {
      if (!Object.prototype.hasOwnProperty.call(data, f.path)) continue;
      const cur = cfgGet(f.path);
      const raw = data[f.path];
      if (f.type === 'checkbox') {
        if (typeof raw === 'boolean') { cfgSet(f.path, raw); changed = true; }
      } else if (f.type === 'text') {
        if (typeof raw === 'string') { cfgSet(f.path, raw); changed = true; }
      } else {
        const v = parseFloat(raw);
        if (!Number.isFinite(v)) continue;
        let c = v;
        if (f.min != null && c < f.min) c = f.min;
        if (f.max != null && c > f.max) c = f.max;
        cfgSet(f.path, c); changed = true;
      }
    }
    return changed;
  }

  function resetSettings() {
    settingsFields.forEach(({ f, inp }) => {
      const v = defaultValues[f.path];
      if (f.type === 'checkbox') inp.checked = !!v;
      else inp.value = String(v);
    });
    applySettings({ close: false });
  }

  buildSettings();
  const restored = restoreSettings();
  loadSettings();
  if (restored && onApply) onApply();

  settingsBtn.addEventListener('click', () => {
    loadSettings();
    settingsOverlay.classList.add('open');
  });
  document.getElementById('settingsClose').addEventListener('click', () => settingsOverlay.classList.remove('open'));
  settingsOverlay.addEventListener('click', e => { if (e.target === settingsOverlay) settingsOverlay.classList.remove('open'); });
  document.getElementById('settingsApply').addEventListener('click', () => applySettings());
  document.getElementById('settingsReset').addEventListener('click', resetSettings);

  /* экспертные настройки */
  const expertBtn = document.getElementById('expertBtn');
  const expertWrap = document.getElementById('expertWrap');
  let expertOpen = false;
  expertWrap.style.display = 'none';
  expertBtn.addEventListener('click', () => {
    expertOpen = !expertOpen;
    expertWrap.style.display = expertOpen ? 'block' : 'none';
    expertBtn.classList.toggle('open', expertOpen);
  });
}
