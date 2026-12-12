import { createInterface } from 'node:readline';
import { downloadFootage, listSources, searchFootage } from './src/footage.mjs';

const supportedVersions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const searchResults = new Map();
const sourcesTool = {
  name: 'list_footage_sources',
  description: 'List stock-video providers, configuration status and library links. Never returns API keys.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, openWorldHint: false },
};
const searchTool = {
  name: 'search_stock_footage',
  description: 'Search configured official APIs for public stock video candidates and return original source links and licenses. Use motion for Pixabay animation.',
  inputSchema: {
    type: 'object', required: ['query'], additionalProperties: false,
    properties: {
      query: { type: 'string', minLength: 1, maxLength: 100 },
      provider: { enum: ['auto', 'pexels', 'pixabay', 'coverr'] },
      kind: { enum: ['any', 'footage', 'motion'] },
      orientation: { enum: ['any', 'portrait', 'landscape', 'square'] },
      limit: { type: 'integer', minimum: 1, maximum: 20 },
      page: { type: 'integer', minimum: 1, maximum: 50 },
    },
  },
  annotations: { readOnlyHint: true, openWorldHint: true },
};
const downloadTool = {
  name: 'download_stock_footage',
  description: 'Save one selected result from this session as an MP4 and source.json in the local footage-output folder.',
  inputSchema: {
    type: 'object', required: ['id'], additionalProperties: false,
    properties: { id: { type: 'string', pattern: '^(pexels|pixabay|coverr):[A-Za-z0-9_-]+$' } },
  },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
};

function toolResult(value, isError = false) {
  return { content: [{ type: 'text', text: isError ? value : JSON.stringify(value) }], ...(isError && { isError }) };
}

async function callTool({ name, arguments: args = {} } = {}) {
  try {
    if (name === sourcesTool.name) return toolResult(listSources());
    if (name === searchTool.name) {
      const manifest = await searchFootage(args);
      for (const item of manifest.results) {
        searchResults.delete(item.id);
        searchResults.set(item.id, item);
      }
      while (searchResults.size > 200) searchResults.delete(searchResults.keys().next().value);
      return toolResult({ ...manifest, results: manifest.results.map(({ downloadUrl, ...item }) => item) });
    }
    if (name === downloadTool.name) {
      const item = searchResults.get(args.id);
      if (!item) throw new Error('Use search_stock_footage in this session and select a returned ID.');
      return toolResult(await downloadFootage({ version: 1, results: [item] }, args.id));
    }
    throw new Error('Unknown tool.');
  } catch (error) {
    return toolResult(error.message, true);
  }
}

function send(message) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
}

async function dispatch(message) {
  if (!message || typeof message !== 'object' || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return send({ id: message?.id ?? null, error: { code: -32600, message: 'Invalid Request' } });
  }
  if (!Object.hasOwn(message, 'id')) return;
  const { id, params, method } = message;
  if (method === 'initialize') {
    const offered = params?.protocolVersion;
    return send({ id, result: {
      protocolVersion: supportedVersions.includes(offered) ? offered : supportedVersions[0],
      capabilities: { tools: {} }, serverInfo: { name: 'footage-toolkit', version: '1.0.0' },
    } });
  }
  if (method === 'ping') return send({ id, result: {} });
  if (method === 'tools/list') return send({ id, result: { tools: [sourcesTool, searchTool, downloadTool] } });
  if (method === 'tools/call') return send({ id, result: await callTool(params) });
  return send({ id, error: { code: -32601, message: 'Method not found' } });
}

const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of input) {
  if (!line.trim()) continue;
  let message;
  try { message = JSON.parse(line); }
  catch { send({ id: null, error: { code: -32700, message: 'Parse error' } }); continue; }
  await dispatch(message);
}
