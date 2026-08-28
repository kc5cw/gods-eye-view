import { readFileSync, writeFileSync } from 'node:fs';
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
for (const name of ['docs/index.html', 'README.md']) {
  const path = new URL('../' + name, import.meta.url), before = readFileSync(path, 'utf8');
  const after = before.replace(/<!-- HAM_VERSION -->.*?<!-- \/HAM_VERSION -->/g, `<!-- HAM_VERSION -->${version}<!-- /HAM_VERSION -->`);
  if (after !== before) writeFileSync(path, after);
}
console.log(`Documentation version synchronized to ${version}`);
