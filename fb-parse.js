// Pure helpers for reading listing data out of Facebook's page JSON.
(() => {
  if (globalThis.__listhop) return;

  function walk(node, visit) {
    const stack = [node];
    while (stack.length) {
      const o = stack.pop();
      if (!o || typeof o !== 'object') continue;
      if (!Array.isArray(o)) visit(o);
      for (const k in o) if (o[k] && typeof o[k] === 'object') stack.push(o[k]);
    }
  }

  const fileName = (url) => {
    try { return new URL(url).pathname.split('/').pop(); } catch { return ''; }
  };

  // Every listing mentioned in a JSON tree: enough to match cards on screen to IDs.
  function summaries(json) {
    const out = [];
    walk(json, (o) => {
      if (typeof o.marketplace_listing_title !== 'string' || !/^\d+$/.test(o.id || '')) return;
      out.push({
        id: o.id,
        title: o.marketplace_listing_title,
        price: o.listing_price?.formatted_amount || o.formatted_price?.text || '',
        thumb: o.primary_listing_photo?.image?.uri || ''
      });
    });
    return out;
  }

  // Full details of one listing. Facebook splits them over several objects with the same ID.
  function details(roots, id) {
    const m = {};
    for (const root of roots) {
      walk(root, (o) => {
        if (o.id !== id) return;
        if (o.marketplace_listing_title) m.title = o.marketplace_listing_title;
        if (typeof o.redacted_description?.text === 'string') m.description = o.redacted_description.text;
        if (o.listing_price?.amount != null) m.amount = Number(o.listing_price.amount);
        if (Array.isArray(o.listing_photos)) {
          const urls = o.listing_photos.map((p) => p?.image?.uri).filter(Boolean);
          if (urls.length >= (m.photos?.length || 0)) m.photos = urls;
        }
        if (Array.isArray(o.attribute_data)) {
          m.condition = o.attribute_data.find((a) => a.attribute_name === 'Condition')?.value || '';
        }
        if (o.marketplace_listing_category_id) m.fbCategory = String(o.marketplace_listing_category_id);
        if (typeof o.is_viewer_seller === 'boolean') m.isOwner = o.is_viewer_seller;
      });
    }
    return m;
  }

  // Facebook streams GraphQL replies as one JSON document per line.
  function parseStream(text) {
    const out = [];
    for (const line of text.replace(/^for\s*\(;;\);/, '').split('\n')) {
      if (!line.includes('marketplace_listing_title')) continue;
      try { out.push(JSON.parse(line)); } catch { /* partial line */ }
    }
    return out;
  }

  globalThis.__listhop = { summaries, details, parseStream, fileName };
})();
