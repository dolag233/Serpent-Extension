import browser from 'webextension-polyfill';

import {
  readShortcutBindings,
  SHORTCUT_BINDINGS_KEY,
  shortcutBindingsFromStored,
  type ShortcutBindings,
  type ShortcutCommandId,
} from './preferences';
import { bindExtensionSettings } from './settings-form';
import { formatShortcutLabel } from './shortcuts';

bindExtensionSettings();

const statusEl = document.getElementById('status');

const POPUP_CAPTURE_LABELS: ReadonlyArray<{
  buttonId: string;
  command: ShortcutCommandId;
  baseTitle: string;
}> = [
  { buttonId: 'batch-save', command: 'batch-save', baseTitle: '批量收藏此页' },
  { buttonId: 'capture-visible', command: 'capture-visible', baseTitle: '截取可见区域' },
  { buttonId: 'capture-area', command: 'capture-area', baseTitle: '截取区域' },
  { buttonId: 'capture-element', command: 'capture-element', baseTitle: '截取元件' },
  { buttonId: 'capture-page', command: 'capture-page', baseTitle: '整页截图' },
];

function updateCaptureButtonTitles(bindings: ShortcutBindings): void {
  for (const item of POPUP_CAPTURE_LABELS) {
    const el = document.getElementById(item.buttonId);
    if (el) {
      el.title = formatShortcutLabel(item.baseTitle, bindings[item.command]);
    }
  }
}

void readShortcutBindings().then(updateCaptureButtonTitles);
browser.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'sync') return;
  const change = changes[SHORTCUT_BINDINGS_KEY];
  if (change) {
    updateCaptureButtonTitles(shortcutBindingsFromStored(change.newValue));
  }
});

document.getElementById('open-extension-options')?.addEventListener('click', () => {
  void browser.runtime.openOptionsPage().then(() => {
    window.close();
  }).catch(() => {});
});

async function runOnPage(message: Record<string, unknown>): Promise<void> {
  const tabs = await browser.tabs.query({ active: true, currentWindow: true });
  const tabId = tabs[0]?.id;
  if (tabId == null) {
    if (statusEl) statusEl.textContent = '没有可用的页面';
    return;
  }
  try {
    await browser.tabs.sendMessage(tabId, message, { frameId: 0 });
    window.close();
  } catch {
    if (statusEl) statusEl.textContent = '这个页面不能使用采集功能';
  }
}

document.getElementById('batch-save')?.addEventListener('click', () => {
  void runOnPage({ type: 'serpent-open-batch' });
});
document.getElementById('capture-visible')?.addEventListener('click', () => {
  void runOnPage({ type: 'serpent-start-capture', mode: 'visible' });
});
document.getElementById('capture-area')?.addEventListener('click', () => {
  void runOnPage({ type: 'serpent-start-capture', mode: 'area' });
});
document.getElementById('capture-element')?.addEventListener('click', () => {
  void runOnPage({ type: 'serpent-start-capture', mode: 'element' });
});
document.getElementById('capture-page')?.addEventListener('click', () => {
  void runOnPage({ type: 'serpent-start-capture', mode: 'page' });
});
