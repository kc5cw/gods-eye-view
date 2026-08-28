// Run before publishing. Only reports paths/categories, never secret values.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const paths = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const checks = [
  ['Google API credential', /AIza[0-9A-Za-z_-]{35}/],
  ['GitHub credential', /(?:gh[pousr]_[0-9A-Za-z]{30,}|github_pat_[0-9A-Za-z_]{40,})/],
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----\r?\n[A-Za-z0-9+/]{20}/],
  ['OpenAI credential', /\bsk-(?:proj-)?[A-Za-z0-9_-]{40,}/],
  ['private deployment identity', /\/Users\/curtishays|\b10\.0\.0\.(?:88|150)\b/],
];
const findings = [];
for (const path of new Set(paths)) {
  if (/(?:^|\/)(?:\.env(?:\..+)?|\.npm|\.local-notes|backups)(?:\/|$)/.test(path) && !path.endsWith('.env.example')) findings.push([path, 'private file included']);
  const stat = fs.statSync(path); if (!stat.isFile() || stat.size > 4_000_000) continue;
  const bytes = fs.readFileSync(path); if (bytes.subarray(0, 4096).includes(0)) continue;
  const text = bytes.toString('utf8');
  for (const [kind, pattern] of checks) if (pattern.test(text)) findings.push([path, kind]);
}
if (findings.length) {
  for (const [path, kind] of findings) console.error(`${path}: ${kind}`);
  process.exitCode = 1;
} else console.log(`Publication checks passed for ${new Set(paths).size} files. This is a targeted guard, not a complete secret audit.`);
