import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve('ui/client/src');

const REPLACEMENTS = [
  // Light text on porcelain -> semantic ink tokens
  [/\btext-white\b/g, 'text-[var(--ink-1)]'],
  [/\btext-(?:neutral|zinc|gray|slate)-(?:50|100|200)\b/g, 'text-[var(--ink-1)]'],
  [/\btext-(?:neutral|zinc|gray|slate)-(?:300|400)\b/g, 'text-[var(--ink-2)]'],
  [/\btext-(?:cyan|teal|sky)-(?:200|300|400|500)\b/g, 'text-[var(--cobalt)]'],
  [/\btext-emerald-(?:200|300|400)\b/g, 'text-[#2F7F5F]'],
  [/\btext-amber-(?:200|300|400)\b/g, 'text-[#8A5D0B]'],
  [/\btext-rose-(?:200|300|400)\b/g, 'text-[#A63D2A]'],
  [/\btext-red-(?:200|300|400)\b/g, 'text-[#A63D2A]'],
  // Dark surfaces -> Atelier surfaces
  [/\bbg-(?:black|neutral-(?:800|900|950)|zinc-(?:800|900|950)|gray-(?:800|900|950)|slate-(?:800|900|950))(?:\/\d+)?\b/g, 'bg-[var(--surface-1)]'],
  [/\bborder-(?:zinc|neutral|gray|slate)-(?:700|800|900)\b/g, 'border-[var(--line-1)]'],
];

let changed = 0;
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full);
    else if (e.name.endsWith('.tsx')) {
      let s = fs.readFileSync(full, 'utf8');
      const orig = s;
      for (const [re, rep] of REPLACEMENTS) s = s.replace(re, rep);
      // Restore text-white on cobalt/primary/danger buttons
      s = s.replace(/(bg-\[var\(--(?:cobalt|accent)\)\][^"]*?)text-\[var\(--ink-1\)\]/g, '$1text-white');
      if (s !== orig) {
        fs.writeFileSync(full, s, 'utf8');
        changed++;
      }
    }
  }
}
walk(ROOT);
console.log(`codemod_text_colors: updated ${changed} files.`);
