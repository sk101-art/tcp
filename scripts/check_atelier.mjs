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
if (violations.length > 0) {
  console.error(`Atelier check failed (${violations.length} violations):`);
  for (const v of violations.slice(0, 40)) console.error('  ' + v);
  process.exit(1);
}
console.log('Atelier check passed: 0 banned dark/neon styles.');
