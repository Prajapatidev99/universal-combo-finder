import test from 'node:test';
import assert from 'node:assert/strict';

const BASE = process.env.API_BASE || 'http://127.0.0.1:4000';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin-universal-combo';

async function req(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, opts);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-json response
  }
  return { status: res.status, headers: res.headers, text, json };
}

test('Security: HTTP security headers are present', async () => {
  const res = await req('/');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(res.headers.get('content-security-policy')?.includes("frame-ancestors 'none'"));
});

test('Security: SQL injection payloads on /api/search are safely parameterized', async () => {
  const payloads = [
    "' OR '1'='1",
    '"; DROP TABLE universal_combos; --',
    "Vivo Y12' UNION SELECT NULL,NULL--",
    '100%_test\\',
  ];
  for (const p of payloads) {
    const r = await req(`/api/search?q=${encodeURIComponent(p)}`);
    assert.equal(r.status, 200, `Unexpected status for payload ${p}: ${r.text}`);
    assert.ok(Array.isArray(r.json.mobileMatches));
    assert.ok(Array.isArray(r.json.comboMatches));
  }
  // Confirm table intact after injection attempts
  const health = await req('/api/health');
  assert.equal(health.status, 200);
  assert.ok(health.json.stats.totalCombosInDb >= 800);
});

test('Security: Input validation rejects oversized/invalid queries, bad IDs, and oversized corrections', async () => {
  const tooLong = await req(`/api/search?q=${'x'.repeat(105)}`);
  assert.equal(tooLong.status, 400);

  const ctrlChar = await req(`/api/search?q=${encodeURIComponent('abc\x01def')}`);
  assert.equal(ctrlChar.status, 400);

  const invalidCharsId = await req('/api/combos/bad$id');
  assert.equal(invalidCharsId.status, 400);

  const missingSlugId = await req('/api/combos/not-an-id');
  assert.equal(missingSlugId.status, 404);

  const longNote = await req('/api/corrections', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      correctionType: 'other',
      notes: 'a'.repeat(600),
    }),
  });
  assert.equal(longNote.status, 400);
});

test('Security: Admin endpoints reject missing, malformed, and forged Bearer tokens', async () => {
  const endpoints = [
    '/api/admin/combos',
    '/api/admin/brands',
    '/api/admin/duplicates',
    '/api/admin/export?format=csv',
  ];
  const badTokens = ['', 'Bearer invalid', 'Bearer a.b', 'Bearer eyJyb2xlIjoiYWRtaW4iLCJleHAiOjk5OTk5OTk5OTk5OTl9.forged'];

  for (const ep of endpoints) {
    for (const tok of badTokens) {
      const r = await req(ep, {
        headers: tok ? { Authorization: tok } : {},
      });
      assert.equal(r.status, 401, `Expected 401 on ${ep} with token "${tok}"`);
    }
  }
});

test('Security: Non-display parts are rejected on bulk import & invalid brand IDs rejected', async () => {
  const login = await req('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: ADMIN_PASSWORD }),
  });
  assert.equal(login.status, 200);
  const token = login.json.token;

  const nonDisplayCsv = [
    'combo_name,combo_code,brand_name,model_name,verification_status,source',
    'Samsung A12 Tempered Glass,TG-A12,Samsung,Samsung A12,unverified,test',
    'Vivo Y12 Battery,BAT-Y12,Vivo,Vivo Y12,unverified,test',
    'Redmi 9A OCA Glass,OCA-9A,Redmi,Redmi 9A,unverified,test',
    'Oppo A1k Charging Port,CC-A1K,Oppo,Oppo A1k,unverified,test',
    'Realme C11 Back Cover,BC-C11,Realme,Realme C11,unverified,test',
  ].join('\n');

  const imp = await req('/api/admin/import', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ format: 'csv', csvKind: 'flat', content: nonDisplayCsv }),
  });
  assert.equal(imp.status, 200);
  assert.equal(imp.json.summary.combosInserted, 0);
  assert.equal(imp.json.summary.rejectedNonDisplay, 5);

  const badBrandPut = await req('/api/admin/brands/abc', {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ brandName: 'Test' }),
  });
  assert.equal(badBrandPut.status, 400);

  const csvExp = await req('/api/admin/export?format=csv', {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(csvExp.status, 200);
  assert.ok(csvExp.text.includes('combo_code,combo_name,brand_name,model_name'));
});

