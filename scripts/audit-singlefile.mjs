import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const distPath = path.join(root, 'dist', 'index.html');
const failures = [];
const warnings = [];

function fail(message) {
  failures.push(message);
}
function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

if (!fs.existsSync(distPath)) {
  fail('dist/index.html is missing. Run npm run build first.');
} else {
  const html = fs.readFileSync(distPath, 'utf8');
  const bytes = Buffer.byteLength(html, 'utf8');
  const kb = (bytes / 1024).toFixed(1);
  if (bytes > 2.5 * 1024 * 1024) fail(`dist/index.html is ${kb} KB, above the 2.5 MB hard cap.`);
  else if (bytes > 1.5 * 1024 * 1024) warnings.push(`dist/index.html is ${kb} KB, above the 1.5 MB target.`);
  else console.log(`Single file size: ${kb} KB`);

  const cspMatch = html.match(/<meta[^>]+http-equiv=["']Content-Security-Policy["'][^>]*>/i);
  if (!cspMatch) {
    fail('CSP meta tag is missing from dist/index.html.');
  } else {
    const required = [
      "default-src 'none'",
      "script-src 'unsafe-inline'",
      "style-src 'unsafe-inline'",
      'img-src data: blob:',
      'media-src data: blob:',
      "connect-src 'none'",
      "font-src 'none'",
    ];
    for (const part of required) {
      if (!cspMatch[0].includes(part)) fail(`CSP is missing: ${part}`);
    }
  }

  if (/<script\b[^>]*\bsrc\s*=/i.test(html)) fail('dist/index.html has an external script reference.');
  if (/<link\b[^>]*\brel\s*=\s*["']?stylesheet/i.test(html)) fail('dist/index.html has an external stylesheet link.');
  if (/<link\b[^>]*\bhref\s*=/i.test(html)) fail('dist/index.html has a link href.');
  if (/@import\b/i.test(html)) fail('Built CSS contains @import.');
  if (/url\(\s*["']?https?:/i.test(html)) fail('Built CSS references a remote URL.');
  if (/<script\b[^>]*\bsrc\s*=\s*["']https?:/i.test(html)) fail('Built HTML loads a remote script.');
  if (/<input\b[^>]*\btype\s*=\s*["']text["']/i.test(html)) fail('Built HTML has a text input.');
  if (/<a\b[\s>]/i.test(html) || /\bhref\s*=/i.test(html)) fail('Built HTML has a link.');
  if (/<iframe\b/i.test(html)) fail('Built HTML has an iframe.');
}

// App source must not use network APIs or text inputs or links in the UI.
const srcFiles = walk(path.join(root, 'src'));
const networkPatterns = [
  [/\bfetch\s*\(/, 'fetch()'],
  [/\bXMLHttpRequest\b/, 'XMLHttpRequest'],
  [/\bWebSocket\b/, 'WebSocket'],
  [/\bsendBeacon\b/, 'sendBeacon'],
  [/\bEventSource\b/, 'EventSource'],
  [/\bimportScripts\b/, 'importScripts'],
];
for (const file of srcFiles) {
  if (!file.endsWith('.ts') && !file.endsWith('.css')) continue;
  const text = fs.readFileSync(file, 'utf8');
  const rel = path.relative(root, file);
  for (const [pattern, name] of networkPatterns) {
    if (pattern.test(text)) fail(`${rel} uses ${name}.`);
  }
  if (/\btype\s*=\s*["']text["']/.test(text)) fail(`${rel} has a text input.`);
}
const uiDir = path.join(root, 'src', 'ui');
for (const file of walk(uiDir)) {
  const text = fs.readFileSync(file, 'utf8');
  const rel = path.relative(root, file);
  if (/<a\b[\s>]/i.test(text)) fail(`${rel} renders an anchor link.`);
  if (/\bhref\s*=/.test(text)) fail(`${rel} has an href.`);
}

if (warnings.length) for (const w of warnings) console.warn(`WARN: ${w}`);
if (failures.length) {
  for (const f of failures) console.error(`FAIL: ${f}`);
  process.exit(1);
}
console.log('Single-file audit passed.');
