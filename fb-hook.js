// Runs in the page. Reads (never changes) listing IDs from replies Facebook already requested,
// because listings loaded by scrolling are not in the page's HTML.
(() => {
  const TAG = 'listhop';
  const seen = new Map();
  const send = () => window.postMessage({ source: TAG, kind: 'listings', items: [...seen.values()] }, location.origin);

  const realSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (...args) {
    this.addEventListener('load', () => {
      try {
        if (this.responseType && this.responseType !== 'text') return;
        if (!String(this.responseURL).includes('/api/graphql')) return;
        const text = this.responseText;
        if (!text.includes('marketplace_listing_title')) return;
        for (const json of __listhop.parseStream(text)) {
          for (const s of __listhop.summaries(json)) seen.set(s.id, { ...seen.get(s.id), ...s });
        }
        send();
      } catch { /* never interfere with the page */ }
    });
    return realSend.apply(this, args);
  };

  window.addEventListener('message', (e) => {
    if (e.source === window && e.data?.source === TAG && e.data.kind === 'request' && seen.size) send();
  });
})();
