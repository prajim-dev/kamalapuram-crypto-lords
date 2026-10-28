// Tiny DOM helpers so screens stay readable without a UI framework.

type Child = Node | string | null | undefined | false;
type Attrs = Record<string, string | number | boolean | EventListener | undefined>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = String(v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of kids) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

const live = () => document.getElementById('live')!;

/** Reads text aloud to screen readers. */
export function announce(text: string) {
  live().textContent = '';
  setTimeout(() => (live().textContent = text), 30);
}

/** Opens a modal dialog that traps focus and closes on Escape. Returns a close function. */
export function modal(root: HTMLElement, title: string, body: Node, onClose?: () => void): () => void {
  const prev = document.activeElement as HTMLElement | null;
  const close = () => {
    wrap.remove();
    removeEventListener('keydown', key, true);
    onClose?.();
    prev?.focus?.();
  };
  const key = (e: KeyboardEvent) => {
    // With dialogs stacked, only the top one handles keys.
    if ([...root.querySelectorAll('.modal')].pop() !== wrap) return;
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); }
    if (e.key === 'Tab') {
      const f = [...wrap.querySelectorAll<HTMLElement>('button, input, select, a[href], [tabindex="0"]')].filter((x) => !x.hasAttribute('disabled'));
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); }
      else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
    }
  };
  const id = 'm' + Math.random().toString(36).slice(2);
  const wrap = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': id },
    h('div', { class: 'card pop' },
      h('button', { class: 'btn ghost small close', 'aria-label': 'Close', onclick: () => close() }, '✕'),
      h('h2', { id }, title),
      body));
  root.append(wrap);
  addEventListener('keydown', key, true);
  setTimeout(() => (wrap.querySelector<HTMLElement>('.card button:not(.close), .card input') ?? wrap.querySelector<HTMLElement>('.close'))?.focus(), 50);
  return close;
}

type FsDoc = Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => void };

export function fullscreenSupported(): boolean {
  const el = document.documentElement as FsEl;
  return !!(el.requestFullscreen || el.webkitRequestFullscreen);
}

/** Toggles full screen for the page (the stage stays 16:9 and centred); on phones it also tries to lock landscape. */
export async function toggleFullscreen(el: HTMLElement) {
  const d = document as FsDoc;
  try {
    if (d.fullscreenElement || d.webkitFullscreenElement) {
      await (d.exitFullscreen?.() ?? d.webkitExitFullscreen?.());
      return;
    }
    const t = el as FsEl;
    await (t.requestFullscreen?.({ navigationUI: 'hide' }) ?? t.webkitRequestFullscreen?.());
    const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    if (matchMedia('(pointer: coarse)').matches) await o?.lock?.('landscape').catch(() => {});
  } catch {
    announce('Full screen is not available in this browser.');
  }
}
