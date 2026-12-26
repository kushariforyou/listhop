// Reads Kijiji ads, and adds the Copy button to ad pages and tick boxes to My Ads.
(() => {
  const adId = (href) => {
    try {
      const u = new URL(href, location.href);
      if (u.hostname !== 'www.kijiji.ca' || !u.pathname.startsWith('/v-')) return null;
      return u.pathname.match(/\/(\d{6,})\/?$/)?.[1] || (/^\d{6,}$/.test(u.searchParams.get('adId') || '') ? u.searchParams.get('adId') : null);
    } catch { return null; }
  };
  const cleanUrl = (href) => {
    const u = new URL(href, location.href);
    return u.origin + u.pathname + (u.pathname.endsWith('.html') ? `?adId=${adId(href)}` : '');
  };

  function readAd(id) {
    let state;
    try { state = JSON.parse(document.querySelector('#__NEXT_DATA__').textContent).props.pageProps.__APOLLO_STATE__; } catch { return null; }
    const ad = state && Object.entries(state).find(([k, v]) => k.endsWith(`:${id}`) && v?.title && Array.isArray(v.imageUrls))?.[1];
    if (!ad) return null;
    const condition = ad.attributes?.all?.find((a) => a.canonicalName === 'condition')?.canonicalValues?.[0] || '';
    return {
      title: ad.title,
      description: (ad.description || '').replace(/\r\n?/g, '\n'),
      amount: ad.price?.type === 'GIVE_AWAY' ? 0 : ad.price?.amount > 0 ? ad.price.amount / 100 : null, // Kijiji stores cents
      photos: ad.imageUrls.map((s) => { const u = new URL(s); if (u.searchParams.has('rule')) u.searchParams.set('rule', 'kijijica-1600-jpg'); return u.href; }),
      condition,
      kijijiCategory: String(ad.categoryId || '')
    };
  }
  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg.type !== 'extract') return;
    __lh.waitFor(() => readAd(msg.id), 12000).then((l) => reply(l ? { listing: l } : { error: 'notfound' }));
    return true;
  });

  const heading = () => document.querySelector('h1')?.innerText.trim() || document.title;
  __lh.copyBar({
    to: 'facebook',
    itemText: 'This ad',
    emptyText: 'No ads found here',
    item: () => { const id = adId(location.href); return id && { id: `k${id}`, title: heading(), url: cleanUrl(location.href) }; },
    isList: () => location.pathname.startsWith('/m-my-ads'),
    cards() {
      const main = document.querySelector('main') || document.body;
      const links = [...main.querySelectorAll('a[href*="/v-"]')].map((a) => ({ a, id: adId(a.href) })).filter((l) => l.id && l.a.offsetHeight);
      const out = [], done = new Set();
      for (const { a, id } of links) {
        if (done.has(id)) continue;
        done.add(id);
        if (main.querySelector(`input[data-listhop="k${id}"]`)) continue;
        const mine = links.filter((l) => l.id === id).map((l) => l.a);
        const others = links.filter((l) => l.id !== id).map((l) => l.a);
        const title = mine.map((x) => x.innerText.trim()).find(Boolean) || mine.map((x) => x.querySelector('img')?.alt).find(Boolean) || 'Kijiji ad';
        const box = __lh.cardOf(a, others, main);
        out.push({ box, listing: { id: `k${id}`, title, url: cleanUrl(a.href), mine: true, thumb: box.querySelector('img')?.currentSrc || '' } });
      }
      return out;
    }
  });
})();
