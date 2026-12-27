import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const failures = [];
const fail = (msg) => failures.push(msg);

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}
function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}
function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}
function checkPattern(text, pattern, label, file, flags = 'i') {
  const re = new RegExp(pattern.source, flags.includes('g') ? flags : flags + 'g');
  let match;
  while ((match = re.exec(text))) {
    fail(`${file}:${lineOf(text, match.index)} ${label}: ${match[0].replace(/\s+/g, ' ').slice(0, 80)}`);
    if (match[0].length === 0) re.lastIndex += 1;
  }
}

const stylesRel = 'src/styles.css';
const styles = read(stylesRel);
const distPath = path.join(root, 'dist', 'index.html');
let builtCss = '';
if (fs.existsSync(distPath)) {
  const html = fs.readFileSync(distPath, 'utf8');
  const m = html.match(/<style[^>]*>([\s\S]*?)<\/style>/i);
  if (m) builtCss = m[1];
}

const cssSources = [[stylesRel, styles]];
if (builtCss) cssSources.push(['dist/index.html <style>', builtCss]);

for (const [file, css] of cssSources) {
  checkPattern(css, /(linear|radial|conic)-gradient\s*\(/, 'gradient', file);
  checkPattern(css, /filter\s*:[^;}]*\bblur\s*\(/, 'blur filter', file);
  checkPattern(css, /backdrop-filter\s*:/, 'backdrop blur filter', file);
  checkPattern(css, /text-shadow\s*:/, 'text glow/shadow', file);
  checkPattern(css, /drop-shadow\s*\(/, 'drop-shadow glow', file);
  checkPattern(css, /@keyframes\s+[a-z0-9_-]*(pulse|blink|flash)/, 'pulsing keyframes', file);
  checkPattern(css, /animation[^;}]*\binfinite\b/, 'infinite animation', file);
  checkPattern(css, /text-transform\s*:\s*uppercase/, 'uppercase transform', file);
  checkPattern(css, /border-left(-color|-style|-width)?\s*:\s*(?!0(?:\s|;|$))/, 'left accent border', file);
  checkPattern(css, /border-inline-start\s*:/, 'left accent border', file);

  // Bordered containers would make any bordered child a nested border.
  const blocks = css.split('}');
  const containers = /(^|,)\s*\.(?:panel|overlay|hud|hud-money|hud-goal|hud-notice|hud-prompt|hud-held|drawer|tray|planner-body|planner-side|planner-stage|upgrades-body|upgrades-list|upgrades-detail|howto-body|howto-nav|howto-content)(?![\w-])[^{]*$/;
  for (const block of blocks) {
    const brace = block.indexOf('{');
    if (brace < 0) continue;
    const selector = block.slice(0, brace).trim().split('\n').pop() ?? '';
    const body = block.slice(brace + 1);
    if (containers.test(selector) && /\bborder\s*:\s*(?!0(?:\s|;|$))/.test(body)) {
      fail(`${file}: container has a border (risks nested borders): ${selector}`);
    }
  }
}

// UI source checks.
const uiFiles = walk(path.join(root, 'src', 'ui')).filter((f) => f.endsWith('.ts') && !f.endsWith('.d.ts'));
for (const file of uiFiles) {
  const rel = path.relative(root, file);
  const text = fs.readFileSync(file, 'utf8');
  checkPattern(text, /toUpperCase\s*\(/, 'uppercase transform', rel);
  checkPattern(text, /text-transform\s*:\s*uppercase/, 'uppercase transform', rel);
  checkPattern(text, /\bIconSparkles\b|\bsparkle\b/i, 'sparkle icon', rel);
  checkPattern(text, /[✨✦⭐]/, 'sparkle glyph', rel, 'u');
  checkPattern(text, /type\s*=\s*["']text["']/, 'text input', rel);
  if (rel !== 'src/ui/copy.ts') {
    checkPattern(text, /[Oo]rder\s+0\d/, 'zero-padded order label', rel);
  }
  // Every raw <button> must carry an aria-label or visible content.
  const buttonRe = /<button\b([^>]*)>([\s\S]*?)<\/button>/g;
  let bm;
  while ((bm = buttonRe.exec(text))) {
    if (!/\baria-label\s*=/.test(bm[1]) && bm[2].replace(/\s+/g, '') === '') {
      fail(`${rel}:${lineOf(text, bm.index)} button has no label`);
    }
    if (/\bclass\s*=\s*["'][^"']*\bbtn\b/.test(bm[1])) {
      // Shared button markup is checked through the component.
    }
  }
  // UI copy must come from copy.ts: no literal text inside HTML element bodies.
  if (rel === 'src/ui/screens.ts' || rel === 'src/ui/components.ts' || rel === 'src/ui/minigames.ts') {
    const textNodeRe = />([A-Za-z][A-Za-z0-9 ,.!?:'’-]*[A-Za-z0-9.!?])</g;
    let tm;
    while ((tm = textNodeRe.exec(text))) {
      fail(`${rel}:${lineOf(text, tm.index)} literal UI text outside copy.ts: "${tm[1].slice(0, 40)}"`);
    }
    const mixedRe = />\s*[A-Za-z][A-Za-z ,.!?:'’-]*\$\{/g;
    let mm;
    while ((mm = mixedRe.exec(text))) {
      fail(`${rel}:${lineOf(text, mm.index)} literal UI text outside copy.ts: "${mm[0].slice(0, 40)}"`);
    }
    const attrTextRe = /\b(aria-label|title|placeholder)\s*=\s*["']([^"']*[A-Za-z][^"']*)["']/g;
    let am;
    while ((am = attrTextRe.exec(text))) {
      if (am[2].includes('${')) continue;
      fail(`${rel}:${lineOf(text, am.index)} literal ${am[1]} text outside copy.ts: "${am[2].slice(0, 40)}"`);
    }
  }
}

// Copy lint: zero-padded numbered labels in copy.
const copyText = read('src/ui/copy.ts');
checkPattern(copyText, /\b0\d\b/, 'zero-padded number in copy', 'src/ui/copy.ts');

// Player-facing UI must route through the shared overlay shell.
const indexHtml = read('index.html');
if ((indexHtml.match(/id="overlay"/g) ?? []).length !== 1) {
  fail('index.html must contain exactly one #overlay dialog root.');
}
const componentsText = read('src/ui/components.ts');
if (!/role="dialog"/.test(componentsText)) fail('Shared Overlay component must render role="dialog".');
for (const file of uiFiles) {
  const rel = path.relative(root, file);
  const text = fs.readFileSync(file, 'utf8');
  if (rel !== 'src/ui/components.ts' && /role="dialog"/.test(text)) {
    fail(`${rel} renders its own dialog instead of the shared Overlay.`);
  }
}

if (failures.length) {
  for (const f of failures) console.error(`FAIL: ${f}`);
  process.exit(1);
}
console.log('UI audit passed.');
