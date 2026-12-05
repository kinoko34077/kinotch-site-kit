// Public deployment smoke check. No auth tokens or writing to external services.
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { shareImageUrl, assertPngSize, validateConfig } from '../../../packages/features/app-icons.mjs';
const base = process.env.SITE_URL;
if (!base || !/^https:\/\//.test(base)) throw new Error('SITE_URL must be an HTTPS deployment URL');
const root = new URL(base.endsWith('/') ? base : base + '/');
const expected = '/kinotch-site-kit/';
assert.equal(root.pathname, expected, 'Unexpected Pages base path');
const config = JSON.parse(await readFile(new URL('../app-icons.json', import.meta.url),'utf8'));
const apps = validateConfig(config);
assert.equal(root.href, config.publicBaseUrl, 'Published share image base must match the actual deployment');
const paths = ['', 'react.html'];
function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
async function retry(url, attempts = 16) {
  let last = null;
  for (let i = 0; i < attempts; i++) {
    try {
      const result = await fetch(url, { headers: { 'User-Agent': 'SiteKit-Pages-Smoke/1.0' }, redirect: 'follow' });
      if (!result.ok) throw new Error('HTTP ' + result.status);
      return result;
    } catch (err) {
      last = err;
      if (i < attempts - 1) await sleep(5000);
    }
  }
  throw new Error('Published URL could not be verified: ' + url + ' -> ' + last?.message);
}
for (const path of paths) {
  const pageURL = new URL(path, root);
  const response = await retry(pageURL);
  const html = await response.text();
  assert.match(html, /<html lang="ja">/);
  assert.match(html, /Site Kit.*(?:Vanilla JS|React)/);
  const assetLinks = [];
  for (const m of html.matchAll(/<(?:script|link)\b[^>]+(?:src|href)="([^"]+)"[^>]*>/g)) {
    const original = m[1];
    if (/^(?:https?:)?\/\//.test(original)) throw new Error('External asset in public HTML: ' + original);
    const assetURL = new URL(original, pageURL);
    assert.equal(assetURL.origin, root.origin);
    assert.ok(assetURL.pathname.startsWith(root.pathname), 'Asset escapes repository path: ' + assetURL.href);
    assetLinks.push(assetURL);
  }
  assert.ok(assetLinks.some(x => x.pathname.includes('/assets/') && x.pathname.endsWith('.js')), 'No built JS asset in ' + path);
  assert.ok(assetLinks.some(x => x.pathname.includes('/assets/') && x.pathname.endsWith('.css')), 'No built CSS asset in ' + path);
  for (const asset of assetLinks) {
    const res = await retry(asset, 4);
    const text = await res.text();
    assert.ok(text.length > 20, 'Empty asset ' + asset);
  }
  const app = apps.find(a => a.entry === (path || 'index.html'));
  assert.ok(app, 'Missing icon configuration for ' + path);
  const share = shareImageUrl(app, config.publicBaseUrl);
  assert.deepEqual([...html.matchAll(/<meta property="og:image" content="([^"]+)">/g)].map(m=>m[1]), [share]);
  const preview = await retry(share,4);
  assert.equal(preview.url,share,'Share image must resolve to its declared public URL');
  assert.equal(preview.headers.get('content-type')?.split(';')[0],'image/png');
  assertPngSize(Buffer.from(await preview.arrayBuffer()),512);
  console.log('PUBLIC PASS', response.status, pageURL.href, 'local_assets=', assetLinks.length, 'share_image=', share);
}

const fallback = await retry(new URL('404.html', root), 4);
const fallbackHtml = await fallback.text();
assert.match(fallbackHtml, /ページが見つかりません/);
assert.match(fallbackHtml, /noindex, nofollow/);
const missing = await fetch(new URL('__site_kit_missing_route__', root), { redirect: 'follow' });
assert.equal(missing.status, 404, 'Unknown route must have real 404 status');
assert.match(await missing.text(), /ページが見つかりません/, 'Unknown route should use site-owned 404 page');
console.log('PUBLIC PASS custom 404 status',missing.status);
