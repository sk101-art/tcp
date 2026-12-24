import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve('ui/client/src');
const BANNED = [
  'bg-black',
  'bg-zinc-9',
  'bg-neutral-9',
  'bg-gray-9',
  'text-cyan',
  'text-teal-3',
  'shadow-[0_0_',
  '#00E5FF',
  '#0A0A0A',
  '#111',
  'rgba(0,0,0,0.8',
  'text-neutral-100',
  'text-neutral-200',
  'text-neutral-300',
  'text-neutral-400',
  'text-zinc-100',
  'text-zinc-200',
  'text-zinc-300',
  'text-zinc-400',
  'text-gray-100',
  'text-gray-200',
  'text-gray-300',
  'text-gray-400',
  'text-slate-100',
  'text-slate-200',
  'text-slate-300',
  'text-slate-400',
];

const ALLOWLIST = new Set(['tokens.css']);
const violations = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (/\.(tsx?|css)$/.test(entry.name) && !ALLOWLIST.has(entry.name)) {
      const text = fs.readFileSync(full, 'utf8');
      const lines = text.split(/\r?\n/);
      lines.forEach((line, idx) => {
        for (const pat of BANNED) {
          if (line.includes(pat)) {
            violations.push(`${path.relative(process.cwd(), full)}:${idx + 1}: ${pat}`);
          }
        }
      });
    }
  }
}

walk(ROOT);

// Every var(--x) used in components must be defined in tokens.css / index.css
// (undefined tokens silently fall back to inherited colour = pale, unreadable text).
const IGNORE_VAR = /^--(radix-|tw-|sidebar-|spacing|popover|border$|accent$)/;
const defined = new Set();
for (const f of ['styles/tokens.css', 'index.css']) {
  const css = fs.readFileSync(path.join(ROOT, f), 'utf8');
  for (const m of css.matchAll(/(--[a-z0-9-]+)\s*:/g)) defined.add(m[1]);
}
function walkVars(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (entry.name !== 'ui') walkVars(full); continue; }
    if (!/\.tsx?$/.test(entry.name)) continue;
    const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      for (const m of line.matchAll(/var\((--[a-z0-9-]+)/g)) {
        if (!defined.has(m[1]) && !IGNORE_VAR.test(m[1])) {
          violations.push(`${path.relative(process.cwd(), full)}:${idx + 1}: undefined token ${m[1]}`);
        }
      }
      if (/<h[1-4][^>]*font-mono/.test(line)) {
        violations.push(`${path.relative(process.cwd(), full)}:${idx + 1}: monospace heading`);
      }
    });
  }
}
walkVars(ROOT);

if (violations.length > 0) {
  console.error(`Atelier check failed (${violations.length} violations):`);
  for (const v of violations.slice(0, 40)) console.error('  ' + v);
  process.exit(1);
}
console.log('Atelier check passed: 0 banned dark/neon styles.');
