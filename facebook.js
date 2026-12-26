(() => {
  const TAG = 'listhop';
  const known = new Map();      // listing ID -> summary
  const picked = new Map();     // listing ID -> summary
  const scripts = new WeakSet();
  const ITEM = /^\/marketplace\/(?:[^/]+\/)?item\/(\d+)/;
  const SELLING = /^\/marketplace\/(?:you|profile)\/selling/;

  // ---------- reading ----------
  const pageJson = () => [...document.querySelectorAll('script[type="application/json"]')]
    .filter((s) => s.textContent.includes('marketplace_listing_title') || s.textContent.includes('listing_photos'))
    .map((s) => { try { return JSON.parse(s.textContent); } catch { return null; } })
    .filter(Boolean);

  function readEmbedded() {
    for (const s of document.querySelectorAll('script[type="application/json"]')) {
      if (scripts.has(s)) continue;
      scripts.add(s);
      if (!s.textContent.includes('marketplace_listing_title')) continue;
      try { __listhop.summaries(JSON.parse(s.textContent)).forEach(remember); } catch { /* skip */ }
    }
  }
  function remember(s) {
    const old = known.get(s.id) || {};
    known.set(s.id, { id: s.id, title: s.title || old.title, price: s.price || old.price || '', thumb: s.thumb || old.thumb || '' });
  }
  window.addEventListener('message', (e) => {
    if (e.source !== window || e.data?.source !== TAG || e.data.kind !== 'listings') return;
    for (const s of e.data.items || []) if (/^\d+$/.test(s?.id) && typeof s.title === 'string') remember(s);
  });

  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg.type !== 'extract') return;
    (async () => {
      const until = Date.now() + 15000;
      let d = {};
      while (Date.now() < until) {
        d = __listhop.details(pageJson(), msg.id);
        if (d.title && d.photos && d.description !== undefined) break;
        if (document.querySelector('input[name="pass"]') && !d.title) return reply({ error: 'login' });
        await new Promise((r) => setTimeout(r, 400));
      }
      reply(d.title ? { listing: d } : { error: 'notfound' });
    })();
    return true;
  });

  // ---------- UI ----------
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;right:24px;bottom:24px;z-index:2147483000;display:none';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
    .bar{display:flex;gap:8px;align-items:center;font:600 14px/1 system-ui,sans-serif;background:#1f1b3a;color:#fff;
      padding:10px 10px 10px 16px;border-radius:12px;box-shadow:0 6px 24px #0005}
    button{font:inherit;border:0;border-radius:8px;padding:11px 14px;cursor:pointer;background:#fff;color:#1f1b3a}
    button.quiet{background:#ffffff1f;color:#fff}
    button:disabled{opacity:.45;cursor:default}
    button:focus-visible{outline:3px solid #8fd6a5;outline-offset:2px}
  </style><div class="bar" role="region" aria-label="ListHop">
    <span id="msg" aria-live="polite"></span>
    <button class="quiet" id="all">Select all</button><button id="go"></button></div>`;
  const $ = (id) => root.getElementById(id);
  document.documentElement.append(host);

  let sending = false;
  async function enqueue(items) {
    sending = true;
    try {
      await chrome.runtime.sendMessage({ type: 'enqueue', items });
      picked.clear();
    } catch {
      $('msg').textContent = 'ListHop was updated. Reload this page.';
      host.dataset.stale = '1';
    }
    sending = false;
    tick();
  }
  $('go').onclick = () => {
    const m = location.pathname.match(ITEM);
    if (m) enqueue([known.get(m[1]) || { id: m[1], title: '', thumb: '' }]);
    else enqueue([...picked.values()]);
  };
  $('all').onclick = () => {
    const boxes = [...document.querySelectorAll('input[data-listhop]')];
    const on = boxes.some((b) => !b.checked);
    boxes.forEach((b) => { if (b.checked !== on) b.click(); });
  };

  // Find the listing cards on screen and work out which ID each one is.
  function cards() {
    const main = document.querySelector('[role="main"]') || document.body;
    const out = [];
    const used = new Set([...main.querySelectorAll('input[data-listhop]')].map((b) => b.dataset.listhop));
    const buttons = [...main.querySelectorAll('[role="button"][aria-label], a[role="link"][aria-label]')];
    const list = [...known.values()];
    const titled = buttons.filter((b) => list.some((l) => l.title && b.getAttribute('aria-label').startsWith(l.title)));
    for (const b of titled) {
      const box = cardOf(b, titled, main);
      if (box.querySelector('input[data-listhop]')) continue;
      const label = b.getAttribute('aria-label');
      const files = [...box.querySelectorAll('img')].map((i) => __listhop.fileName(i.currentSrc || i.src)).filter(Boolean);
      const free = list.filter((l) => !used.has(l.id) && l.title && label.startsWith(l.title));
      const hit = free.find((l) => files.includes(__listhop.fileName(l.thumb)))
        || free.sort((x, y) => y.title.length - x.title.length)
          .find((l) => !l.price || label.replace(/\s/g, '').includes(l.price.replace(/\s/g, '')))
        || free[0];
      if (!hit) continue;
      used.add(hit.id);
      out.push({ box, listing: hit });
    }
    return out;
  }
  function cardOf(button, all, main) {
    let el = button;
    while (el.parentElement && el.parentElement !== main) {
      const p = el.parentElement;
      if (p.offsetHeight > button.offsetHeight + 160 || all.some((o) => o !== button && !button.contains(o) && !o.contains(button) && p.contains(o))) break;
      el = p;
    }
    return el;
  }
  function addBox({ box, listing }) {
    if (getComputedStyle(box).position === 'static') box.style.position = 'relative';
    const wrap = document.createElement('label');
    wrap.title = 'Select for Kijiji';
    wrap.style.cssText = 'position:absolute;top:8px;left:8px;z-index:5;width:34px;height:34px;display:grid;place-items:center;background:#fff;border-radius:8px;box-shadow:0 1px 6px #0006;cursor:pointer';
    const c = document.createElement('input');
    c.type = 'checkbox';
    c.dataset.listhop = listing.id;
    c.setAttribute('aria-label', `Select ${listing.title} for Kijiji`);
    c.style.cssText = 'width:20px;height:20px;margin:0;cursor:pointer;accent-color:#373373';
    c.checked = picked.has(listing.id);
    c.onchange = () => { c.checked ? picked.set(listing.id, listing) : picked.delete(listing.id); tick(); };
    wrap.onclick = (e) => e.stopPropagation();
    wrap.append(c);
    box.append(wrap);
  }

  function tick() {
    if (host.dataset.stale || sending) return;
    const item = location.pathname.match(ITEM);
    const selling = SELLING.test(location.pathname);
    host.style.display = item || selling ? 'block' : 'none';
    if (!item && !selling) { picked.clear(); return; }
    readEmbedded();
    if (item) {
      $('msg').textContent = 'This listing';
      $('all').style.display = 'none';
      $('go').textContent = 'Copy to Kijiji';
      $('go').disabled = false;
      return;
    }
    cards().forEach(addBox);
    const boxes = [...document.querySelectorAll('input[data-listhop]')];
    boxes.forEach((b) => { b.checked = picked.has(b.dataset.listhop); });
    const n = picked.size;
    $('msg').textContent = boxes.length ? (n ? `${n} selected` : 'Tick listings to copy') : 'Looking for your listings…';
    $('all').style.display = boxes.length > 1 ? '' : 'none';
    $('all').textContent = boxes.every((b) => b.checked) ? 'Clear' : 'Select all';
    $('go').textContent = 'Copy to Kijiji';
    $('go').disabled = !n;
  }
  window.postMessage({ source: TAG, kind: 'request' }, location.origin);
  tick();
  setInterval(tick, 1000);
})();
