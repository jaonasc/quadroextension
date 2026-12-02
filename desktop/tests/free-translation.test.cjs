const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const file = path.join(__dirname, '../app/free-translation.js');
const free = fs.existsSync(file) ? require(file) : {};
const google = (...segments) => ({ ok: true, status: 200, data: [segments.map(text => [text, 'original', null, null, 1]), null, 'en'] });
const memory = (text, matches = []) => ({ ok: true, status: 200, data: { responseData: { translatedText: text, match: 1 }, responseStatus: 200, responseDetails: '', quotaFinished: false, matches } });

test('exposes the desktop translation entry point', () => assert.equal(typeof free.translate, 'function'));
test('Google is the default and combines all translated segments in Brazilian Portuguese', async () => {
  const result = await free.translate('I am happy. See you!', 'en', {}, async url => {
    const query = new URL(url);
    assert.equal(query.hostname, 'translate.googleapis.com');
    assert.equal(query.searchParams.get('sl'), 'en');
    assert.equal(query.searchParams.get('tl'), 'pt-BR');
    assert.equal(query.searchParams.get('q'), 'I am happy. See you!');
    return google('Estou feliz. ', 'Até mais!');
  });
  assert.equal(result, 'Estou feliz. Até mais!');
});
test('empty source language uses auto detection on Google', async () => {
  assert.equal(await free.translate('こんにちは', '', {}, async url => {
    assert.equal(new URL(url).searchParams.get('sl'), 'auto');
    return google('Olá');
  }), 'Olá');
});
test('OCR line cleanup preserves words, Japanese reading order, and hard hyphens', () => {
  assert.equal(free.normalizeText('I am\r\nhappy.\nSpider-\nMan uses trans\u00ad\nlation.\n\nNext paragraph.'), 'I am happy. Spider-Man uses translation.\n\nNext paragraph.');
  assert.equal(free.normalizeText('こ\nん\nに\nち\nは\n世\n界'), 'こんにちは世界');
});
test('vertical Japanese keeps quotation marks and punctuation attached', () => {
  assert.equal(free.normalizeSource('「\nこ\nん\nに\nち\nは\n！\n」', 'ja'), '「こんにちは！」');
  assert.equal(free.normalizeSource('２\n０\n２\n６\n年', 'ja'), '２０２６年');
});
test('Google chunks at sentence boundaries without cutting words or UTF-8 codepoints', async () => {
  const sentence = 'This sentence includes an ordinary complete word. ';
  const input = sentence.repeat(90).trim();
  const chunks = [];
  const result = await free.translate(input, 'en', {}, async url => {
    const chunk = new URL(url).searchParams.get('q');
    chunks.push(chunk);
    assert.ok(Buffer.byteLength(chunk) <= 1500);
    assert.ok(chunk.endsWith('.'));
    return google('Frase.');
  });
  assert.ok(chunks.length > 1);
  assert.equal(chunks.join(' '), input);
  assert.equal(result, chunks.map(() => 'Frase.').join(' '));
});
test('MyMemory chunks Japanese within its UTF-8 limit without adding source spaces', async () => {
  const chunks = [];
  const input = '日本語の文章です。'.repeat(50);
  await free.translate(input, 'ja', { freeTranslationProvider: 'mymemory' }, async url => {
    const chunk = new URL(url).searchParams.get('q');
    chunks.push(chunk);
    assert.ok(Buffer.byteLength(chunk) <= 480);
    assert.ok(!chunk.includes('\uFFFD'));
    return memory('Texto traduzido.');
  });
  assert.ok(chunks.length > 1);
  assert.equal(chunks.join(''), input);
});
test('exact source matches beat unrelated subtitle entries and the main fuzzy result', async () => {
  const result = await free.translate('I am happy', 'en', { freeTranslationProvider: 'mymemory' }, async () => memory('Porque estou feliz', [
    { segment: 'Because I am happy', translation: 'Porque estou feliz', match: 0.93, quality: '100' },
    { segment: 'I am happy', translation: 'Estou feliz', match: 1, quality: '74' }
  ]));
  assert.equal(result, 'Estou feliz');
});
test('explicit MyMemory choice never silently calls Google', async () => {
  await assert.rejects(free.translate('Hello', 'en', { freeTranslationProvider: 'mymemory' }, async url => {
    assert.equal(new URL(url).hostname, 'api.mymemory.translated.net');
    return { ok: false, status: 503 };
  }), /503|indisponível/i);
});
test('MyMemory auto language requires a known source instead of silently assuming Japanese', async () => {
  let calls = 0;
  await assert.rejects(free.translate('Hello', 'auto', { freeTranslationProvider: 'mymemory' }, async () => { calls++; return memory('Olá'); }), /idioma|language/i);
  assert.equal(calls, 0);
});
for (const [name, failure, reason] of [
  ['rate limit', { ok: false, status: 429 }, /429/],
  ['server failure', { ok: false, status: 503 }, /503/],
  ['malformed payload', { ok: true, status: 200, data: [null] }, /resposta|response/i],
  ['transport failure', null, /rede|network|offline/i]
]) test(`Google ${name} falls back once and reports the reason`, async () => {
  const notices = [];
  const calls = [];
  const output = await free.translate('Hello', 'en', { onFallback: notice => notices.push(notice) }, async url => {
    calls.push(new URL(url).hostname);
    if (calls.length === 1) { if (!failure) throw new Error('offline'); return failure; }
    return memory('Olá');
  });
  assert.equal(output, 'Olá');
  assert.deepEqual(calls, ['translate.googleapis.com', 'api.mymemory.translated.net']);
  assert.equal(notices.length, 1);
  assert.match(notices[0].reason, reason);
});
test('Google client rejection does not trigger a provider fallback', async () => {
  let calls = 0;
  await assert.rejects(free.translate('Hello', 'en', {}, async () => { calls++; return { ok: false, status: 400 }; }), /400/);
  assert.equal(calls, 1);
});
test('Google auto detection cannot fall back to a guessed MyMemory language', async () => {
  let calls = 0;
  await assert.rejects(free.translate('Hello', 'auto', {}, async () => { calls++; return { ok: false, status: 503 }; }), /idioma|language/i);
  assert.equal(calls, 1);
});
for (const [name, payload] of [
  ['reported quota', { ...memory('Olá').data, quotaFinished: true }],
  ['service warning', memory('MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY').data],
  ['malformed response', { responseStatus: 200, responseData: {} }],
  ['fuzzy subtitle only', memory('Porque estou feliz', [{ segment: 'Because I am happy', translation: 'Porque estou feliz', match: 0.9 }]).data]
]) test(`MyMemory rejects ${name} instead of returning junk or original input`, async () => {
  await assert.rejects(free.translate('I am happy', 'en', { freeTranslationProvider: 'mymemory' }, async () => ({ ok: true, status: 200, data: payload })), /limite|cota|resposta|correspondência|tradu/i);
});
test('a word exceeding the provider limit is rejected without cutting it', async () => {
  let calls = 0;
  await assert.rejects(free.translate('a'.repeat(500), 'en', { freeTranslationProvider: 'mymemory' }, async () => { calls++; return memory('Olá'); }), /palavra|word|limite/i);
  assert.equal(calls, 0);
});
test('empty input returns empty output without a request', async () => {
  assert.equal(await free.translate(' \n ', 'en', {}, async () => { throw new Error('Must not request'); }), '');
});
