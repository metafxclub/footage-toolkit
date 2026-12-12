import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { downloadFootage, searchFootage } from '../src/footage.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const pexelsUrl = 'https://www.pexels.com/video/test-footage-123/';
const pexelsFile = 'https://videos.pexels.com/video-files/123/test.mp4';

test('search keeps usable candidates if a configured API fails', async () => {
  const result = await searchFootage({ query: 'Bangkok', orientation: 'portrait' }, {
    env: { PEXELS_API_KEY: 'test', COVERR_API_KEY: 'test' },
    fetcher: async (url, request) => {
      if (url.hostname === 'api.coverr.co') return new Response('', { status: 429 });
      assert.equal(url.pathname, '/v1/videos/search');
      assert.equal(url.searchParams.get('orientation'), 'portrait');
      assert.equal(request.headers.Authorization, 'test');
      return Response.json({ videos: [{
        id: 123, url: pexelsUrl, duration: 7, user: { name: 'Creator' },
        video_files: [
          { file_type: 'video/mp4', link: pexelsFile, width: 720, height: 1280 },
          { file_type: 'video/mp4', link: pexelsFile.replace('.mp4', '-4k.mp4'), width: 2160, height: 3840 },
        ],
      }] });
    },
  });
  assert.equal(result.results[0].width, 720);
  assert.equal(result.results[0].sourceUrl, pexelsUrl);
  assert.match(result.warnings[0], /rate limit/);
});

test('Pixabay caches the same motion query and separates keys', async t => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'footage-cache-test-'));
  t.after(() => rm(cacheDir, { recursive: true, force: true }));
  let requests = 0;
  const options = { query: 'digital network', kind: 'motion', limit: 1 };
  const dependencies = {
    env: { PIXABAY_API_KEY: 'key-a' }, cacheDir,
    fetcher: async url => {
      requests++;
      assert.equal(url.pathname, '/api/videos/');
      assert.equal(url.searchParams.get('video_type'), 'animation');
      assert.equal(url.searchParams.get('per_page'), '3');
      return Response.json({ hits: [{
        id: 120, type: 'animation', pageURL: 'https://pixabay.com/videos/network-120/', user: 'Creator',
        videos: { medium: { url: 'https://cdn.pixabay.com/video/network.mp4', width: 1920, height: 1080 } },
      }] });
    },
  };
  assert.equal((await searchFootage(options, dependencies)).results[0].kind, 'motion');
  await searchFootage(options, dependencies);
  assert.equal(requests, 1);
  await searchFootage(options, { ...dependencies, env: { PIXABAY_API_KEY: 'key-b' } });
  assert.equal(requests, 2);
  assert.ok((await readdir(cacheDir)).every(name => !name.includes('key-')));
});

test('Coverr requests free stock and returns the official download rendition', async () => {
  const result = await searchFootage({ query: 'street', provider: 'coverr', orientation: 'portrait', page: 2 }, {
    env: { COVERR_API_KEY: 'test' },
    fetcher: async (url, options) => {
      assert.equal(options.headers['x-api-key'], 'test');
      assert.equal(url.searchParams.get('page'), '1');
      assert.equal(url.searchParams.get('filter'), 'is_premium:false,-is_ai_generated:true,is_vertical:true');
      return Response.json({ hits: [{
        id: 'abc', title: 'Street', max_width: 1080, max_height: 1920, page_url: 'https://coverr.co/videos/street-abc',
        urls: { mp4_download: 'https://storage.coverr.co/videos/example/download' },
      }] });
    },
  });
  assert.equal(result.results[0].id, 'coverr:abc');
  assert.match(result.results[0].downloadUrl, /\/download$/);
});

test('download writes the media and a source record and rejects invalid files', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'footage-download-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const manifest = { version: 1, results: [{ id: 'pexels:123', provider: 'pexels', sourceUrl: pexelsUrl, downloadUrl: pexelsFile }] };
  const media = Buffer.from([0, 0, 0, 12, 102, 116, 121, 112, 105, 115, 111, 109]);
  const result = await downloadFootage(manifest, 'pexels:123', directory, {
    fetcher: async () => new Response(media, { headers: { 'Content-Type': 'video/mp4' } }),
  });
  assert.deepEqual(await readFile(result.file), media);
  const source = JSON.parse(await readFile(result.sourceFile, 'utf8'));
  assert.equal(source.license.name, 'Pexels License');
  assert.equal(source.sourceUrl, pexelsUrl);
  assert.ok(!Object.hasOwn(source, 'downloadUrl'));
  await assert.rejects(downloadFootage(manifest, 'pexels:123', directory, {
    fetcher: async () => new Response('<html>wrong</html>', { headers: { 'Content-Type': 'application/octet-stream' } }),
  }), /valid MP4/);
  assert.equal((await readdir(directory)).length, 1);
});

test('CLI sources and MCP start without provider credentials', () => {
  const env = { ...process.env, PEXELS_API_KEY: '', PIXABAY_API_KEY: '', COVERR_API_KEY: '' };
  const cli = spawnSync(process.execPath, ['bin/footage.mjs', 'sources'], { cwd: repo, env, encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(JSON.parse(cli.stdout).api.filter(source => source.configured).length, 0);
  const requests = [
    { id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } },
    { method: 'notifications/initialized' },
    { id: 2, method: 'tools/list' },
    { id: 3, method: 'tools/call', params: { name: 'search_stock_footage', arguments: { query: 'street' } } },
  ];
  const mcp = spawnSync(process.execPath, ['mcp.mjs'], {
    cwd: repo, env, encoding: 'utf8', input: requests.map(request => JSON.stringify({ jsonrpc: '2.0', ...request })).join('\n') + '\n',
  });
  assert.equal(mcp.status, 0, mcp.stderr);
  const replies = mcp.stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.equal(replies[0].result.protocolVersion, '2025-11-25');
  assert.equal(replies[1].result.tools.length, 3);
  assert.match(replies[2].result.content[0].text, /Configure an API key/);
  assert.equal(replies[2].result.isError, true);
});
