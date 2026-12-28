import { buildMediaSelection, selectionForBackgroundImage } from './media-resolution/resolve';
import type { MediaSelection } from './media-resolution/types';

export type MediaTarget =
  | {
      kind: 'image' | 'video';
      mediaUrl: string;
      selection: MediaSelection;
    }
  | {
      kind: 'audio';
      mediaUrl: string;
      selection?: undefined;
    };

const MEDIA_SEARCH_ANCESTOR_LEVELS = 8;
const MEDIA_SEARCH_DESCENDANT_DEPTH = 6;

const NON_MEDIA_DRAG_CONTROL_SELECTOR = [
  'input:not([type="image"])',
  'textarea',
  'select',
  '[role~="slider"]',
  '[role~="progressbar"]',
  '[role~="scrollbar"]',
  '[contenteditable=""]',
  '[contenteditable="true"]',
  '[contenteditable="plaintext-only"]',
].join(', ');

const NON_MEDIA_BUTTON_CONTROL_SELECTOR = [
  'button',
  '[role~="button"]',
  '[role~="switch"]',
  '[role~="checkbox"]',
  '[role~="radio"]',
  '[role~="tab"]',
  '[role~="menuitem"]',
].join(', ');

export function isHttpUrl(value: string | undefined | null): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Parse the first http(s) URL from a CSS `background-image` value. */
export function extractHttpUrlFromCssBackgroundImage(
  backgroundImage: string,
): string | undefined {
  if (!backgroundImage || backgroundImage === 'none') return undefined;

  for (const layer of backgroundImage.split(',')) {
    const match = /url\(\s*(?:"([^"]+)"|'([^']+)'|([^)'"]+))\s*\)/i.exec(layer.trim());
    const raw = match?.[1] ?? match?.[2] ?? match?.[3];
    if (isHttpUrl(raw)) return raw;
  }

  return undefined;
}

export function mediaUrlFromImage(img: HTMLImageElement): string | undefined {
  // `currentSrc` is the source the browser selected after sizes/srcset/picture
  // evaluation. Other URLs are resolution candidates, never the preview.
  return img.currentSrc || undefined;
}

export function mediaUrlFromVideo(video: HTMLVideoElement): string | undefined {
  // A blob currentSrc is kept as the exact selection. A MSE/DRM source cannot
  // be recovered by scanning unrelated page requests; a site adapter may add
  // a separately evidenced candidate to its local selection.
  return video.currentSrc || undefined;
}

export function mediaUrlFromAudio(audio: HTMLAudioElement): string | undefined {
  const current =
    audio.currentSrc ||
    audio.src ||
    audio.getAttribute('data-src') ||
    audio.getAttribute('data-audio-src') ||
    audio.dataset?.src ||
    audio.dataset?.audioSrc ||
    '';
  if (isHttpUrl(current)) return current;

  for (const source of audio.querySelectorAll('source')) {
    const sourceUrl = source.src || source.getAttribute('data-src') || '';
    if (isHttpUrl(sourceUrl)) return sourceUrl;
  }

  return undefined;
}

export function mediaFromElement(element: Element): MediaTarget | null {
  if (element instanceof HTMLImageElement) {
    const mediaUrl = mediaUrlFromImage(element);
    if (!mediaUrl) return null;
    const rect = element.getBoundingClientRect();
    const selection = buildMediaSelection({
      element,
      kind: 'image',
      previewUrl: mediaUrl,
      previewWidth: element.naturalWidth || Math.round(rect.width),
      previewHeight: element.naturalHeight || Math.round(rect.height),
    });
    return { kind: 'image', mediaUrl, selection };
  }

  if (element instanceof HTMLVideoElement) {
    const mediaUrl = mediaUrlFromVideo(element);
    if (!mediaUrl) return null;
    const rect = element.getBoundingClientRect();
    const selection = buildMediaSelection({
      element,
      kind: 'video',
      previewUrl: mediaUrl,
      previewWidth: element.videoWidth || Math.round(rect.width),
      previewHeight: element.videoHeight || Math.round(rect.height),
    });
    return { kind: 'video', mediaUrl, selection };
  }

  if (element instanceof HTMLAudioElement) {
    const mediaUrl = mediaUrlFromAudio(element);
    if (!mediaUrl) return null;
    return { kind: 'audio', mediaUrl };
  }

  if (element instanceof HTMLPictureElement) {
    const img = element.querySelector('img');
    if (img) return mediaFromElement(img);
  }

  return null;
}

