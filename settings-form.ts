import browser from 'webextension-polyfill';

import {
  DEFAULT_SHORTCUT_BINDINGS,
  DRAG_RADIAL_MENU_ENABLED_KEY,
  DRAG_RADIAL_MENU_TRIGGER_KEY,
  dragRadialMenuEnabledFromStored,
  dragRadialMenuTriggerFromStored,
  FOCUS_APP_AFTER_SAVE_KEY,
  focusAppAfterSaveFromStored,
  NOTIFICATIONS_ENABLED_KEY,
  notificationsEnabledFromStored,
  PREFER_ORIGINAL_MEDIA_KEY,
  preferOriginalMediaFromStored,
  readPreferOriginalMedia,
  REVEAL_IN_LIBRARY_AFTER_SAVE_KEY,
  revealInLibraryAfterSaveFromStored,
  SAVE_TARGET_KIND_KEY,
  saveTargetKindFromStored,
  SHORTCUT_BINDINGS_KEY,
  shortcutBindingsFromStored,
  writeDragRadialMenuEnabled,
  writeDragRadialMenuTrigger,
  writeFocusAppAfterSave,
  writeNotificationsEnabled,
  writePreferOriginalMedia,
  writeRevealInLibraryAfterSave,
  writeSaveTargetKind,
  writeShortcutBindings,
  type SaveTargetKind,
  type ShortcutBindings,
  type ShortcutCommandId,
} from './preferences';
import {
  findConflictingShortcutCommand,
  SHORTCUT_COMMANDS,
  shortcutFromKeyboardEvent,
} from './shortcuts';

function setStatus(message: string, kind: 'success' | 'error' = 'success'): void {
  const statusEl = document.getElementById('status');
  if (!statusEl) return;
  statusEl.textContent = message;
  statusEl.dataset.kind = kind;
}

function bindToggle(
  checkbox: HTMLInputElement | null,
  write: (enabled: boolean) => Promise<void>,
): void {
  checkbox?.addEventListener('change', () => {
    void write(checkbox.checked).then(() => {
      setStatus('已保存');
    });
  });
}

function bindSaveTarget(radio: HTMLInputElement | null, kind: SaveTargetKind): void {
  radio?.addEventListener('change', () => {
    if (!radio.checked) return;
    void writeSaveTargetKind(kind).then(() => {
      setStatus('已保存');
    });
  });
}

