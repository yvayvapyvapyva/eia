const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = __dirname;
const output = path.join(root, 'deploy-2files');
const scripts = [
    'config.js',
    'report.js',
    'access-gate.js',
    'pad-core.js',
    'mapEngine.js',
    'pdd.js',
    'padtext.js',
    'recplay.js',
    'saveState.js',
];
// Вьювер — отдельная страница для учеников: справочник ПДД (pdd.js,
// ~228 КБ) и запись/воспроизведение (recplay.js, ~95 КБ) ему не нужны.
// Остальные модули общие — они рисуют сцену и показывают районы.
const viewerScripts = ['viewer.js'].concat(scripts.filter(file => file !== 'pdd.js' && file !== 'recplay.js'));

// Файлы вьювера лежат в pad/viewer/, общие модули — в pad/.
function resolvedPath(file) {
    const candidates = [path.join(root, file), path.join(root, 'viewer', file)];
    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) return candidate;
    }
    throw new Error('Не найден файл: ' + file);
}


function minifyCss(source, file) {
    const strings = [];
    let css = source
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(["'])(?:\\.|(?!\1)[^\\])*\1/g, (match) => {
            strings.push(match);
            return `\u0000${strings.length - 1}\u0000`;
        })
        .replace(/\s+/g, ' ')
        .replace(/\s*([{};,])\s*/g, '$1')
        .replace(/:\s+/g, ':')
        .replace(/;}/g, '}')
        .trim()
        .replace(/\u0000(\d+)\u0000/g, (_, index) => strings[Number(index)]);
    let depth = 0;
    for (const char of css) {
        if (char === '{') depth += 1;
        if (char === '}') depth -= 1;
        if (depth < 0) throw new Error(`Unbalanced CSS braces in ${file}`);
    }
    if (depth !== 0) throw new Error(`Unbalanced CSS braces in ${file}`);
    return css;
}

function minifyJavaScript(source, file) {
    const result = spawnSync(
        'terser',
        ['--compress', '--mangle', '--format', 'comments=false'],
        { input: source, encoding: 'utf8' }
    );
    if (result.error) throw result.error;
    if (result.status !== 0) {
        throw new Error(`terser failed for ${file}: ${result.stderr}`);
    }
    return result.stdout;
}

fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(output, { recursive: true });

const version = fs.readFileSync(path.join(root, 'version.txt'), 'utf8').trim();
if (!version) throw new Error('version.txt пуст');

// Обход кэша Telegram WebView на GitHub Pages: version.txt проверяется
// без кэша, при смене версии страница перезагружается с ?v=...
// Существующие query-параметры и hash сохраняются.
const versionLoader = `(function(){try{
  window.__padVersionWillReload=false;
  window.__padVersionCheck=fetch('version.txt?ts='+Date.now(),{cache:'no-store'})
    .then(function(r){return r.ok?r.text():''})
    .then(function(tx){
      var v=String(tx||'').trim(); if(!v)return;
      var u=new URL(location.href);
      var cur=u.searchParams.get('v')||'';
      if(cur===v){try{localStorage.setItem('pad_ver',v)}catch(e){} return;}
      try{if(cur===''&&localStorage.getItem('pad_ver')===v)return;}catch(e){}
      window.__padVersionWillReload=true;
      u.searchParams.set('v',v);
      location.replace(u.href);
    }).catch(function(){});
}catch(e){}})();`;

for (const directory of ['pic', 'znaki']) {
    fs.cpSync(path.join(root, directory), path.join(output, directory), {
        recursive: true,
        filter: file => path.basename(file) !== '.DS_Store',
    });
}

for (const page of ['pad.html', 'viewer.html']) {
    // Вьювер — отдельная страница в pad/viewer/ со своей разметкой и
    // инициализацией, без редакторских панелей и справочника ПДД.
    const sourcePage = page === 'viewer.html' ? 'viewer/viewer.html' : 'pad.html';
    let html = fs.readFileSync(path.join(root, sourcePage), 'utf8');
    const pageScripts = page === 'viewer.html' ? viewerScripts : scripts;

    // Ставим проверку версии в самое начало <head>, до кода приложения.
    html = html.replace(/<head([^>]*)>/i, `<head$1><script>${versionLoader}</script>`);

    // Общий CSS (pad.css) встраиваем в обе страницы.
    const cssHref = page === 'viewer.html' ? '../pad.css' : 'pad.css';
    const cssPattern = new RegExp(
        `<link\\b[^>]*href=["']${cssHref.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\?[^"']*)?["'][^>]*>`,
        'i'
    );
    const css = minifyCss(fs.readFileSync(path.join(root, 'pad.css'), 'utf8'), 'pad.css');
    html = html.replace(cssPattern, () => `<style>${css}</style>`);

    for (const file of pageScripts) {
        const source = fs.readFileSync(resolvedPath(file), 'utf8');
        const minified = minifyJavaScript(source, file);
        const escaped = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const pattern = new RegExp(
            `<script\\b([^>]*src=["'][^"']*${escaped}(?:\\?[^"']*)?["'][^>]*)><\\/script\\s*>`,
            'i'
        );
        html = html.replace(pattern, () => `<script>${minified}</script>`);
    }

    html = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi, (tag, attributes, source) => {
        if (/\bsrc\s*=/i.test(attributes) || !source.trim()) return tag;
        return `<script${attributes}>${minifyJavaScript(source, `${page} inline script`)}</script>`;
    });
    fs.writeFileSync(path.join(output, page), html);
}

fs.writeFileSync(path.join(output, 'version.txt'), version);
// GitHub Pages: корень /pad/ должен открывать PAD, а не 404.
fs.copyFileSync(path.join(output, 'pad.html'), path.join(output, 'index.html'));

console.log(`Minified PAD deploy bundle created: ${output} (version ${version})`);