test('SEO: robots.txt, sitemap.xml, favicon, manifest, and route meta tags', async () => {
  const robots = await req('/robots.txt');
  assert.equal(robots.status, 200);
  assert.ok(robots.text.includes('Disallow: /admin'));
  assert.ok(robots.text.includes('Sitemap:'));

  const sitemap = await req('/sitemap.xml');
  assert.equal(sitemap.status, 200);
  assert.ok(sitemap.headers.get('content-type')?.includes('application/xml'));
  assert.ok(sitemap.text.includes('/terms</loc>'));
  assert.ok(sitemap.text.includes('/brand/'));
  assert.ok(sitemap.text.includes('/combo/'));
  assert.ok(sitemap.text.includes('/model/'));

  const fav = await req('/favicon.svg');
  assert.equal(fav.status, 200);
  assert.ok(fav.text.includes('<svg'));

  const manifest = await req('/manifest.webmanifest');
  assert.equal(manifest.status, 200);

  const termsHtml = await req('/terms');
  assert.equal(termsHtml.status, 200);
  assert.ok(termsHtml.text.includes('Terms &amp; Conditions'));

  const adminHtml = await req('/admin');
  assert.equal(adminHtml.status, 200);
  assert.ok(adminHtml.text.includes('noindex, nofollow'));

  const comboHtml = await req('/combo/1');
  assert.equal(comboHtml.status, 200);
  assert.ok(comboHtml.text.includes('Universal Display Combo'));
  assert.ok(comboHtml.text.includes('<h1>'));
  assert.ok(comboHtml.text.includes('<ul><li>'));
  assert.ok(comboHtml.text.includes('"@type":"BreadcrumbList"'));
  assert.ok(comboHtml.text.includes('"@type":"FAQPage"'));

  const brandHtml = await req('/brand/samsung');
  assert.equal(brandHtml.status, 200);
  assert.ok(brandHtml.text.includes('<h1>Samsung Universal Display Combo List</h1>'));
  assert.ok(brandHtml.text.includes('"@type":"CollectionPage"'));

  const modelMatchRes = await req('/api/search?q=Vivo+Y12');
  assert.equal(modelMatchRes.status, 200);
  const sampleModel = modelMatchRes.json.mobileMatches[0];
  assert.ok(sampleModel?.mobileModelId);
  const modelSlug = `${sampleModel.modelName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}-${sampleModel.mobileModelId}`;

  const modelHtml = await req(`/model/${modelSlug}`);
  assert.equal(modelHtml.status, 200);
  assert.ok(modelHtml.text.includes('<h1>'));
  assert.ok(modelHtml.text.includes('Compatible Universal'));
  assert.ok(modelHtml.text.includes('"@type":"FAQPage"'));

  const homeHtml = await req('/');
  assert.equal(homeHtml.status, 200);
  assert.ok(homeHtml.text.includes('<h1>UNIVERSAL COMBO FINDER</h1>'));
  assert.ok(homeHtml.text.includes('href="/brand/'));

  const sw = await req('/sw.js');
  assert.equal(sw.status, 200);
  assert.ok(sw.text.includes('ucf-shell-v'));
  assert.ok(sw.text.includes('/api/combos/'));

  const pwaManifest = await req('/manifest.webmanifest');
  assert.equal(pwaManifest.status, 200);
  assert.ok(pwaManifest.text.includes('icon-192.png'));
  assert.ok(pwaManifest.text.includes('icon-512.png'));

  const ogImg = await req('/og-image.svg');
  assert.equal(ogImg.status, 200);
  assert.ok(ogImg.text.includes('<svg'));
});

