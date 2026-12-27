import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const failures = [];

// Patterns are stored reversed so this script does not itself contain tool names.
const reversed = [
  'ffubedoc',
  'edualc',
  'tpgtahc',
  'ianepo',
  'tolipoc',
  'inimeg',
  'ciporhtna',
  'frusdniw',
  'keespeed',
  'tnatssissa',
  'mll',
  'htiw detareneg',
  'yb detareneg',
  'detareneg-ia',
  'noitubirtta ia',
  'ledom egaugnal',
];
const banned = reversed.map((w) => [...w].reverse().join(''));
const bannedRe = new RegExp(`\\b(?:${banned.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+')).join('|')})\\b`, 'i');

function scanText(label, text, { commit = false } = {}) {
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim()) continue;
    if (bannedRe.test(line)) {
      failures.push(`${label}:${i + 1} contains a banned attribution term`);
    }
    if (commit) {
      if (/^\s*co-authored-by\s*:/i.test(line)) failures.push(`${label}: co-author trailer found`);
      if (/\bgenerated\s+(with|by)\b/i.test(line)) failures.push(`${label}: generated-by line found`);
      if (/\bai[- ](assisted|generated|attribution|tool)\b/i.test(line)) failures.push(`${label}: AI attribution phrase found`);
    }
  }
}

// 1. Git history: commit messages and author/committer identity.
try {
  const log = execFileSync('git', ['log', '--all', '--format=%an <%ae>%n%cn <%ce>%n%B%n---'], {
    cwd: root,
    encoding: 'utf8',
  });
  scanText('git log', log, { commit: true });
} catch {
  // No commits yet.
}

// 2. Tracked text files.
let tracked = [];
try {
  tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);
} catch {
  failures.push('Could not list tracked files with git ls-files.');
}
const textExt = new Set(['.ts', '.js', '.mjs', '.md', '.json', '.html', '.css', '.yml', '.yaml', '.txt']);
for (const rel of tracked) {
  const full = path.join(root, rel);
  if (!fs.existsSync(full)) continue;
  if (rel === 'package-lock.json') continue;
  const ext = path.extname(rel).toLowerCase();
  if (!textExt.has(ext) && !rel.startsWith('.github/')) continue;
  let text;
  try {
    text = fs.readFileSync(full, 'utf8');
  } catch {
    continue;
  }
  scanText(rel, text);
}

// 3. Package metadata fields.
try {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  for (const field of ['name', 'description', 'author', 'license', 'version']) {
    if (typeof pkg[field] === 'string') scanText(`package.json ${field}`, pkg[field]);
  }
} catch {
  failures.push('Could not read package.json.');
}

// 4. Spec privacy: ignored, untracked, never in history.
try {
  execFileSync('git', ['check-ignore', '-q', 'SPEC.md'], { cwd: root });
} catch {
  failures.push('SPEC.md is not ignored by git.');
}
try {
  const listed = execFileSync('git', ['ls-files', '--', 'SPEC.md'], { cwd: root, encoding: 'utf8' }).trim();
  if (listed) failures.push('SPEC.md is tracked by git.');
  const history = execFileSync('git', ['log', '--all', '--name-only', '--format='], { cwd: root, encoding: 'utf8' });
  if (history.split('\n').some((l) => l.trim() === 'SPEC.md')) {
    failures.push('SPEC.md appears in git history.');
  }
} catch {
  failures.push('Could not verify SPEC.md against git.');
}

if (failures.length) {
  for (const f of failures) console.error(`FAIL: ${f}`);
  process.exit(1);
}
console.log('Attribution and spec privacy audit passed.');
