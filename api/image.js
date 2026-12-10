// Real photos first: Wikimedia Commons, then Brave image search as backup
const { guard } = require('./_lib');

async function wikimedia(q) {
  const url = 'https://commons.wikimedia.org/w/api.php?action=query&format=json' +
    '&generator=search&gsrnamespace=6&gsrlimit=8&prop=imageinfo&iiprop=url|mime|extmetadata&iiextmetadatafilter=Artist|LicenseShortName' +
    '&iiurlwidth=900&gsrsearch=' + encodeURIComponent(q);
  const r = await fetch(url, { headers: { 'User-Agent': 'NuSparkLearnWow-TravelAgent/1.0 (nusparklearnwow.com)' } });
  if (!r.ok) return null;
  const data = await r.json();
  const pages = Object.values((data.query && data.query.pages) || {})
    .sort((a, b) => (a.index || 0) - (b.index || 0));
  for (const p of pages) {
    const info = p.imageinfo && p.imageinfo[0];
    if (!info) continue;
    if (!/image\/(jpeg|png|webp)/.test(info.mime || '')) continue;
    const artist = info.extmetadata && info.extmetadata.Artist
      ? String(info.extmetadata.Artist.value).replace(/<[^>]+>/g, '').trim().slice(0, 60)
      : '';
    const license = info.extmetadata && info.extmetadata.LicenseShortName
      ? String(info.extmetadata.LicenseShortName.value).replace(/<[^>]+>/g, '').trim()
      : '';
    return {
      url: info.thumburl || info.url,
      credit: (artist ? artist + ' / ' : '') + 'Wikimedia Commons' + (license ? ' (' + license + ')' : ''),
      page: info.descriptionurl || '',
      source: 'wikimedia'
    };
  }
  return null;
}

async function braveSearch(q) {
  if (!process.env.BRAVE_API_KEY) return null;
  const r = await braveImageFetch({
    method: 'POST',
    headers: { 'X-API-KEY': process.env.BRAVE_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ q, num: 5 })
  });
  if (!r.ok) return null;
  const data = await r.json();
  const img = (data.images || []).find(i => /^https:/.test(i.imageUrl || ''));
  return img ? { url: img.imageUrl, credit: img.source || img.domain || 'Web', page: img.link || '', source: 'web' } : null;
}

module.exports = async (req, res) => {
  if (!(await require("./_lwgate")(req, res, "the-travel-agent"))) return;
  if (!guard(req, res, 'image')) return;
  const q = String((req.query && req.query.q) || '').slice(0, 120);
  if (!q) return res.status(400).json({ error: 'Missing search' });
  try {
    const hit = (await wikimedia(q)) || (await braveSearch(q));
    // Brave web photos are never cached (their terms); free Wikimedia photos are
    res.setHeader('Cache-Control', hit && hit.source === 'web' ? 'no-store' : 's-maxage=604800, stale-while-revalidate');
    res.status(200).json(hit || { url: null });
  } catch (e) {
    res.status(200).json({ url: null });
  }
};


// ---------- Brave image search ----------
// Web photos come from Brave Image Search (needs BRAVE_API_KEY in this Vercel project). The answer is put in the
// same shape the code above already reads (images: imageUrl, thumbnailUrl, title, link, domain, source, imageWidth).
// Brave's terms don't allow storing these results, so web photos are never saved or cached.
async function braveImageFetch(opts) {
  const fake = (status, data) => ({ ok: status >= 200 && status < 300, status, json: async () => data, text: async () => JSON.stringify(data), clone() { return fake(status, data); } });
  let q = "", n = 20;
  try { const b = JSON.parse((opts && opts.body) || "{}"); q = String(b.q || ""); n = Math.min(Math.max(parseInt(b.num, 10) || 20, 1), 100); } catch (e) {}
  const key = String(process.env.BRAVE_API_KEY || "").trim();
  if (!key || !q) return fake(key ? 400 : 401, { images: [] });
  const r = await fetch("https://api.search.brave.com/res/v1/images/search?safesearch=strict&count=" + n + "&q=" + encodeURIComponent(q),
    { headers: { "Accept": "application/json", "X-Subscription-Token": key }, signal: (opts && opts.signal) || AbortSignal.timeout(8000) });
  if (!r.ok) return fake(r.status, { images: [] });
  const d = await r.json();
  const images = (d.results || []).map(x => {
    const p = x.properties || {}, t = x.thumbnail || {}; let domain = "";
    try { domain = new URL(x.url).hostname.replace(/^www\./, ""); } catch (e) {}
    return { imageUrl: p.url || "", thumbnailUrl: t.src || "", title: x.title || "", link: x.url || "", domain, source: x.source || domain,
      imageWidth: p.width || t.width || 0, imageHeight: p.height || t.height || 0 };
  });
  return fake(200, { images });
}