test('Admin: Overlapping duplicate detection and transactional Combo Merge', async () => {
  const login = await req('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: ADMIN_PASSWORD }),
  });
  assert.equal(login.status, 200);
  const token = login.json.token;

  const dupRes = await req('/api/admin/duplicates', {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(dupRes.status, 200);
  assert.ok(Array.isArray(dupRes.json.overlappingCombos));

  const analyticsNoAuth = await req('/api/admin/analytics');
  assert.equal(analyticsNoAuth.status, 401);

  const analyticsRes = await req('/api/admin/analytics', {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(analyticsRes.status, 200);
  assert.ok(typeof analyticsRes.json.summary?.today?.searchRequests === 'number');
  assert.ok(typeof analyticsRes.json.serverCapacity?.pgPoolMax === 'number');
  assert.ok(Array.isArray(analyticsRes.json.topQueries));
  assert.ok(Array.isArray(analyticsRes.json.zeroResultQueries));
  assert.ok(Array.isArray(analyticsRes.json.daily));

  // Create two temporary combos, add a model to each, merge A -> B, verify, and clean up
  const cA = await req('/api/admin/combos', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ comboName: 'TMP MERGE A', comboCode: 'TMP_MERGE_A', verificationStatus: 'unverified' }),
  });
  assert.equal(cA.status, 201);
  const cB = await req('/api/admin/combos', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ comboName: 'TMP MERGE B', comboCode: 'TMP_MERGE_B', verificationStatus: 'unverified' }),
  });
  assert.equal(cB.status, 201);

  await req(`/api/admin/combos/${cA.json.id}/models`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ brandName: 'Vivo', modelName: 'Vivo TmpTest1' }),
  });
  await req(`/api/admin/combos/${cB.json.id}/models`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ brandName: 'Vivo', modelName: 'Vivo TmpTest2' }),
  });

  const merged = await req('/api/admin/combos/merge', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sourceComboId: cA.json.id, targetComboId: cB.json.id }),
  });
  assert.equal(merged.status, 200);
  assert.equal(merged.json.movedLinks, 1);

  const checkDeleted = await req(`/api/combos/${cA.json.id}`);
  assert.equal(checkDeleted.status, 404);

  const checkTarget = await req(`/api/combos/${cB.json.id}`);
  assert.equal(checkTarget.status, 200);
  assert.equal(checkTarget.json.totalCompatibleModels, 2);

  // Clean up temporary combo
  const del = await req(`/api/admin/combos/${cB.json.id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(del.status, 200);
});

test('Functional: Search accuracy across existing and PDF-merged models', async () => {
  const vivo = await req('/api/search?q=Vivo+Y12');
  assert.equal(vivo.status, 200);
  assert.ok(vivo.json.mobileMatches.length >= 1);
  assert.ok(vivo.json.mobileMatches[0].combos[0].totalCompatibleModels >= 10);

  for (const q of [
    'Samsung A12',
    'sam a12',
    'sam a730',
    'sma125',
    'mi 9a',
    'xiaomi 9a',
    'redmi 9a',
    'iPhone 16 Pro',
    'Nothing Phone 2a',
    'Vivo Y200 5G',
  ]) {
    const r = await req(`/api/search?q=${encodeURIComponent(q)}`);
    assert.equal(r.status, 200);
    assert.ok(
      r.json.mobileMatches.length > 0 || r.json.comboMatches.length > 0,
      `Expected search hit for ${q}`,
    );
  }

  // Verify Mi, Redmi, Xiaomi brand filters return results consistently
  for (const b of ['Mi', 'Redmi', 'Xiaomi', 'Redmi / Xiaomi (Mi)']) {
    const r = await req(`/api/search?brand=${encodeURIComponent(b)}`);
    assert.equal(r.status, 200);
    assert.ok(r.json.comboMatches.length > 0, `Expected combos for brand filter "${b}"`);
  }

  // Verify brand & model SEO API endpoints
  const brandApi = await req('/api/brands/samsung');
  assert.equal(brandApi.status, 200);
  assert.equal(brandApi.json.brandName, 'Samsung');
  assert.ok(Array.isArray(brandApi.json.comboMatches) && brandApi.json.comboMatches.length > 0);

  const missingBrandApi = await req('/api/brands/not-a-real-brand-xyz');
  assert.equal(missingBrandApi.status, 404);

  const modelApi = await req(`/api/models/${vivo.json.mobileMatches[0].mobileModelId}`);
  assert.equal(modelApi.status, 200);
  assert.equal(modelApi.json.mobileModelId, vivo.json.mobileMatches[0].mobileModelId);
  assert.ok(modelApi.json.combos.length >= 1);

  // Verify consumer model names appear before factory/chassis codes (e.g. Samsung A12 before SM-A125)
  const a12Res = await req('/api/search?q=a12');
  assert.equal(a12Res.status, 200);
  const a12Names = a12Res.json.mobileMatches.map((m) => m.modelName);
  const idxSamsungA12 = a12Names.indexOf('Samsung A12');
  const idxSmA125 = a12Names.indexOf('SM-A125');
  assert.ok(idxSamsungA12 !== -1 && idxSmA125 !== -1);
  assert.ok(idxSamsungA12 < idxSmA125, `Expected Samsung A12 before SM-A125 in ${a12Names.join(', ')}`);

  const samsungCombo = brandApi.json.comboMatches.find((c) =>
    c.compatibleModels.some((m) => m.modelName === 'Samsung A12') &&
    c.compatibleModels.some((m) => m.modelName === 'SM-A125'),
  );
  assert.ok(samsungCombo, 'Expected a Samsung combo containing both Samsung A12 and SM-A125');
  const comboModels = samsungCombo.compatibleModels.map((m) => m.modelName);
  assert.ok(
    comboModels.indexOf('Samsung A12') < comboModels.indexOf('SM-A125'),
    'Expected Samsung A12 before SM-A125 inside compatibleModels',
  );

  // Verify autocomplete suggestions, typo tolerance, removed bulk endpoint, and anti-extraction controls
  const suggestRes = await req('/api/suggest?q=note+9+pro');
  assert.equal(suggestRes.status, 200);
  assert.ok(Array.isArray(suggestRes.json.items) && suggestRes.json.items.length > 0);

  const typoRes = await req('/api/search?q=samgung+a12');
  assert.equal(typoRes.status, 200);
  assert.ok(typoRes.json.mobileMatches.length > 0 || typoRes.json.comboMatches.length > 0, 'Expected typo tolerance hit for samgung a12');
  assert.equal(typoRes.json.comboMatches[0]?.source ?? '', '', 'Public search response must scrub source provenance');

  const offlineRes = await req('/api/offline-index');
  assert.equal(offlineRes.status, 404, 'Bulk /api/offline-index endpoint must remain disabled');

  const curlBlocked = await req('/api/search?q=a12', {
    headers: { 'User-Agent': 'curl/8.0.0' },
  });
  assert.equal(curlBlocked.status, 403, 'Expected antiScrapeGuard to block automated curl requests');

  const pyBlocked = await req('/api/brands', {
    headers: { 'User-Agent': 'python-requests/2.31.0' },
  });
  assert.equal(pyBlocked.status, 403, 'Expected antiScrapeGuard to block python-requests scraper');

  const oversizedBody = await req('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'x'.repeat(80_000) }),
  });
  assert.equal(oversizedBody.status, 413, 'Expected >64kb JSON body outside import route to be rejected with 413');
});

test('Public: Missing model request submission returns 201 and validates input', async () => {
  const bad = await req('/api/corrections', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ correctionType: 'invalid_type', notes: 'x' }),
  });
  assert.equal(bad.status, 400);

  const created = await req('/api/corrections', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      correctionType: 'add_model',
      proposedData: { requestedModel: 'Test Model Request X1' },
      notes: 'Requested model: Test Model Request X1',
    }),
  });
  assert.equal(created.status, 201);
});

test('Security: Brute-force rate limiter blocks excessive failed admin logins with 429', async () => {
  let saw429 = false;
  for (let i = 0; i < 12; i++) {
    const r = await req('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'wrong-password' }),
    });
    if (r.status === 429) {
      saw429 = true;
      assert.ok(r.headers.get('retry-after'));
      break;
    }
    assert.equal(r.status, 401);
  }
  assert.ok(saw429, 'Expected rate limiter to trigger 429 after repeated failed logins');
});
