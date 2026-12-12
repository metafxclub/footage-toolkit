import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const DAY_MS = 86_400_000;
const MAX_FILE_BYTES = 500 * 1024 * 1024;
const QUERY_LIMIT = 100;

const providers = {
  pexels: {
    name: 'Pexels', key: 'PEXELS_API_KEY', url: 'https://www.pexels.com/api/',
    limit: '200 requests/hour and 20,000/month per key',
    license: { name: 'Pexels License', url: 'https://www.pexels.com/license/' },
    sourceHosts: ['www.pexels.com', 'pexels.com'],
    downloadHosts: ['www.pexels.com', 'videos.pexels.com', 'images.pexels.com'],
  },
  pixabay: {
    name: 'Pixabay', key: 'PIXABAY_API_KEY', url: 'https://pixabay.com/api/docs/',
    limit: '100 requests/60 seconds per key, with 24-hour request caching',
    license: { name: 'Pixabay Content License', url: 'https://pixabay.com/service/license-summary/' },
    sourceHosts: ['pixabay.com', 'www.pixabay.com'],
    downloadHosts: ['cdn.pixabay.com', 'pixabay.com'],
  },
  coverr: {
    name: 'Coverr', key: 'COVERR_API_KEY', url: 'https://api.coverr.co/docs/start/',
    limit: 'Demo: 50 requests/hour; API attribution required on Demo',
    license: { name: 'Coverr Stock License', url: 'https://coverr.co/license' },
    sourceHosts: ['coverr.co', 'www.coverr.co'],
    downloadHosts: ['storage.coverr.co', 'cdn.coverr.co', 'assets.coverr.co', 'coverr.co'],
  },
};

const manualSources = [
  { name: 'Mixkit', url: 'https://mixkit.co/free-stock-video/', note: 'Use items marked Stock Video Free License for commercial work.' },
  { name: 'Vidsplay', url: 'https://www.vidsplay.com/', note: 'Include a visible credit link as specified in the terms.' },
  { name: 'Videezy', url: 'https://www.videezy.com/', note: 'Check the license on the clip page. Standard assets require credit.' },
  { name: 'Magnific (Videvo and Mazwai redirects)', url: 'https://www.magnific.com/videos', note: 'Use the Free filter on the website. API downloads can consume credits.' },
  { name: 'Life of Vids', url: 'https://vimeo.com/lifeofvids', note: 'Confirm the download and reuse terms on the original item.' },
  { name: 'SplitShire', url: 'https://www.splitshire.com/videos', note: 'The current community video catalog lists AI-generated clips.' },
  { name: 'Pinterest', url: 'https://www.pinterest.com/', note: 'Use as visual reference and check reuse permission at the original source.' },
];

export const providerNames = Object.keys(providers);

export function listSources(env = process.env) {
  return {
    api: providerNames.map(id => {
      const { name, key, url, limit } = providers[id];
      return { id, name, key, url, limit, configured: Boolean(env[key]?.trim()) };
    }),
    websites: manualSources,
  };
}

function isAllowedUrl(value, hosts) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && hosts.includes(url.hostname) && !url.port && !url.username && !url.password;
  } catch {
    return false;
  }
}

function endpoint(base, params) {
  const url = new URL(base);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) url.searchParams.set(key, value);
  }
  return url;
}

