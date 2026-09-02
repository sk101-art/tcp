import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('client/src');
const extensions = new Set(['.ts', '.tsx', '.css']);
const replacements = [
  ['#4F3F2F', '#090909'],
  ['#5B5E60', '#1E1E1E'],
  ['#EFE7D2', '#FFFFFF'],
  ['#DCCEC2', '#00E5FF'],
  ['rgba(79,63,47,', 'rgba(9,9,9,'],
  ['rgba(91,94,96,', 'rgba(30,30,30,'],
  ['rgba(239,231,210,', 'rgba(255,255,255,'],
  ['rgba(220,206,194,', 'rgba(0,229,255,'],
];

function walk(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(fullPath) : [fullPath];
  });
}

for (const filePath of walk(root).filter((file) => extensions.has(path.extname(file)))) {
  const before = fs.readFileSync(filePath, 'utf8');
  const after = replacements.reduce((value, [from, to]) => value.split(from).join(to), before);
  if (after !== before) fs.writeFileSync(filePath, after);
}
