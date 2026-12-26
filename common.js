// Shared by the Facebook and Kijiji content scripts: messaging, the copy bar, tick boxes, and the filling panel.
(() => {
  if (globalThis.__lh) return;
  const SITE = { kijiji: 'Kijiji', facebook: 'Facebook' };

  const call = async (type, extra = {}) => {
    const r = await chrome.runtime.sendMessage({ type, ...extra });
    if (!r?.ok) throw new Error(r?.error || 'No reply from ListHop');
    return r.value;
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function waitFor(fn, ms) {
    const until = Date.now() + ms;
    for (;;) { const v = fn(); if (v) return v; if (Date.now() > until) return null; await sleep(250); }
  }
  function overlay(css, html) {
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:2147483000';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${css}</style>${html}`;
    document.documentElement.append(host);
    return { host, root };
  }

  // ---------- copying from a site ----------
  // opts: to, itemId() -> summary|null, isList(), cards() -> [{box, listing}], empty text
  function copyBar(opts) {
    const picked = new Map();
    let sending = false, stale = false;
    const { host, root } = overlay(`
      .bar{display:flex;gap:8px;align-items:center;font:600 14px/1 system-ui,sans-serif;background:#1f1b3a;color:#fff;padding:10px 10px 10px 16px;border-radius:12px;box-shadow:0 6px 24px #0005}
      button{font:inherit;border:0;border-radius:8px;padding:11px 14px;cursor:pointer;background:#fff;color:#1f1b3a}
      button.quiet{background:#ffffff1f;color:#fff} button:disabled{opacity:.45;cursor:default}
      button:focus-visible{outline:3px solid #8fd6a5;outline-offset:2px}`,
    `<div class="bar" role="region" aria-label="ListHop"><span id="msg" aria-live="polite"></span>
      <button class="quiet" id="all">Select all</button><button id="go"></button></div>`);
    host.style.display = 'none';
    const $ = (id) => root.getElementById(id);
    const boxes = () => [...document.querySelectorAll('input[data-listhop]')];
    $('go').textContent = `Copy to ${SITE[opts.to]}`;
    $('go').onclick = async () => {
      const one = opts.item();
      sending = true;
      try {
        await call('enqueue', { items: (one ? [one] : [...picked.values()]).map((i) => ({ ...i, to: opts.to })) });
        picked.clear();
      } catch {
        stale = true;
        $('msg').textContent = 'ListHop was updated. Reload this page.';
      }
      sending = false;
      tick();
    };
    $('all').onclick = () => {
      const on = boxes().some((b) => !b.checked);
      boxes().forEach((b) => { if (b.checked !== on) b.click(); });
    };
    function addBox({ box, listing }) {
      if (getComputedStyle(box).position === 'static') box.style.position = 'relative';
      const wrap = document.createElement('label');
      wrap.title = `Select for ${SITE[opts.to]}`;
      wrap.style.cssText = 'position:absolute;top:8px;left:8px;z-index:5;width:34px;height:34px;margin:0;display:grid;place-items:center;background:#fff;border-radius:8px;box-shadow:0 1px 6px #0006;cursor:pointer';
      const c = document.createElement('input');
      c.type = 'checkbox';
      c.dataset.listhop = listing.id;
      c.setAttribute('aria-label', `Select ${listing.title} for ${SITE[opts.to]}`);
      c.style.cssText = 'appearance:auto;opacity:1;position:static;width:20px;height:20px;margin:0;cursor:pointer;accent-color:#373373';
      c.checked = picked.has(listing.id);
      c.onchange = () => { c.checked ? picked.set(listing.id, listing) : picked.delete(listing.id); tick(); };
      wrap.onclick = (e) => e.stopPropagation();
      wrap.append(c);
      box.append(wrap);
    }
    function tick() {
      if (stale || sending) return;
      const one = opts.item(), list = !one && opts.isList();
      const panel = document.querySelector('[data-listhop-panel]');
      host.style.display = (one || list) && !panel ? 'block' : 'none';
      if (!one && !list) { picked.clear(); return; }
      $('all').style.display = 'none';
      if (one) { $('msg').textContent = opts.itemText; $('go').disabled = false; return; }
      opts.cards().forEach(addBox);
      const all = boxes();
      all.forEach((b) => { b.checked = picked.has(b.dataset.listhop); });
      const n = picked.size;
      $('msg').textContent = all.length ? (n ? `${n} selected` : 'Tick listings to copy') : opts.emptyText;
      $('all').style.display = all.length > 1 ? '' : 'none';
      $('all').textContent = all.every((b) => b.checked) ? 'Clear' : 'Select all';
      $('go').disabled = !n;
    }
    tick();
    setInterval(tick, 1000);
  }
  // Climb from an element to the largest box that still belongs to that one listing.
  function cardOf(el, others, stop) {
    const start = el.offsetHeight;
    while (el.parentElement && el.parentElement !== stop) {
      const p = el.parentElement;
      if (p.offsetHeight > start + 160 || others.some((o) => p.contains(o))) break;
      el = p;
    }
    return el;
  }

  // ---------- filling a site ----------
  function panel(job) {
    const { item } = job;
    const { host, root } = overlay(`
      section{width:300px;font:14px/1.45 system-ui,sans-serif;background:#fff;color:#1f1b3a;border:1px solid #cfcbe6;border-radius:12px;padding:16px;box-shadow:0 8px 30px #0003}
      h2{font-size:15px;margin:0 0 8px;overflow-wrap:anywhere} ul{list-style:none;margin:0 0 12px;padding:0}
      li{display:flex;gap:8px} li b{flex:none;width:16px} .bad{color:#a3301b} p{margin:0 0 12px}
      div{display:flex;flex-wrap:wrap;gap:8px} button{font:600 13px system-ui;border:1px solid #cfcbe6;background:#fff;color:#1f1b3a;border-radius:8px;padding:8px 11px;cursor:pointer}
      button.main{background:#373373;border-color:#373373;color:#fff} button:focus-visible{outline:3px solid #2e9e5b;outline-offset:2px}`,
    '<section role="region" aria-label="ListHop"><h2></h2><ul></ul><p aria-live="polite"></p><div></div></section>');
    host.dataset.listhopPanel = '';
    const [h2, ul, p, actions] = ['h2', 'ul', 'p', 'div'].map((s) => root.querySelector(s));
    h2.textContent = item.edit.title;
    const say = (t) => { p.textContent = t; };
    const clear = () => { ul.replaceChildren(); actions.replaceChildren(); say(''); };
    const line = (label, ok, note = '') => {
      let li = [...ul.children].find((x) => x.dataset.k === label);
      if (!li) { li = document.createElement('li'); li.dataset.k = label; li.append(document.createElement('b'), document.createElement('span')); ul.append(li); }
      li.className = ok === false ? 'bad' : '';
      li.firstChild.textContent = ok === null ? '…' : ok ? '✓' : '!';
      li.lastChild.textContent = note ? `${label}: ${note}` : label;
    };
    const button = (text, fn, main) => {
      const b = document.createElement('button');
      b.textContent = text; if (main) b.className = 'main';
      b.onclick = () => Promise.resolve(fn()).catch((e) => say(e.message));
      actions.append(b); return b;
    };
    const next = async (skip) => {
      globalThis.__lhLeaving = true;      // you chose to move on: no "Leave site?" (see leave.js)
      const r = await call('next', { skip });
      if (r.done) { clear(); say('That was the last one ready to go.'); button('Open queue', () => call('openQueue'), true); }
    };
    const stop = async () => { await call('stop'); host.remove(); };
    async function posted() {
      await call('posted');
      globalThis.__lhLeaving = true;
      const left = (await call('job', { site: item.to || 'kijiji' }))?.remaining || 0;
      clear();
      line(`Submitted to ${SITE[item.to || 'kijiji']}`, true);
      if (!left) { say('All done. Nothing left in the queue that is ready.'); button('Open queue', () => call('openQueue'), true); return; }
      let s = 8, timer;
      const show = () => say(`${left} left. Next one opens in ${s}s.`);
      show();
      button('Next now', () => { clearInterval(timer); return next(false); }, true);
      const hold = button('Wait', () => { clearInterval(timer); hold.remove(); say(`${left} left. Press Next now when you are ready.`); });
      timer = setInterval(() => { s -= 1; if (s > 0) show(); else { clearInterval(timer); next(false).catch((e) => say(e.message)); } }, 1000);
    }
    return { host, say, clear, line, button, next, stop, posted };
  }

  function setValue(el, value) {
    const proto = { INPUT: HTMLInputElement, TEXTAREA: HTMLTextAreaElement, SELECT: HTMLSelectElement }[el.tagName].prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    for (const t of ['input', 'change', 'blur']) el.dispatchEvent(new Event(t, { bubbles: true }));
  }
  // Fill a text box and check it took. `same` compares what the page now shows with what was asked for.
  async function fillText(ui, label, el, value, same = (a, b) => a === b) {
    if (!el) return ui.line(label, false, 'field not found, fill it in by hand');
    setValue(el, value);
    await sleep(400);
    if (!same(el.value, value)) { setValue(el, value); await sleep(150); } // the page may still have been starting up
    const ok = same(el.value, value);
    ui.line(label, ok, ok ? '' : 'did not stick, please check');
  }

  const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/bmp': 'bmp' };
  async function toFile(url, n) {
    const { type, base64 } = await call('image', { url });
    let blob = new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: type.split(';')[0] });
    if (!TYPES[blob.type]) {              // e.g. WebP, which Kijiji does not take
      const bmp = await createImageBitmap(blob);
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      c.getContext('2d').drawImage(bmp, 0, 0);
      blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
    }
    return new File([blob], `photo-${n + 1}.${TYPES[blob.type]}`, { type: blob.type });
  }
  // opts: input() -> file input, shown() -> number of photos on the form
  async function fillPhotos(ui, item, opts) {
    const urls = (item.listing.photos || []).slice(0, 10);
    if (!urls.length) return ui.line('Photos', false, 'the original has none');
    if (opts.shown()) return ui.line('Photos', true, 'already there, left as is');
    ui.line('Photos', null, 'downloading');
    const files = (await Promise.allSettled(urls.map(toFile))).filter((r) => r.status === 'fulfilled').map((r) => r.value);
    const input = await waitFor(opts.input, 10000);
    if (!files.length || !input) return ui.line('Photos', false, files.length ? 'upload box not found, add them by hand' : 'download failed, copy the listing again');
    const dt = new DataTransfer();
    files.forEach((f) => dt.items.add(f));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    ui.line('Photos', null, `uploading ${files.length}`);
    await waitFor(() => opts.shown() >= files.length, 60000);
    const n = opts.shown();
    ui.line('Photos', n === urls.length, n === urls.length ? `${n} added` : `${n} of ${urls.length} showing, please check`);
  }

  globalThis.__lh = { call, sleep, waitFor, copyBar, cardOf, panel, setValue, fillText, fillPhotos };
})();
