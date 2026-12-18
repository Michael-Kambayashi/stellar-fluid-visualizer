import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dns from 'node:dns/promises';
import net from 'node:net';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, 'public');
const THREE_DIR = path.join(__dirname, 'node_modules', 'three');
const PORT = Number(process.env.PORT) || 4173;
const HOST = '127.0.0.1';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/**
 * Send a JSON HTTP response.
 */
function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

/**
 * Decode basic HTML entities and strip tags.
 */
function decodeHtml(str = '') {
  return String(str)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extract a balanced JSON object starting after a marker in HTML.
 */
function extractJsonObject(html, marker) {
  const idx = html.indexOf(marker);
  if (idx === -1) return null;
  const start = html.indexOf('{', idx + marker.length);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        const slice = html.slice(start, i + 1);
        try {
          return JSON.parse(slice);
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/**
 * Recursively collect YouTube videoRenderer nodes from ytInitialData.
 */
function collectVideoRenderers(node, out, seen) {
  if (!node || typeof node !== 'object' || out.length >= 16) return;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectVideoRenderers(item, out, seen);
      if (out.length >= 16) break;
    }
    return;
  }

  if (node.videoRenderer && node.videoRenderer.videoId) {
    const vr = node.videoRenderer;
    const videoId = vr.videoId;
    if (!seen.has(videoId)) {
      seen.add(videoId);
      const title =
        vr.title?.runs?.map((r) => r.text).join('') ||
        vr.title?.simpleText ||
        'Untitled Video';
      const channel =
        vr.ownerText?.runs?.[0]?.text ||
        vr.longBylineText?.runs?.[0]?.text ||
        'YouTube';
      const duration =
        vr.lengthText?.simpleText ||
        vr.lengthText?.runs?.map((r) => r.text).join('') ||
        'LIVE';
      const views =
        vr.shortViewCountText?.simpleText ||
        vr.viewCountText?.simpleText ||
        '';
      const thumbs = vr.thumbnail?.thumbnails || [];
      const thumbnail =
        thumbs[thumbs.length - 1]?.url ||
        `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

      out.push({
        videoId,
        title,
        channel,
        duration,
        views,
        thumbnail,
      });
    }
    return;
  }

  for (const key of Object.keys(node)) {
    collectVideoRenderers(node[key], out, seen);
    if (out.length >= 16) break;
  }
}

/**
 * Handle GET /api/yt-search?q=...
 */
async function handleYtSearch(query) {
  const targetUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
  const response = await fetch(targetUrl, {
    headers: {
      'User-Agent': USER_AGENT,
      'Accept-Language': 'en-US,en;q=0.9',
      Accept: 'text/html,application/xhtml+xml',
    },
    signal: AbortSignal.timeout(8000),
  });

  if (!response.ok) {
    throw new Error(`YouTube responded with HTTP ${response.status}`);
  }

  const html = await response.text();
  const initialData =
    extractJsonObject(html, 'var ytInitialData =') ||
    extractJsonObject(html, 'window["ytInitialData"] =');

  const results = [];
  if (initialData) {
    collectVideoRenderers(initialData, results, new Set());
  }

  return {
    query,
    results,
    blocked: !initialData && /captcha|unusual traffic/i.test(html),
  };
}

/**
 * Unwrap DuckDuckGo redirect URLs like /l/?uddg=https%3A%2F%2F...
 */
function unwrapDdgUrl(rawHref) {
  if (!rawHref) return '';
  let href = rawHref.startsWith('//') ? `https:${rawHref}` : rawHref;
  try {
    const parsed = new URL(href, 'https://duckduckgo.com');
    const uddg = parsed.searchParams.get('uddg');
    if (uddg) return uddg;
    return parsed.toString();
  } catch {
    return rawHref;
  }
}

/**
 * Extract domain safely from URL.
 */
function getDomain(urlStr) {
  try {
    return new URL(urlStr).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/**
 * Fetch Wikipedia OpenSearch fallback results.
 */
async function fetchWikipediaSearch(query) {
  const apiUrl = `https://en.wikipedia.org/w/api.php?action=opensearch&format=json&limit=8&search=${encodeURIComponent(query)}`;
  const response = await fetch(apiUrl, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return [];
  const data = await response.json();
  if (!Array.isArray(data) || data.length < 4) return [];

  const titles = data[1] || [];
  const snippets = data[2] || [];
  const urls = data[3] || [];

  return titles.map((title, idx) => ({
    title: String(title || ''),
    url: String(urls[idx] || ''),
    snippet: String(snippets[idx] || 'Wikipedia encyclopedia article.'),
    domain: 'en.wikipedia.org',
  }));
}

/**
 * Handle GET /api/web-search?q=...
 */
async function handleWebSearch(query) {
  let results = [];
  let source = 'duckduckgo';

  try {
    const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const response = await fetch(ddgUrl, {
      headers: {
        'User-Agent': USER_AGENT,
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(8000),
    });

    if (response.ok) {
      const html = await response.text();
      const linkRegex = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
      const snippetRegex = /<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>|<div[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/div>/gi;

      const links = [];
      let match;
      while ((match = linkRegex.exec(html)) !== null && links.length < 12) {
        const url = unwrapDdgUrl(decodeHtml(match[1]));
        const title = decodeHtml(match[2]);
        if (url && title && /^https?:\/\//i.test(url)) {
          links.push({ title, url, domain: getDomain(url) });
        }
      }

      const snippets = [];
      while ((match = snippetRegex.exec(html)) !== null && snippets.length < 12) {
        snippets.push(decodeHtml(match[1] || match[2] || ''));
      }

      results = links.map((item, idx) => ({
        ...item,
        snippet: snippets[idx] || '',
      }));
    }
  } catch {
    // Fallback below
  }

  if (results.length === 0) {
    source = 'wikipedia';
    results = await fetchWikipediaSearch(query);
  }

  return { query, source, results };
}

/**
 * Determine whether an IP address is private, loopback, or link-local (SSRF guard).
 */
function isPrivateIp(ip) {
  if (!ip) return true;
  const clean = ip.replace(/^::ffff:/i, '');
  if (clean === '::1' || clean === '::' || clean === '0.0.0.0') return true;

  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }

  if (net.isIPv6(clean)) {
    const lower = clean.toLowerCase();
    if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) {
      return true;
    }
  }

  return false;
}

/**
 * Validate external HTTP/HTTPS URL and guard against SSRF targets.
 */
async function validateExternalUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP and HTTPS URLs are allowed');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    isPrivateIp(hostname)
  ) {
    throw new Error('Local or private network addresses are blocked');
  }

  try {
    const records = await dns.lookup(hostname, { all: true });
    for (const rec of records) {
      if (isPrivateIp(rec.address)) {
        throw new Error('Target resolves to a private network address');
      }
    }
  } catch (err) {
    if (err.message.includes('private network')) throw err;
  }

  return parsed;
}

/**
 * Determine whether response headers permit embedding inside an iframe.
 */
function checkIframeEmbeddable(headers) {
  const xfo = (headers.get('x-frame-options') || '').toUpperCase();
  if (xfo.includes('DENY') || xfo.includes('SAMEORIGIN')) {
    return false;
  }

  const csp = headers.get('content-security-policy') || '';
  const faMatch = csp.match(/frame-ancestors\s+([^;]+)/i);
  if (faMatch) {
    const directive = faMatch[1].trim().toLowerCase();
    if (directive === "'none'" || directive === "'self'" || !directive.includes('*')) {
      return false;
    }
  }

  return true;
}

/**
 * Extract readable metadata, paragraphs, and links from HTML for Liquid Glass Reader View.
 */
function extractReaderContent(html, finalUrl) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeHtml(titleMatch[1]) : getDomain(finalUrl);

  const descMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i) ||
    html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i);
  const description = descMatch ? decodeHtml(descMatch[1]) : '';

  const origin = new URL(finalUrl).origin;
  const favicon = `${origin}/favicon.ico`;

  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ');

  const paragraphs = [];
  const pRegex = /<(?:p|h1|h2|h3|li)[^>]*>([\s\S]*?)<\/(?:p|h1|h2|h3|li)>/gi;
  let m;
  while ((m = pRegex.exec(cleaned)) !== null && paragraphs.length < 18) {
    const text = decodeHtml(m[1]);
    if (text.length >= 28) {
      paragraphs.push(text);
    }
  }

  const links = [];
  const seenLinks = new Set();
  const aRegex = /<a[^>]+href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  while ((m = aRegex.exec(cleaned)) !== null && links.length < 10) {
    const label = decodeHtml(m[2]);
    if (!label || label.length < 3 || label.length > 80) continue;
    try {
      const absUrl = new URL(m[1], finalUrl).toString();
      if (/^https?:\/\//i.test(absUrl) && !seenLinks.has(absUrl)) {
        seenLinks.add(absUrl);
        links.push({ label, url: absUrl });
      }
    } catch {
      // ignore malformed href
    }
  }

  return { title, description, favicon, paragraphs, links };
}

