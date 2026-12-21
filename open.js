'use strict';
(async () => {
  const entry = document.currentScript.dataset.entry;
  const fragment = location.hash;
  const [heading, note, russian, retry] = document.querySelectorAll('main h1, main p, main small, main button');
  const message = (title, zh, ru, allowRetry = false) => {
    heading.textContent = title;
    note.textContent = zh;
    russian.textContent = ru;
    retry.hidden = !allowRetry;
  };
  retry.onclick = () => location.reload();
  function checkLink() {
    if (location.hash === fragment) return;
    document.body.replaceChildren();
    location.reload();
  }
  window.addEventListener('hashchange', checkLink);
  window.addEventListener('pageshow', checkLink);
  const form = document.querySelector('main form');
  form.onsubmit = event => {
    event.preventDefault();
    const field = form.querySelector('input');
    const match = field.value.trim().match(/(?:^|#)v1\.([A-Za-z0-9_-]{43})(?=$|[?&\s])/);
    field.value = '';
    if (!match) return invalid();
    const next = '#v1.' + match[1];
    if (next === location.hash) location.reload();
    else location.replace(next);
  };
  const invalid = () => { form.hidden = false; message('专属链接无效', '请检查链接是否完整，或向分享人索取新链接。', 'Проверьте ссылку или запросите новую у отправителя.'); };
  if (!fragment) { form.hidden = false; return; }
  if (!/^#v1\.[\w-]{43}$/.test(fragment)) return invalid();
  if (!window.crypto?.subtle) {
    message('请在浏览器中打开', '请复制完整链接，使用新版 Safari 或 Chrome 打开。', 'Откройте полную ссылку в обновлённом Safari или Chrome.');
    return;
  }
  message('正在打开…', '', 'Загрузка…');
  try {
    const raw = atob(fragment.slice(4).replace(/-/g, '+').replace(/_/g, '/') + '=');
    if (btoa(raw).replace(/\+/g, '-').replace(/\//g, '_').slice(0,43) !== fragment.slice(4)) return invalid();
    const key = await crypto.subtle.importKey('raw', Uint8Array.from(raw, c => c.charCodeAt(0)), 'AES-GCM', false, ['decrypt']);
    async function read(name, file) {
      if (!/^[a-f0-9]{32}\.bin$/.test(file)) throw Error('Invalid asset');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 35000);
      try {
        const response = await fetch('./files/' + file, {
          signal: controller.signal,
          credentials: 'same-origin', mode: 'same-origin', referrerPolicy: 'no-referrer', redirect: 'error'
        });
        if (!response.ok) throw Error('File unavailable');
        const packed = new Uint8Array(await response.arrayBuffer());
        return crypto.subtle.decrypt({
          name: 'AES-GCM', iv: packed.subarray(0,12),
          additionalData: new TextEncoder().encode(name)
        }, key, packed.subarray(12));
      } finally { clearTimeout(timeout); }
    }
    const payload = JSON.parse(new TextDecoder().decode(await read('studio', entry)));
    if (location.hash !== fragment) return;
    const {files, media, swatches} = payload;
    const html = new DOMParser().parseFromString(files['index.html'], 'text/html');
    // Load only the authenticated, bundled code and styles. The share key stays in the fragment.
    for (const tag of html.querySelectorAll('link[rel="stylesheet"]')) {
      const style = html.createElement('style');
      style.textContent = files[tag.getAttribute('href').slice(2)];
      tag.replaceWith(style);
    }
    const scripts = [...html.querySelectorAll('script[src]')].map(tag => {
      const code = files[tag.getAttribute('src').slice(2)];
      tag.remove();
      return code;
    });
    window.localAssets = swatches;
    window.readStudioAsset = async name => new Blob([await read(name, media[name])], {type: 'image/webp'});
    document.head.replaceChildren(...html.head.childNodes);
    document.body.replaceChildren(...html.body.childNodes);
    for (const code of scripts) {
      const script = document.createElement('script');
      script.textContent = code;
      document.body.append(script);
    }
  } catch (error) {
    if (error.name === 'OperationError') invalid();
    else message('暂时无法打开', '请检查网络后重试。', 'Проверьте соединение и попробуйте ещё раз.', true);
  }
})();
