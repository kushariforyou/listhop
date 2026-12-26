(async () => {
  const call = async (type, extra = {}) => {
    const r = await chrome.runtime.sendMessage({ type, ...extra });
    if (!r?.ok) throw new Error(r?.error || 'No reply from ListHop');
    return r.value;
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const q = (s) => document.querySelector(s);
  async function waitFor(fn, ms) {
    const until = Date.now() + ms;
    for (;;) { const v = fn(); if (v) return v; if (Date.now() > until) return null; await sleep(250); }
  }

  const job = await call('job').catch(() => null);
  if (!job) return;                       // an ordinary Kijiji tab: leave it alone
  const { item } = job;
  const onForm = await waitFor(() => q('#postad-title'), /p-post-ad/.test(location.pathname) ? 15000 : 500);

  // ---------- panel ----------
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:2147483000';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
    section{width:300px;font:14px/1.45 system-ui,sans-serif;background:#fff;color:#1f1b3a;border:1px solid #cfcbe6;border-radius:12px;padding:16px;box-shadow:0 8px 30px #0003}
    h2{font-size:15px;margin:0 0 8px;overflow-wrap:anywhere} ul{list-style:none;margin:0 0 12px;padding:0}
    li{display:flex;gap:8px} li b{flex:none;width:16px} .bad{color:#a3301b} p{margin:0 0 12px}
    div{display:flex;flex-wrap:wrap;gap:8px} button{font:600 13px system-ui;border:1px solid #cfcbe6;background:#fff;color:#1f1b3a;border-radius:8px;padding:8px 11px;cursor:pointer}
    button.main{background:#373373;border-color:#373373;color:#fff} button:focus-visible{outline:3px solid #2e9e5b;outline-offset:2px}
  </style><section role="region" aria-label="ListHop"><h2></h2><ul></ul><p aria-live="polite"></p><div></div></section>`;
  const [h2, ul, p, actions] = ['h2', 'ul', 'p', 'div'].map((s) => root.querySelector(s));
  document.documentElement.append(host);
  h2.textContent = item.edit.title;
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
    b.onclick = () => Promise.resolve(fn()).catch((e) => { p.textContent = e.message; });
    actions.append(b); return b;
  };
  const goNext = async (skip) => {
    const r = await call('next', { skip });
    if (r.done) { p.textContent = 'That was the last one ready to go.'; actions.replaceChildren(); button('Open queue', () => call('openQueue'), true); }
  };

  // ---------- after posting ----------
  if (!onForm) {
    const between = /p-select-category|login|register/i.test(location.pathname);
    if (!between && job.state === 'submitted') await call('posted');
    else if (job.state !== 'posted' || between) {
      p.textContent = between ? 'Finish this step and ListHop will carry on when the ad form opens.' : 'This tab is waiting to fill an ad.';
      button('Reopen the form', () => { location.href = `/p-post-ad.html?categoryId=${item.edit.categoryId}`; }, true);
      button('Stop', async () => { await call('stop'); host.remove(); });
      return;
    }
    line('Submitted to Kijiji', true);
    if (!job.remaining) { p.textContent = 'All done. Nothing left in the queue that is ready.'; button('Open queue', () => call('openQueue'), true); return; }
    let left = 8, timer;
    const show = () => { p.textContent = `${job.remaining} left. Next one opens in ${left}s.`; };
    show();
    button('Next now', () => { clearInterval(timer); return goNext(false); }, true);
    const hold = button('Wait', () => { clearInterval(timer); hold.remove(); p.textContent = `${job.remaining} left. Press Next when you are ready.`; });
    timer = setInterval(() => { left -= 1; if (left > 0) show(); else { clearInterval(timer); goNext(false).catch((e) => { p.textContent = e.message; }); } }, 1000);
    return;
  }

  // ---------- filling ----------
  function setValue(el, value) {
    const proto = { INPUT: HTMLInputElement, TEXTAREA: HTMLTextAreaElement, SELECT: HTMLSelectElement }[el.tagName].prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    for (const t of ['input', 'change', 'blur']) el.dispatchEvent(new Event(t, { bubbles: true }));
  }
  async function text(label, sel, value) {
    const el = q(sel);
    if (!el) return line(label, false, 'field not found, fill it in by hand');
    setValue(el, value);
    await sleep(400);
    if (el.value !== value) setValue(el, value); // the page may still have been starting up
    await sleep(50);
    line(label, el.value === value, el.value === value ? '' : 'did not stick, please check');
  }
  function condition() {
    const want = item.edit.condition;
    const sel = q('#condition_s');
    if (!want || !sel) return;
    const ok = [...sel.options].some((o) => o.value === want);
    if (ok) setValue(sel, want);
    line('Condition', ok, ok ? '' : 'pick it by hand');
  }
  async function price() {
    const radio = q(`input[name="postAdForm.priceType"][value="${item.edit.priceType}"]`);
    if (!radio) return line('Price', !q('#PriceAmount'), 'this category has no such price option');
    if (!radio.checked) radio.click();
    if (item.edit.priceType === 'FIXED') return text('Price', '#PriceAmount', String(item.edit.price));
    line('Price', radio.checked);
  }
  const shown = () => document.querySelectorAll('#MediaUploadedImages > li:not(.pic-placeholder)').length;
  const OK_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/bmp': 'bmp' };
  async function toFile(url, n) {
    const { type, base64 } = await call('image', { url });
    let blob = new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: type.split(';')[0] });
    if (!OK_TYPES[blob.type]) {           // e.g. WebP, which Kijiji does not take
      const bmp = await createImageBitmap(blob);
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      c.getContext('2d').drawImage(bmp, 0, 0);
      blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
    }
    return new File([blob], `photo-${n + 1}.${OK_TYPES[blob.type]}`, { type: blob.type });
  }
  async function photos() {
    const urls = (item.listing.photos || []).slice(0, 10);
    if (!urls.length) return line('Photos', false, 'none found on Facebook');
    if (shown()) return line('Photos', true, 'already there, left as is');
    line('Photos', null, 'downloading');
    const got = await Promise.allSettled(urls.map(toFile));
    const files = got.filter((r) => r.status === 'fulfilled').map((r) => r.value);
    const input = await waitFor(() => q('#MediaImageUpload input[type="file"]') || q('input[type="file"][accept*="image"]'), 10000);
    if (!files.length || !input) return line('Photos', false, files.length ? 'upload box not found, add them by hand' : 'download failed, copy the listing again from Facebook');
    const dt = new DataTransfer();
    files.forEach((f) => dt.items.add(f));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    line('Photos', null, `uploading ${files.length}`);
    await waitFor(() => shown() >= files.length, 60000);
    const n = shown();
    line('Photos', n === urls.length, n === urls.length ? `${n} added` : `${n} of ${urls.length} showing, please check`);
  }
  let busy = false;
  async function fill() {
    if (busy) return;
    busy = true;
    try {
      p.textContent = 'Filling the form…';
      await text('Title', '#postad-title', item.edit.title.trim().slice(0, 64));
      await text('Description', '#pstad-descrptn', item.edit.description);
      condition();
      await price();
      await photos();
      p.textContent = 'Check the location and details, then click Kijiji’s “Post Your Ad” button yourself.';
    } finally { busy = false; }
  }

  // Watch for your click on Post, so the queue knows to move on. ListHop never clicks it.
  const form = q('#postad-title').form;
  const submitted = () => { call('setState', { state: 'submitted' }).catch(() => {}); };
  form?.addEventListener('submit', submitted, true);
  form?.addEventListener('click', (e) => { if (e.target.closest?.('button[type="submit"]')) submitted(); }, true);
  if (job.state !== 'filling') await call('setState', { state: 'filling' });

  button('Fill again', fill);
  button('Skip this one', () => goNext(true));
  button('Stop', async () => { await call('stop'); host.remove(); });

  if (q('#postad-title').value.trim()) {
    p.textContent = 'Kijiji kept what was already in the form, so ListHop left it alone. Check for error messages above.';
  } else {
    if (document.readyState !== 'complete') await new Promise((r) => addEventListener('load', r, { once: true }));
    await fill();
  }
})();
