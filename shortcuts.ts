export const SHORTCUT_BINDINGS_KEY = 'serpentShortcutBindings';

export type ShortcutCommandId =
  | 'batch-save'
  | 'capture-area'
  | 'capture-visible'
  | 'capture-page'
  | 'capture-element';

export type ShortcutBindings = Record<ShortcutCommandId, string>;

export const SHORTCUT_COMMANDS: ReadonlyArray<{
  id: ShortcutCommandId;
  label: string;
  defaultShortcut: string;
}> = [
  { id: 'batch-save', label: '批量收藏此页', defaultShortcut: 'Alt+1' },
  { id: 'capture-area', label: '截取区域', defaultShortcut: 'Alt+2' },
  { id: 'capture-visible', label: '截取可见区域', defaultShortcut: 'Alt+3' },
  { id: 'capture-page', label: '整页截图', defaultShortcut: 'Alt+4' },
  { id: 'capture-element', label: '截取元件', defaultShortcut: '' },
];

export const DEFAULT_SHORTCUT_BINDINGS: ShortcutBindings = {
  'batch-save': 'Alt+1',
  'capture-area': 'Alt+2',
  'capture-visible': 'Alt+3',
  'capture-page': 'Alt+4',
  'capture-element': '',
};

export interface KeyboardShortcutInput {
  key: string;
  code?: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

type ParsedShortcut = {
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  key: string;
};

const MODIFIER_KEYS = new Set([
  'Control',
  'Shift',
  'Alt',
  'Meta',
  'AltGraph',
  'CapsLock',
  'NumLock',
  'ScrollLock',
  'OS',
]);

const CODE_KEY_MAP: Readonly<Record<string, string>> = {
  Space: 'Space',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backquote: '`',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
};

function canonicalPrimaryKey(rawKey: string, code?: string): string | null {
  if (code) {
    if (/^Key[A-Z]$/u.test(code)) return code.slice(3).toUpperCase();
    if (/^Digit[0-9]$/u.test(code)) return code.slice(5);
    if (/^Numpad[0-9]$/u.test(code)) return code.slice(6);
    if (/^F([1-9]|1[0-2])$/u.test(code)) return code.toUpperCase();
    const mapped = CODE_KEY_MAP[code];
    if (mapped) return mapped;
  }

  const trimmed = rawKey.trim();
  if (!trimmed || MODIFIER_KEYS.has(trimmed)) return null;
  if (trimmed === ' ') return 'Space';
  const upper = trimmed.toUpperCase();
  if (upper === 'SPACE' || upper === 'SPACEBAR') return 'Space';
  if (/^[A-Z0-9]$/u.test(upper)) return upper;
  if (/^F([1-9]|1[0-2])$/u.test(upper)) return upper;
  if (upper === 'ARROWUP' || upper === 'UP') return 'Up';
  if (upper === 'ARROWDOWN' || upper === 'DOWN') return 'Down';
  if (upper === 'ARROWLEFT' || upper === 'LEFT') return 'Left';
  if (upper === 'ARROWRIGHT' || upper === 'RIGHT') return 'Right';
  if (trimmed.length === 1 && !/\s/u.test(trimmed)) return trimmed.toUpperCase();
  return null;
}

function isFunctionKey(key: string): boolean {
  return /^F([1-9]|1[0-2])$/u.test(key);
}

function formatParsedShortcut(parsed: ParsedShortcut): string {
  const parts: string[] = [];
  if (parsed.ctrlKey) parts.push('Ctrl');
  if (parsed.altKey) parts.push('Alt');
  if (parsed.shiftKey) parts.push('Shift');
  if (parsed.metaKey) parts.push('Meta');
  parts.push(parsed.key);
  return parts.join('+');
}

export function parseShortcutString(raw: unknown): ParsedShortcut | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const tokens = trimmed.split('+').map((part) => part.trim()).filter(Boolean);
  if (tokens.length === 0) return null;

  let ctrlKey = false;
  let altKey = false;
  let shiftKey = false;
  let metaKey = false;
  let primary: string | null = null;

  for (const token of tokens) {
    const lower = token.toLowerCase();
    if (lower === 'ctrl' || lower === 'control' || lower === 'macctrl') {
      ctrlKey = true;
    } else if (lower === 'alt' || lower === 'option') {
      altKey = true;
    } else if (lower === 'shift') {
      shiftKey = true;
    } else if (lower === 'meta' || lower === 'cmd' || lower === 'command' || lower === 'super') {
      metaKey = true;
    } else if (lower === 'commandorcontrol' || lower === 'cmdorctrl') {
      ctrlKey = true;
    } else {
      const normalizedKey = canonicalPrimaryKey(token);
      if (!normalizedKey || primary !== null) return null;
      primary = normalizedKey;
    }
  }

  if (!primary) return null;
  const hasPrimaryModifier = ctrlKey || altKey || metaKey;
  if (!hasPrimaryModifier && !isFunctionKey(primary)) {
    return null;
  }

  return { ctrlKey, altKey, shiftKey, metaKey, key: primary };
}

export function normalizeShortcutString(raw: unknown): string {
  const parsed = parseShortcutString(raw);
  return parsed ? formatParsedShortcut(parsed) : '';
}

export function shortcutFromKeyboardEvent(event: KeyboardShortcutInput): string | null {
  const key = canonicalPrimaryKey(event.key, event.code);
  if (!key) return null;
  const hasPrimaryModifier = event.ctrlKey || event.altKey || event.metaKey;
  if (!hasPrimaryModifier && !isFunctionKey(key)) {
    return null;
  }
  return formatParsedShortcut({
    ctrlKey: event.ctrlKey,
    altKey: event.altKey,
    shiftKey: event.shiftKey,
    metaKey: event.metaKey,
    key,
  });
}

export function matchesShortcutEvent(
  binding: string,
  event: KeyboardShortcutInput,
): boolean {
  const parsed = parseShortcutString(binding);
  if (!parsed) return false;
  const key = canonicalPrimaryKey(event.key, event.code);
  if (!key) return false;
  return (
    parsed.ctrlKey === event.ctrlKey
    && parsed.altKey === event.altKey
    && parsed.shiftKey === event.shiftKey
    && parsed.metaKey === event.metaKey
    && parsed.key === key
  );
}

export function shortcutBindingsFromStored(value: unknown): ShortcutBindings {
  const result: ShortcutBindings = { ...DEFAULT_SHORTCUT_BINDINGS };
  if (!value || typeof value !== 'object') return result;
  for (const item of SHORTCUT_COMMANDS) {
    const raw = Reflect.get(value, item.id);
    if (typeof raw === 'string') {
      result[item.id] = normalizeShortcutString(raw);
    }
  }
  return result;
}

export function findConflictingShortcutCommand(
  bindings: ShortcutBindings,
  commandId: ShortcutCommandId,
  candidate: string,
): ShortcutCommandId | null {
  const normalized = normalizeShortcutString(candidate);
  if (!normalized) return null;
  for (const item of SHORTCUT_COMMANDS) {
    if (item.id === commandId) continue;
    if (normalizeShortcutString(bindings[item.id]) === normalized) {
      return item.id;
    }
  }
  return null;
}

export function formatShortcutLabel(baseTitle: string, shortcut: string): string {
  return shortcut ? `${baseTitle}（${shortcut}）` : baseTitle;
}
