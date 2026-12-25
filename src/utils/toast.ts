export type ToastVariant = 'success' | 'error' | 'info';

function ensureToastStack(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  let container = document.getElementById('toast-stack');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-stack';
    container.className = 'toast-stack';
    container.setAttribute('role', 'status');
    container.setAttribute('aria-live', 'polite');
    container.setAttribute('aria-atomic', 'false');
    document.body.appendChild(container);
  }
  return container;
}

/**
 * Lightweight DOM toast used by both vanilla scripts and React islands.
 * Styling lives in global.css so it follows the active light/dark theme.
 */
export function showToast(
  message: string,
  variantOrDuration: ToastVariant | number = 'success',
  duration = 2600
): void {
  const container = ensureToastStack();
  if (!container) return;

  const variant: ToastVariant =
    typeof variantOrDuration === 'string' ? variantOrDuration : 'success';
  const timeout = typeof variantOrDuration === 'number' ? variantOrDuration : duration;

  // Keep the stack compact if several actions fire quickly.
  while (container.children.length >= 4) {
    container.removeChild(container.firstElementChild as Element);
  }

  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.dataset.variant = variant;

  const dot = document.createElement('span');
  dot.className = 'toast-dot';
  dot.setAttribute('aria-hidden', 'true');
  const text = document.createElement('span');
  text.textContent = message;
  toast.appendChild(dot);
  toast.appendChild(text);
  container.appendChild(toast);

  const remove = () => {
    toast.classList.add('toast-leave');
    window.setTimeout(() => toast.remove(), 260);
  };

  const timer = window.setTimeout(remove, Math.max(600, timeout));
  // Pause dismissal on hover/focus so messages can be read comfortably.
  const pause = () => window.clearTimeout(timer);
  toast.addEventListener('mouseenter', pause, { once: true });
  toast.addEventListener('focusin', pause, { once: true });
}
