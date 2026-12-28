#!/usr/bin/env node

/* global document, window, DragEvent, DataTransfer, PointerEvent */

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const contentScriptPath = path.join(rootDir, 'dist', 'extension', 'content-script.js');

const TEST_HTML = `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { margin: 0; padding: 20px; font-family: sans-serif; }
    .player {
      position: relative;
      width: 640px;
      height: 360px;
      background: #000;
    }
    .player video {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
    }
    .ytp-chrome-bottom {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      height: 70px;
      z-index: 10;
    }
    .ytp-progress-bar {
      position: relative;
      width: 100%;
      height: 20px;
      background: rgba(255, 255, 255, 0.3);
    }
    .ytp-scrubber-button {
      width: 24px;
      height: 24px;
      background: red;
    }
    .ytp-volume-panel {
      width: 60px;
      height: 20px;
      background: #999;
      display: inline-block;
    }
    .ytp-play-button {
      width: 40px;
      height: 24px;
    }
    .custom-scrubber {
      width: 30px;
      height: 20px;
      background: yellow;
      display: inline-block;
    }
    .prevented-overlay {
      position: absolute;
      left: 20px;
      top: 20px;
      width: 80px;
      height: 40px;
      background: rgba(255, 255, 255, 0.2);
      z-index: 10;
    }
    .caption-text {
      position: absolute;
      left: 140px;
      top: 20px;
      color: #fff;
      z-index: 10;
    }
    .gallery {
      margin-top: 24px;
      display: flex;
      gap: 16px;
      align-items: center;
    }
    .gallery img {
      width: 120px;
      height: 90px;
      display: block;
    }
  </style>
</head>
<body>
  <div id="movie_player" class="player">
    <video id="main-video" src="https://example.com/video.mp4" draggable="true"></video>
    <div id="prevented-overlay" class="prevented-overlay" draggable="true"></div>
    <div id="caption-text" class="caption-text">Sample video subtitle</div>
    <div class="ytp-chrome-bottom">
      <div id="yt-progress" class="ytp-progress-bar" role="slider" draggable="true">
        <div id="yt-scrubber" class="ytp-scrubber-button" draggable="true"></div>
      </div>
      <div id="yt-volume" class="ytp-volume-panel" role="slider" draggable="true"></div>
      <input id="native-range" type="range" min="0" max="100" value="50" />
      <button id="play-btn" class="ytp-play-button" type="button" draggable="true">Play</button>
      <div id="custom-scrubber" class="custom-scrubber" draggable="true"></div>
    </div>
  </div>

  <div class="gallery">
    <img id="plain-img" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='90'%3E%3Crect width='120' height='90' fill='%233b82f6'/%3E%3C/svg%3E" />
    <a id="link-wrap" href="https://example.com/item">
      <img id="linked-img" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='90'%3E%3Crect width='120' height='90' fill='%2310b981'/%3E%3C/svg%3E" />
    </a>
    <button id="button-wrap" type="button">
      <img id="button-img" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='90'%3E%3Crect width='120' height='90' fill='%23f59e0b'/%3E%3C/svg%3E" />
    </button>
  </div>

  <script>
    document.getElementById('prevented-overlay').addEventListener('dragstart', (event) => {
      event.preventDefault();
    });
  </script>
</body>
</html>`;

async function launchBrowser() {
  try {
    return await chromium.launch({ headless: true });
  } catch {
    return chromium.launch({ headless: true, channel: 'chrome' });
  }
}

