// Reads Marketplace listings, and adds the Copy button to listings and tick boxes to your selling page.
(() => {
  const TAG = 'listhop';
  const known = new Map();      // listing ID -> summary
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

  // Find the listing cards on screen and work out which ID each one is.
  function cards() {
    const main = document.querySelector('[role="main"]') || document.body;
    const out = [];
    const used = new Set([...main.querySelectorAll('input[data-listhop]')].map((b) => b.dataset.listhop));
    const buttons = [...main.querySelectorAll('[role="button"][aria-label], a[role="link"][aria-label]')];
    const list = [...known.values()];
    const titled = buttons.filter((b) => list.some((l) => l.title && b.getAttribute('aria-label').startsWith(l.title)));
    for (const b of titled) {
      const box = __lh.cardOf(b, titled.filter((o) => o !== b && !b.contains(o) && !o.contains(b)), main);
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
  __lh.copyBar({
    to: 'kijiji',
    itemText: 'This listing',
    emptyText: 'Looking for your listings…',
    item: () => { const id = location.pathname.match(ITEM)?.[1]; return id && (known.get(id) || { id, title: '', thumb: '' }); },
    isList: () => SELLING.test(location.pathname),
    cards: () => { readEmbedded(); return cards(); }
  });
  window.postMessage({ source: TAG, kind: 'request' }, location.origin);
})();