async function fetchJson(url, headers, providerName, fetcher) {
  let response;
  try {
    response = await fetcher(url, { headers, redirect: 'error', signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new Error(`${providerName} could not be reached.`);
  }
  if (!response.ok) {
    if (response.status === 429) throw new Error(`${providerName} rate limit reached. Try again after the provider resets the limit.`);
    if (response.status === 401 || response.status === 403) throw new Error(`${providerName} rejected the API key or its permissions.`);
    throw new Error(`${providerName} returned HTTP ${response.status}. Check the query and account settings.`);
  }
  try {
    return await response.json();
  } catch {
    throw new Error(`${providerName} did not return valid JSON.`);
  }
}

async function cachedPixabay(url, cacheDir, fetcher) {
  const hash = createHash('sha256').update(url.href).digest('hex');
  const cachePath = join(cacheDir, `${hash}.json`);
  try {
    const entry = JSON.parse(await readFile(cachePath, 'utf8'));
    if (Date.now() < entry.expiresAt) return entry.data;
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw new Error('The Pixabay cache could not be read.');
  }
  const data = await fetchJson(url, {}, 'Pixabay', fetcher);
  const temporaryPath = join(cacheDir, `${hash}.${randomUUID()}.tmp`);
  try {
    await mkdir(cacheDir, { recursive: true });
    await writeFile(temporaryPath, JSON.stringify({ expiresAt: Date.now() + DAY_MS, data }), { mode: 0o600 });
    await rename(temporaryPath, cachePath);
  } catch {
    await rm(temporaryPath, { force: true }).catch(() => {});
    throw new Error('The Pixabay cache could not be saved.');
  }
  return data;
}

function orientationOf(width, height) {
  width = Number(width);
  height = Number(height);
  if (!width || !height) return 'unknown';
  if (width === height) return 'square';
  return width < height ? 'portrait' : 'landscape';
}

function fitsOrientation(file, orientation) {
  return orientation === 'any' || orientationOf(file.width, file.height) === orientation;
}

function bestRendition(files, orientation, hosts) {
  const candidates = files.filter(file => Number(file.width) > 0 && Number(file.height) > 0 &&
    fitsOrientation(file, orientation) && isAllowedUrl(file.url, hosts));
  const hd = candidates.filter(file => Math.min(file.width, file.height) <= 1080);
  if (hd.length) return hd.sort((a, b) => b.width * b.height - a.width * a.height)[0];
  return candidates.sort((a, b) => a.width * a.height - b.width * b.height)[0];
}

function asset(provider, { id, title, author, sourceUrl, downloadUrl, duration, width, height, kind, origin }) {
  const config = providers[provider];
  if (!/^[A-Za-z0-9_-]+$/.test(String(id)) || !isAllowedUrl(sourceUrl, config.sourceHosts) ||
      !isAllowedUrl(downloadUrl, config.downloadHosts)) return null;
  return {
    id: `${provider}:${id}`, provider, title: title || `${config.name} video ${id}`, author: author || null,
    sourceUrl, downloadUrl, duration: Number(duration) || null, width: Number(width) || null,
    height: Number(height) || null, orientation: orientationOf(width, height), kind, origin,
    license: config.license, credit: `${author ? `${author} · ` : ''}${config.name} · ${sourceUrl}`,
  };
}

async function searchPexels({ query, orientation, limit, page, key, fetcher }) {
  const url = endpoint('https://api.pexels.com/v1/videos/search', {
    query, page, per_page: limit, orientation: orientation === 'any' ? undefined : orientation,
  });
  const data = await fetchJson(url, { Authorization: key }, 'Pexels', fetcher);
  if (!Array.isArray(data.videos)) throw new Error('Pexels returned an unexpected search response.');
  return data.videos.map(video => {
    const files = (video.video_files ?? []).filter(file => file.file_type === 'video/mp4')
      .map(file => ({ url: file.link, width: file.width, height: file.height }));
    const file = bestRendition(files, orientation, providers.pexels.downloadHosts);
    if (!file) return null;
    const fallbackTitle = new URL(video.url, 'https://www.pexels.com').pathname.split('/').filter(Boolean).at(-1)
      ?.replace(/-\d+$/, '').replaceAll('-', ' ');
    return asset('pexels', {
      id: video.id, title: video.title || fallbackTitle, author: video.user?.name, sourceUrl: video.url,
      downloadUrl: file.url, duration: video.duration, width: file.width, height: file.height,
      kind: 'footage', origin: 'unverified',
    });
  });
}

async function searchPixabay({ query, kind, orientation, limit, page, key, fetcher, cacheDir }) {
  const videoType = { any: 'all', footage: 'film', motion: 'animation' }[kind];
  const url = endpoint('https://pixabay.com/api/videos/', {
    key, q: query, page, per_page: Math.max(3, limit), video_type: videoType, safesearch: 'true',
  });
  const data = await cachedPixabay(url, cacheDir, fetcher);
  if (!Array.isArray(data.hits)) throw new Error('Pixabay returned an unexpected search response.');
  return data.hits.map(video => {
    const file = bestRendition(Object.values(video.videos ?? {}), orientation, providers.pixabay.downloadHosts);
    return file && asset('pixabay', {
      id: video.id, title: video.title || video.tags, author: video.user, sourceUrl: video.pageURL,
      downloadUrl: file.url, duration: video.duration, width: file.width, height: file.height,
      kind: video.type === 'animation' || kind === 'motion' ? 'motion' : kind, origin: 'unverified',
    });
  });
}

async function searchCoverr({ query, orientation, limit, page, key, fetcher }) {
  const filters = ['is_premium:false', '-is_ai_generated:true'];
  if (orientation === 'portrait') filters.push('is_vertical:true');
  const url = endpoint('https://api.coverr.co/videos', { query, page: page - 1, page_size: limit, urls: 'true', filter: filters.join(',') });
  const data = await fetchJson(url, { 'x-api-key': key }, 'Coverr', fetcher);
  if (!Array.isArray(data.hits)) throw new Error('Coverr returned an unexpected search response.');
  return data.hits.map(video => {
    if (video.is_premium || video.is_ai_generated || !fitsOrientation({ width: video.max_width, height: video.max_height }, orientation)) return null;
    const slug = video.slug || `${String(video.title ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${String(video.id).toLowerCase()}`;
    return asset('coverr', {
      id: video.id, title: video.title, author: video.author?.name,
      sourceUrl: video.page_url || `https://coverr.co/videos/${slug}`,
      downloadUrl: video.urls?.mp4_download, duration: video.duration, width: video.max_width, height: video.max_height,
      kind: 'footage', origin: 'unverified',
    });
  });
}

const searchers = { pexels: searchPexels, pixabay: searchPixabay, coverr: searchCoverr };

export async function searchFootage({ query, provider = 'auto', orientation = 'any', kind = 'any', limit = 8, page = 1 },
  { env = process.env, fetcher = fetch, cacheDir = join(env.LOCALAPPDATA || join(homedir(), '.cache'), 'footage-toolkit', 'pixabay') } = {}) {
  if (typeof query !== 'string' || !query.trim() || query.trim().length > QUERY_LIMIT) throw new Error('Query must contain 1–100 characters.');
  if (provider !== 'auto' && !providerNames.includes(provider)) throw new Error('Provider must be auto, pexels, pixabay, or coverr.');
  if (!['any', 'portrait', 'landscape', 'square'].includes(orientation)) throw new Error('Orientation must be any, portrait, landscape, or square.');
  if (!['any', 'footage', 'motion'].includes(kind)) throw new Error('Kind must be any, footage, or motion.');
  if (!Number.isInteger(limit) || limit < 1 || limit > 20) throw new Error('Limit must be an integer from 1 to 20 per provider.');
  if (!Number.isInteger(page) || page < 1 || page > 50) throw new Error('Page must be an integer from 1 to 50.');
  const supported = kind === 'motion' ? ['pixabay'] : providerNames;
  if (provider !== 'auto' && !supported.includes(provider)) throw new Error('Motion search uses Pixabay. Use the source list to find more animation libraries.');
  const selected = provider === 'auto' ? supported.filter(id => env[providers[id].key]?.trim()) : [provider];
  if (!selected.length || selected.some(id => !env[providers[id].key]?.trim())) {
    const keys = (provider === 'auto' ? supported : [provider]).map(id => providers[id].key).join(', ');
    throw new Error(`Configure an API key first (${keys}), or use the included sample manifest.`);
  }
  const settled = await Promise.allSettled(selected.map(id => searchers[id]({
    query: query.trim(), kind, orientation, limit, page, key: env[providers[id].key].trim(), fetcher, cacheDir,
  })));
  const results = [], warnings = [];
  for (let index = 0; index < settled.length; index++) {
    const outcome = settled[index];
    if (outcome.status === 'fulfilled') results.push(...outcome.value.filter(Boolean).slice(0, limit));
    else warnings.push(`${selected[index]}: ${outcome.reason.message}`);
  }
  if (warnings.length === selected.length) throw new Error(warnings.join('\n'));
  return { version: 1, query: query.trim(), page, providers: selected, results, warnings };
}

async function downloadResponse(url, hosts, fetcher) {
  const signal = AbortSignal.timeout(120_000);
  for (let i = 0; i <= 4; i++) {
    if (!isAllowedUrl(url, hosts)) throw new Error('The download redirected outside the provider’s allowed domains.');
    let response;
    try { response = await fetcher(url, { redirect: 'manual', signal }); }
    catch { throw new Error('The provider download could not be reached.'); }
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.get('location');
    await response.body?.cancel();
    if (!location) break;
    url = new URL(location, url).href;
  }
  throw new Error('The provider returned too many redirects or no download location.');
}

export async function downloadFootage(manifest, id, directory = 'footage-output', { fetcher = fetch } = {}) {
  if (manifest?.version !== 1 || !Array.isArray(manifest.results)) throw new Error('Expected a version 1 search manifest.');
  const item = manifest.results.find(result => result?.id === id);
  if (!item) throw new Error('Choose an asset ID present in the manifest.');
  const { provider } = item;
  if (!providerNames.includes(provider) || !id.startsWith(`${provider}:`) || !/^[A-Za-z0-9_-]+$/.test(id.slice(provider.length + 1))) {
    throw new Error('The selected asset has an invalid provider or ID.');
  }
  const config = providers[provider];
  if (!isAllowedUrl(item.sourceUrl, config.sourceHosts) || !isAllowedUrl(item.downloadUrl, config.downloadHosts)) throw new Error('The manifest must link to the original provider and its official download.');
  const response = await downloadResponse(item.downloadUrl, config.downloadHosts, fetcher);
  if (!response.ok || !response.body || !/^(video\/mp4|application\/octet-stream)(?:;|$)/i.test(response.headers.get('content-type') || '')) {
    await response.body?.cancel();
    throw new Error(`The provider returned no MP4 (HTTP ${response.status}). Run a fresh search or use the source page.`);
  }
  if (Number(response.headers.get('content-length')) > MAX_FILE_BYTES) {
    await response.body.cancel();
    throw new Error('The file exceeds the 500 MiB download limit.');
  }

  const output = resolve(directory);
  await mkdir(output, { recursive: true });
  const folder = await mkdtemp(join(output, `${id.replace(':', '-')}-`));
  const file = join(folder, 'footage.mp4');
  const sourceFile = join(folder, 'source.json');
  let bytes = 0;
  let header = Buffer.alloc(0);
  const verify = new Transform({
    transform(chunk, encoding, callback) {
      bytes += chunk.length;
      if (header.length < 12) header = Buffer.concat([header, chunk.subarray(0, 12 - header.length)]);
      if (bytes > MAX_FILE_BYTES) callback(new Error('The file exceeds the 500 MiB download limit.'));
      else if (header.length >= 12 && header.toString('ascii', 4, 8) !== 'ftyp') callback(new Error('The provider did not send a valid MP4 header.'));
      else callback(null, chunk);
    },
  });
  const { downloadUrl, license, ...source } = item;
  try {
    await pipeline(Readable.fromWeb(response.body), verify, createWriteStream(file, { flags: 'wx' }));
    if (bytes < 12) throw new Error('The download was empty or incomplete.');
    if (response.headers.get('content-length') && !response.headers.get('content-encoding') && Number(response.headers.get('content-length')) !== bytes) throw new Error('The download was incomplete.');
    await writeFile(sourceFile, JSON.stringify({ ...source, license: config.license, file: 'footage.mp4', bytes, retrievedAt: new Date().toISOString() }, null, 2) + '\n', { flag: 'wx' });
  } catch (error) {
    await Promise.allSettled([rm(file, { force: true }), rm(sourceFile, { force: true })]);
    await rmdir(folder).catch(() => {});
    throw error;
  }
  return { file, sourceFile, bytes };
}
