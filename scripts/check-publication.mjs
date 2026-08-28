// Run before publishing. Only reports paths/categories, never secret values.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const paths = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const checks = [
  ['Google API credential', /AIza[0-9A-Za-z_-]{35}/],
  ['GitHub credential', /(?:gh[pousr]_[0-9A-Za-z]{30,}|github_pat_[0-9A-Za-z_]{40,})/],
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----\r?\n[A-Za-z0-9+/]{20}/],
  ['OpenAI credential', /\bsk-(?:proj-)?[A-Za-z0-9_-]{40,}/],
  ['private deployment URL or home path', /\/Users\/[A-Za-z0-9._-]+\/|https?:\/\/(?:10\.(?:\d{1,3}\.){2}\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/],
];
const findings = [];
for (const path of new Set(paths)) {
  if (/(?:^|\/)(?:\.env(?:\..+)?|\.npm|\.local-notes|backups)(?:\/|$)/.test(path) && !path.endsWith('.env.example')) findings.push([path, 'private file included']);
  const stat = fs.statSync(path); if (!stat.isFile() || stat.size > 4_000_000) continue;
  const bytes = fs.readFileSync(path); if (bytes.subarray(0, 4096).includes(0)) continue;
  const text = bytes.toString('utf8');
  for (const [kind, pattern] of checks) {
    // These two upstream SSRF-rejection fixtures are deliberately non-public
    // addresses, not deployment configuration. Other matches still fail.
    const candidate = kind === 'private deployment URL or home path' && ['src/data/radioProxy.test.mjs', 'scripts/check-publication.mjs'].includes(path)
      ? text.replaceAll('https://10.0.0.1/private', 'https://example.invalid/private').replaceAll('https://192.168.1.1/private', 'https://example.invalid/private') : text;
    if (pattern.test(candidate)) findings.push([path, kind]);
  }
}
if (findings.length) {
  for (const [path, kind] of findings) console.error(`${path}: ${kind}`);
  process.exitCode = 1;
} else console.log(`Publication checks passed for ${new Set(paths).size} files. This is a targeted guard, not a complete secret audit.`);