/**
 * Handle GET /api/page-preview?url=...
 */
async function handlePagePreview(rawUrl) {
  const parsed = await validateExternalUrl(rawUrl);
  const response = await fetch(parsed.toString(), {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(6000),
  });

  const finalUrl = response.url || parsed.toString();
  const contentType = response.headers.get('content-type') || '';
  const embeddable = checkIframeEmbeddable(response.headers);

  if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
    return {
      url: finalUrl,
      domain: getDomain(finalUrl),
      contentType,
      embeddable,
      title: getDomain(finalUrl),
      description: `Resource content type: ${contentType || 'unknown'}`,
      favicon: `${new URL(finalUrl).origin}/favicon.ico`,
      paragraphs: [],
      links: [],
    };
  }

  const html = (await response.text()).slice(0, 350_000);
  const reader = extractReaderContent(html, finalUrl);

  return {
    url: finalUrl,
    domain: getDomain(finalUrl),
    contentType,
    embeddable,
    ...reader,
  };
}

/**
 * Serve files from a safe root directory with path traversal protection.
 */
async function serveFromDir(baseDir, relPath, res) {
  let cleanPath;
  try {
    cleanPath = decodeURIComponent(relPath.split('?')[0]);
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }

  const normalized = cleanPath.replace(/^\/+/, '');
  const resolved = path.resolve(baseDir, normalized);
  if (resolved !== baseDir && !resolved.startsWith(`${baseDir}${path.sep}`)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  try {
    const stat = await fs.stat(resolved);
    if (!stat.isFile()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    const ext = path.extname(resolved).toLowerCase();
    const content = await fs.readFile(resolved);
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(content);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
}

/**
 * Serve static files inside PUBLIC_DIR safely.
 */
async function serveStatic(reqPath, res) {
  if (reqPath.startsWith('/vendor/three/')) {
    return serveFromDir(THREE_DIR, reqPath.slice('/vendor/three/'.length), res);
  }
  const clean = reqPath === '/' ? 'index.html' : reqPath;
  return serveFromDir(PUBLIC_DIR, clean, res);
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url || '/', `http://${HOST}:${PORT}`);

  if (reqUrl.pathname === '/api/yt-search') {
    const q = (reqUrl.searchParams.get('q') || '').trim();
    if (!q) return sendJson(res, 400, { error: 'Missing query parameter q' });
    try {
      const data = await handleYtSearch(q);
      return sendJson(res, 200, data);
    } catch (err) {
      return sendJson(res, 502, { error: err.message, query: q, results: [] });
    }
  }

  if (reqUrl.pathname === '/api/web-search') {
    const q = (reqUrl.searchParams.get('q') || '').trim();
    if (!q) return sendJson(res, 400, { error: 'Missing query parameter q' });
    try {
      const data = await handleWebSearch(q);
      return sendJson(res, 200, data);
    } catch (err) {
      return sendJson(res, 502, { error: err.message, query: q, results: [] });
    }
  }

  if (reqUrl.pathname === '/api/page-preview') {
    const target = (reqUrl.searchParams.get('url') || '').trim();
    if (!target) return sendJson(res, 400, { error: 'Missing query parameter url' });
    try {
      const data = await handlePagePreview(target);
      return sendJson(res, 200, data);
    } catch (err) {
      const status = err.message.includes('blocked') || err.message.includes('Invalid') ? 400 : 502;
      return sendJson(res, status, { error: err.message, embeddable: false });
    }
  }

  return serveStatic(reqUrl.pathname, res);
});

server.listen(PORT, HOST, () => {
  console.log(`Stellar Fluid Visualizer listening at http://${HOST}:${PORT}`);
});