function mediaFromBackgroundImage(element: Element): MediaTarget | null {
  const inlineBackground =
    element instanceof HTMLElement ? element.style.backgroundImage : '';
  const computedBackground = getComputedStyle(element).backgroundImage;
  const mediaUrl =
    extractHttpUrlFromCssBackgroundImage(inlineBackground)
    ?? extractHttpUrlFromCssBackgroundImage(computedBackground);
  if (!mediaUrl) return null;
  return {
    kind: 'image',
    mediaUrl,
    selection: selectionForBackgroundImage(element, mediaUrl),
  };
}

function elementContainsPoint(
  element: Element,
  clientX: number,
  clientY: number,
): boolean {
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  return (
    clientX >= rect.left
    && clientX <= rect.right
    && clientY >= rect.top
    && clientY <= rect.bottom
  );
}

function elementDisplayArea(element: Element): number {
  const rect = element.getBoundingClientRect();
  return Math.max(0, rect.width) * Math.max(0, rect.height);
}

function findLargestElementContainingPoint<T extends Element>(
  root: Element,
  clientX: number,
  clientY: number,
  maxDepth: number,
  matches: (element: Element) => element is T,
): T | null {
  const best: { current: { element: T; area: number } | null } = {
    current: null,
  };

  const walk = (element: Element, depth: number) => {
    if (matches(element) && elementContainsPoint(element, clientX, clientY)) {
      const area = elementDisplayArea(element);
      if (area > 0 && (!best.current || area > best.current.area)) {
        best.current = { element, area };
      }
    }

    if (depth >= maxDepth) return;
    for (const child of element.children) {
      walk(child, depth + 1);
    }
  };

  walk(root, 0);
  return best.current?.element ?? null;
}

function isImageElement(element: Element): element is HTMLImageElement {
  return element instanceof HTMLImageElement;
}

function isVideoElement(element: Element): element is HTMLVideoElement {
  return element instanceof HTMLVideoElement;
}

function isAudioElement(element: Element): element is HTMLAudioElement {
  return element instanceof HTMLAudioElement;
}

function findMediaUnderPointInScope(
  hit: Element,
  clientX: number,
  clientY: number,
): MediaTarget | null {
  let scope: Element | null = hit;

  for (let level = 0; level < MEDIA_SEARCH_ANCESTOR_LEVELS && scope; level += 1) {
    const image = findLargestElementContainingPoint(
      scope,
      clientX,
      clientY,
      MEDIA_SEARCH_DESCENDANT_DEPTH,
      isImageElement,
    );
    if (image) {
      const media = mediaFromElement(image);
      if (media) return media;
    }

    const video = findLargestElementContainingPoint(
      scope,
      clientX,
      clientY,
      MEDIA_SEARCH_DESCENDANT_DEPTH,
      isVideoElement,
    );
    if (video) {
      const media = mediaFromElement(video);
      if (media) return media;
    }

    const audio = findLargestElementContainingPoint(
      scope,
      clientX,
      clientY,
      MEDIA_SEARCH_DESCENDANT_DEPTH,
      isAudioElement,
    );
    if (audio) {
      const media = mediaFromElement(audio);
      if (media) return media;
    }

    scope = scope.parentElement;
  }

  return null;
}

export function collectHitElements(
  documentRoot: Document,
  clientX: number,
  clientY: number,
  composedPath?: EventTarget[],
): Element[] {
  const seen = new Set<Element>();
  const ordered: Element[] = [];

  const push = (element: Element) => {
    if (seen.has(element)) return;
    seen.add(element);
    ordered.push(element);
  };

  if (composedPath) {
    for (const node of composedPath) {
      if (node instanceof Element) push(node);
    }
  }

  if (typeof documentRoot.elementsFromPoint === 'function') {
    for (const element of documentRoot.elementsFromPoint(clientX, clientY)) {
      push(element);
    }
  }

  return ordered;
}

export function resolveMediaTargetFromHitElements(
  hitElements: Element[],
  clientX: number,
  clientY: number,
): MediaTarget | null {
  for (const element of hitElements) {
    const media = mediaFromElement(element);
    if (media) return media;
  }

  for (const element of hitElements) {
    const scoped = findMediaUnderPointInScope(element, clientX, clientY);
    if (scoped) return scoped;
  }

  for (const element of hitElements) {
    const background = mediaFromBackgroundImage(element);
    if (background) return background;
  }

  return null;
}