async function run() {
  const contentScript = await readFile(contentScriptPath, 'utf8');
  const browser = await launchBrowser();

  try {
    const context = await browser.newContext({ viewport: { width: 1000, height: 800 } });
    const page = await context.newPage();

    await page.setContent(TEST_HTML, { waitUntil: 'load' });
    await page.evaluate(() => {
      const storageState = {
        serpentDragRadialMenuEnabled: true,
        serpentDragRadialMenuTrigger: 'always',
      };
      const storageListeners = [];
      const runtimeMessages = [];
      window.__serpentTest = {
        runtimeMessages,
        setSyncStorage(patch) {
          const changes = {};
          for (const [key, newValue] of Object.entries(patch)) {
            changes[key] = { oldValue: storageState[key], newValue };
            storageState[key] = newValue;
          }
          for (const listener of storageListeners) {
            listener(changes, 'sync');
          }
        },
        resetMessages() {
          runtimeMessages.length = 0;
        },
      };

      const chromeMock = {
        runtime: {
          id: 'test-extension-id',
          lastError: null,
          onConnect: { addListener() {} },
          onMessage: { addListener() {} },
          sendMessage(message, callback) {
            runtimeMessages.push(message);
            let response = { ok: true };
            if (message?.type === 'serpent-connection-status') {
              response = { kind: 'connected' };
            } else if (message?.type === 'serpent-list-folders') {
              response = {
                kind: 'ok',
                targetKind: 'folder',
                libraryDisplayName: 'TestLib',
                folders: [{ id: 'f1', name: 'Inbox', path: 'Inbox', parentId: null }],
                recentFolderIds: [],
                recentBrowsedFolderIds: [],
              };
            }
            if (typeof callback === 'function') {
              queueMicrotask(() => callback(response));
              return undefined;
            }
            return Promise.resolve(response);
          },
        },
        storage: {
          sync: {
            get(keys, callback) {
              const result = {};
              if (typeof keys === 'string') {
                result[keys] = storageState[keys];
              } else if (Array.isArray(keys)) {
                for (const key of keys) result[key] = storageState[key];
              } else {
                Object.assign(result, storageState);
              }
              if (typeof callback === 'function') {
                queueMicrotask(() => callback(result));
                return undefined;
              }
              return Promise.resolve(result);
            },
            set(values, callback) {
              window.__serpentTest.setSyncStorage(values);
              if (typeof callback === 'function') {
                queueMicrotask(() => callback());
                return undefined;
              }
              return Promise.resolve();
            },
          },
          onChanged: {
            addListener(listener) {
              storageListeners.push(listener);
            },
          },
        },
      };

      Object.defineProperty(window, 'chrome', {
        value: chromeMock,
        configurable: true,
      });
    });

    await page.addScriptTag({ content: contentScript });
    await page.waitForTimeout(50);

    async function dispatchDragStart(selector, options = {}) {
      return page.evaluate(async ({ sel, opts }) => {
        window.__serpentTest.resetMessages();
        let target;
        if (opts.textNode) {
          target = document.querySelector(sel).firstChild;
        } else {
          target = document.querySelector(sel);
        }
        const rectEl = target.nodeType === 3 ? target.parentElement : target;
        const rect = rectEl.getBoundingClientRect();
        const clientX = opts.clientX ?? Math.round(rect.left + rect.width / 2);
        const clientY = opts.clientY ?? Math.round(rect.top + rect.height / 2);
        const event = new DragEvent('dragstart', {
          bubbles: true,
          cancelable: true,
          composed: true,
          clientX,
          clientY,
          altKey: Boolean(opts.altKey),
          shiftKey: Boolean(opts.shiftKey),
          dataTransfer: new DataTransfer(),
        });
        target.dispatchEvent(event);
        await new Promise((resolve) => setTimeout(resolve, 60));

        const host = document.querySelector('[data-serpent-radial-menu="true"]');
        const menuOpen = Boolean(host?.shadowRoot?.querySelector('.tree-host'));
        return {
          menuOpen,
          messages: window.__serpentTest.runtimeMessages.map((m) => m?.type),
        };
      }, { sel: selector, opts: options });
    }

    async function closeWithDragEnd() {
      await page.evaluate(async () => {
        document.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true }));
        await new Promise((resolve) => setTimeout(resolve, 30));
      });
    }

    // 1-7: Non-media interactive controls & cancelled drags must NOT open the menu.
    const blockedCases = [
      { label: 'YouTube scrubber button inside [role="slider"]', selector: '#yt-scrubber' },
      { label: 'YouTube progress bar [role="slider"]', selector: '#yt-progress' },
      { label: 'YouTube volume panel [role="slider"]', selector: '#yt-volume' },
      { label: 'Native input[type="range"] over video', selector: '#native-range' },
      { label: 'Player play button over video', selector: '#play-btn' },
      { label: 'Custom draggable scrubber without ARIA role over video', selector: '#custom-scrubber' },
      { label: 'Overlay whose dragstart called preventDefault()', selector: '#prevented-overlay' },
      { label: 'Selected text node over video', selector: '#caption-text', options: { textNode: true } },
    ];

    for (const testCase of blockedCases) {
      const result = await dispatchDragStart(testCase.selector, testCase.options);
      assert.equal(result.menuOpen, false, `Expected menu NOT to open for: ${testCase.label}`);
      assert.deepEqual(
        result.messages,
        [],
        `Expected no runtime messages for: ${testCase.label}, got ${JSON.stringify(result.messages)}`,
      );
      console.log(`✔ skipped: ${testCase.label}`);
    }

    // 8-11: Genuine media drags MUST still open the menu.
    const allowedCases = [
      { label: 'Plain <img>', selector: '#plain-img' },
      { label: '<img> inside <a>', selector: '#linked-img' },
      { label: '<img> inside <button>', selector: '#button-img' },
      { label: 'Direct <video> drag', selector: '#main-video', options: { clientX: 400, clientY: 160 } },
    ];

    for (const testCase of allowedCases) {
      const result = await dispatchDragStart(testCase.selector, testCase.options);
      assert.equal(result.menuOpen, true, `Expected menu to open for: ${testCase.label}`);
      await closeWithDragEnd();
      console.log(`✔ opened: ${testCase.label}`);
    }

    // 12: Safety close on pointerup if dragend never fires.
    const opened = await dispatchDragStart('#plain-img');
    assert.equal(opened.menuOpen, true, 'Expected menu to open before pointerup safety test');
    const stillOpenAfterPointerUp = await page.evaluate(async () => {
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 30));
      const host = document.querySelector('[data-serpent-radial-menu="true"]');
      return Boolean(host?.shadowRoot?.querySelector('.tree-host'));
    });
    assert.equal(stillOpenAfterPointerUp, false, 'Expected menu to close on pointerup without needing Esc');
    console.log('✔ safety close: pointerup closes menu without needing Esc');

    // 13: Modifier trigger modes.
    await page.evaluate(() => {
      window.__serpentTest.setSyncStorage({ serpentDragRadialMenuTrigger: 'require-alt' });
    });
    assert.equal((await dispatchDragStart('#plain-img', { altKey: false })).menuOpen, false);
    assert.equal((await dispatchDragStart('#plain-img', { altKey: true })).menuOpen, true);
    await closeWithDragEnd();

    await page.evaluate(() => {
      window.__serpentTest.setSyncStorage({ serpentDragRadialMenuTrigger: 'skip-alt' });
    });
    assert.equal((await dispatchDragStart('#plain-img', { altKey: true })).menuOpen, false);
    assert.equal((await dispatchDragStart('#plain-img', { altKey: false })).menuOpen, true);
    await closeWithDragEnd();
    console.log('✔ modifier trigger modes: require-alt and skip-alt work live');
  } finally {
    await browser.close();
  }
}

await run();