/** 选项页与工具栏弹出面板共用同一组控件 id。 */
export function bindExtensionSettings(): void {
  const notificationsCheckbox = document.getElementById(
    'notifications-enabled',
  ) as HTMLInputElement | null;
  const focusAppCheckbox = document.getElementById(
    'focus-app-after-save',
  ) as HTMLInputElement | null;
  const revealInLibraryCheckbox = document.getElementById(
    'reveal-in-library-after-save',
  ) as HTMLInputElement | null;
  const dragRadialMenuCheckbox = document.getElementById(
    'drag-radial-menu-enabled',
  ) as HTMLInputElement | null;
  const dragRadialMenuTriggerSelect = document.getElementById(
    'drag-radial-menu-trigger',
  ) as HTMLSelectElement | null;
  const preferOriginalMediaCheckbox = document.getElementById(
    'prefer-original-media',
  ) as HTMLInputElement | null;
  const saveTargetFolderRadio = document.getElementById(
    'save-target-folder',
  ) as HTMLInputElement | null;
  const saveTargetCollectionRadio = document.getElementById(
    'save-target-collection',
  ) as HTMLInputElement | null;

  const syncDragTriggerDisabled = () => {
    if (!dragRadialMenuTriggerSelect || !dragRadialMenuCheckbox) return;
    dragRadialMenuTriggerSelect.disabled = !dragRadialMenuCheckbox.checked;
  };

  bindSaveTarget(saveTargetFolderRadio, 'folder');
  bindSaveTarget(saveTargetCollectionRadio, 'collection');
  bindToggle(notificationsCheckbox, writeNotificationsEnabled);
  bindToggle(focusAppCheckbox, writeFocusAppAfterSave);
  bindToggle(revealInLibraryCheckbox, writeRevealInLibraryAfterSave);
  bindToggle(dragRadialMenuCheckbox, writeDragRadialMenuEnabled);
  dragRadialMenuCheckbox?.addEventListener('change', syncDragTriggerDisabled);
  dragRadialMenuTriggerSelect?.addEventListener('change', () => {
    const trigger = dragRadialMenuTriggerFromStored(dragRadialMenuTriggerSelect.value);
    void writeDragRadialMenuTrigger(trigger).then(() => {
      setStatus('已保存');
    });
  });
  bindToggle(preferOriginalMediaCheckbox, writePreferOriginalMedia);

  let currentShortcuts: ShortcutBindings = { ...DEFAULT_SHORTCUT_BINDINGS };
  let recordingCommand: ShortcutCommandId | null = null;

  const renderShortcutButtons = () => {
    const keyButtons = document.querySelectorAll<HTMLButtonElement>('[data-shortcut-command]');
    for (const button of keyButtons) {
      const cmd = button.dataset.shortcutCommand as ShortcutCommandId | undefined;
      if (!cmd || !(cmd in currentShortcuts)) continue;
      const value = currentShortcuts[cmd];
      const isRecording = recordingCommand === cmd;
      button.classList.toggle('is-recording', isRecording);
      button.classList.toggle('is-empty', !isRecording && !value);
      button.textContent = isRecording
        ? '按下新快捷键…'
        : value || '未设置';
    }
    const clearButtons = document.querySelectorAll<HTMLButtonElement>('[data-shortcut-clear]');
    for (const clearBtn of clearButtons) {
      const cmd = clearBtn.dataset.shortcutClear as ShortcutCommandId | undefined;
      if (!cmd || !(cmd in currentShortcuts)) continue;
      clearBtn.hidden = !currentShortcuts[cmd] || recordingCommand === cmd;
    }
  };

  const syncBrowserCommandIfSupported = async (cmd: ShortcutCommandId, shortcut: string) => {
    const updateFn = (browser.commands as unknown as {
      update?: (details: { name: string; shortcut: string }) => Promise<void>;
    })?.update;
    if (typeof updateFn !== 'function') return;
    try {
      await updateFn({ name: cmd, shortcut });
    } catch {
      // Chrome does not support commands.update; Firefox only accepts Ctrl/Alt/Cmd combos.
    }
  };

  const applyShortcutUpdate = async (next: ShortcutBindings, statusMsg: string) => {
    currentShortcuts = next;
    recordingCommand = null;
    renderShortcutButtons();
    await writeShortcutBindings(next);
    setStatus(statusMsg, 'success');
  };

  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-shortcut-command]')) {
    button.addEventListener('click', () => {
      const cmd = button.dataset.shortcutCommand as ShortcutCommandId | undefined;
      if (!cmd) return;
      recordingCommand = recordingCommand === cmd ? null : cmd;
      renderShortcutButtons();
    });
  }

  for (const clearBtn of document.querySelectorAll<HTMLButtonElement>('[data-shortcut-clear]')) {
    clearBtn.addEventListener('click', () => {
      const cmd = clearBtn.dataset.shortcutClear as ShortcutCommandId | undefined;
      if (!cmd) return;
      const next: ShortcutBindings = { ...currentShortcuts, [cmd]: '' };
      void syncBrowserCommandIfSupported(cmd, '');
      void applyShortcutUpdate(next, '已清除快捷键');
    });
  }

  document.getElementById('shortcuts-reset')?.addEventListener('click', () => {
    const next: ShortcutBindings = { ...DEFAULT_SHORTCUT_BINDINGS };
    for (const item of SHORTCUT_COMMANDS) {
      void syncBrowserCommandIfSupported(item.id, item.defaultShortcut);
    }
    void applyShortcutUpdate(next, '已恢复默认快捷键');
  });

  const openBrowserShortcutsBtn = document.getElementById('open-browser-shortcuts');
  if (openBrowserShortcutsBtn) {
    if (navigator.userAgent.includes('Firefox/')) {
      openBrowserShortcutsBtn.setAttribute('hidden', '');
    } else {
      openBrowserShortcutsBtn.addEventListener('click', () => {
        const url = navigator.userAgent.includes('Edg/')
          ? 'edge://extensions/shortcuts'
          : 'chrome://extensions/shortcuts';
        void browser.tabs.create({ url }).catch(() => {});
      });
    }
  }

  window.addEventListener(
    'keydown',
    (event) => {
      if (!recordingCommand) return;
      event.preventDefault();
      event.stopPropagation();

      if (event.key === 'Escape') {
        recordingCommand = null;
        renderShortcutButtons();
        return;
      }

      const cmd = recordingCommand;
      if ((event.key === 'Backspace' || event.key === 'Delete') && !event.ctrlKey && !event.altKey && !event.metaKey) {
        const next: ShortcutBindings = { ...currentShortcuts, [cmd]: '' };
        void syncBrowserCommandIfSupported(cmd, '');
        void applyShortcutUpdate(next, '已清除快捷键');
        return;
      }

      const captured = shortcutFromKeyboardEvent(event);
      if (!captured) {
        setStatus('请配合 Ctrl / Alt / Meta 组合键或 F1–F12 使用', 'error');
        return;
      }

      const conflict = findConflictingShortcutCommand(currentShortcuts, cmd, captured);
      const next: ShortcutBindings = { ...currentShortcuts, [cmd]: captured };
      let msg = `已保存快捷键 ${captured}`;
      if (conflict) {
        next[conflict] = '';
        void syncBrowserCommandIfSupported(conflict, '');
        const conflictMeta = SHORTCUT_COMMANDS.find((item) => item.id === conflict);
        if (conflictMeta) {
          msg = `已保存 ${captured}（已替换原「${conflictMeta.label}」）`;
        }
      }
      void syncBrowserCommandIfSupported(cmd, captured);
      void applyShortcutUpdate(next, msg);
    },
    true,
  );

  void browser.storage.sync.get([
    NOTIFICATIONS_ENABLED_KEY,
    FOCUS_APP_AFTER_SAVE_KEY,
    REVEAL_IN_LIBRARY_AFTER_SAVE_KEY,
    DRAG_RADIAL_MENU_ENABLED_KEY,
    DRAG_RADIAL_MENU_TRIGGER_KEY,
    PREFER_ORIGINAL_MEDIA_KEY,
    SAVE_TARGET_KIND_KEY,
    SHORTCUT_BINDINGS_KEY,
  ]).then((values) => {
    currentShortcuts = shortcutBindingsFromStored(values[SHORTCUT_BINDINGS_KEY]);
    renderShortcutButtons();
    if (notificationsCheckbox) {
      notificationsCheckbox.checked = notificationsEnabledFromStored(
        values[NOTIFICATIONS_ENABLED_KEY],
      );
    }
    if (focusAppCheckbox) {
      focusAppCheckbox.checked = focusAppAfterSaveFromStored(
        values[FOCUS_APP_AFTER_SAVE_KEY],
      );
    }
    if (revealInLibraryCheckbox) {
      revealInLibraryCheckbox.checked = revealInLibraryAfterSaveFromStored(
        values[REVEAL_IN_LIBRARY_AFTER_SAVE_KEY],
      );
    }
    if (dragRadialMenuCheckbox) {
      dragRadialMenuCheckbox.checked = dragRadialMenuEnabledFromStored(
        values[DRAG_RADIAL_MENU_ENABLED_KEY],
      );
    }
    if (dragRadialMenuTriggerSelect) {
      dragRadialMenuTriggerSelect.value = dragRadialMenuTriggerFromStored(
        values[DRAG_RADIAL_MENU_TRIGGER_KEY],
      );
      syncDragTriggerDisabled();
    }
    if (preferOriginalMediaCheckbox) {
      preferOriginalMediaCheckbox.checked = preferOriginalMediaFromStored(
        values[PREFER_ORIGINAL_MEDIA_KEY],
      );
      void readPreferOriginalMedia().then((enabled) => {
        if (preferOriginalMediaCheckbox.isConnected) {
          preferOriginalMediaCheckbox.checked = enabled;
        }
      });
    } else {
      // Migrate in the background even when the shared form is not mounted.
      void readPreferOriginalMedia();
    }
    const saveTargetKind = saveTargetKindFromStored(values[SAVE_TARGET_KIND_KEY]);
    if (saveTargetFolderRadio) saveTargetFolderRadio.checked = saveTargetKind === 'folder';
    if (saveTargetCollectionRadio) {
      saveTargetCollectionRadio.checked = saveTargetKind === 'collection';
    }
  });
}
