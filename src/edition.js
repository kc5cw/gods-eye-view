import packageInfo from '../package.json';

export const HAM_VERSION = packageInfo.version;
export function installEditionBranding() {
  for (const node of document.querySelectorAll('[data-ham-version]')) node.textContent = `HAM RADIO v${HAM_VERSION}`;
  document.title = `God's Eye View · HAM RADIO v${HAM_VERSION}`;
}