export function resolveMediaTargetAtPoint(
  documentRoot: Document,
  clientX: number,
  clientY: number,
  composedPath?: EventTarget[],
): MediaTarget | null {
  const hitElements = collectHitElements(
    documentRoot,
    clientX,
    clientY,
    composedPath,
  );
  return resolveMediaTargetFromHitElements(hitElements, clientX, clientY);
}

function elementHasEmbeddedMediaAtPoint(
  element: Element,
  clientX: number,
  clientY: number,
): boolean {
  if (mediaFromElement(element) || mediaFromBackgroundImage(element)) {
    return true;
  }
  const image = findLargestElementContainingPoint(
    element,
    clientX,
    clientY,
    MEDIA_SEARCH_DESCENDANT_DEPTH,
    isImageElement,
  );
  if (image && mediaFromElement(image)) return true;

  const video = findLargestElementContainingPoint(
    element,
    clientX,
    clientY,
    MEDIA_SEARCH_DESCENDANT_DEPTH,
    isVideoElement,
  );
  if (video && mediaFromElement(video)) return true;

  const audio = findLargestElementContainingPoint(
    element,
    clientX,
    clientY,
    MEDIA_SEARCH_DESCENDANT_DEPTH,
    isAudioElement,
  );
  if (audio && mediaFromElement(audio)) return true;

  return false;
}

function isEditableElement(element: Element): boolean {
  return (
    element.matches(NON_MEDIA_DRAG_CONTROL_SELECTOR)
    || (element instanceof HTMLElement && element.isContentEditable)
  );
}

/**
 * Resolve a drag-save media target from a `dragstart` event.
 *
 * Unlike `resolveMediaTargetAtPoint` (used for right-click), dragging interactive
 * controls such as video player progress/volume sliders, buttons, form controls,
 * text selections, or custom non-media `draggable="true"` widgets overlaid on a
 * `<video>` or `<img>` must not penetrate through to the underlying media.
 */
export function resolveMediaTargetFromDragEvent(
  documentRoot: Document,
  event: DragEvent,
): MediaTarget | null {
  if (event.defaultPrevented) return null;

  if (event.target instanceof Node && event.target.nodeType === Node.TEXT_NODE) {
    return null;
  }

  const path = typeof event.composedPath === 'function'
    ? event.composedPath()
    : event.target
      ? [event.target]
      : [];
  const pathElements = path.filter((node): node is Element => node instanceof Element);

  if (pathElements.some(isEditableElement)) {
    return null;
  }

  for (const element of pathElements) {
    if (mediaFromElement(element)) {
      break;
    }
    if (
      element.matches(NON_MEDIA_BUTTON_CONTROL_SELECTOR)
      && !elementHasEmbeddedMediaAtPoint(element, event.clientX, event.clientY)
    ) {
      return null;
    }
    if (
      element.getAttribute('draggable') === 'true'
      && !elementHasEmbeddedMediaAtPoint(element, event.clientX, event.clientY)
    ) {
      return null;
    }
  }

  return resolveMediaTargetAtPoint(
    documentRoot,
    event.clientX,
    event.clientY,
    path,
  );
}

export function findMediaElementAtPoint(
  documentRoot: Document,
  clientX: number,
  clientY: number,
  composedPath?: EventTarget[],
): HTMLImageElement | HTMLVideoElement | HTMLAudioElement | null {
  const hitElements = collectHitElements(
    documentRoot,
    clientX,
    clientY,
    composedPath,
  );

  for (const element of hitElements) {
    if (
      (
        element instanceof HTMLImageElement ||
        element instanceof HTMLVideoElement ||
        element instanceof HTMLAudioElement
      ) &&
      mediaFromElement(element)
    ) {
      return element;
    }
  }

  for (const element of hitElements) {
    let scope: Element | null = element;
    for (let level = 0; level < MEDIA_SEARCH_ANCESTOR_LEVELS && scope; level += 1) {
      const image = findLargestElementContainingPoint(
        scope,
        clientX,
        clientY,
        MEDIA_SEARCH_DESCENDANT_DEPTH,
        isImageElement,
      );
      if (image && mediaFromElement(image)) return image;

      const video = findLargestElementContainingPoint(
        scope,
        clientX,
        clientY,
        MEDIA_SEARCH_DESCENDANT_DEPTH,
        isVideoElement,
      );
      if (video && mediaFromElement(video)) return video;

      const audio = findLargestElementContainingPoint(
        scope,
        clientX,
        clientY,
        MEDIA_SEARCH_DESCENDANT_DEPTH,
        isAudioElement,
      );
      if (audio && mediaFromElement(audio)) return audio;

      scope = scope.parentElement;
    }
  }

  return null;
}
