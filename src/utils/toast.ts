export function showToast(message: string, duration = 2500): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'fixed bottom-5 right-5 z-[99999] flex flex-col gap-2 pointer-events-none';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className =
    'pointer-events-auto px-4 py-2.5 rounded-xl bg-slate-900/95 border border-emerald-500/30 text-white text-sm font-medium shadow-xl shadow-black/50 backdrop-blur-md flex items-center gap-2.5 animate-slide-up transition-all duration-300 transform';

  const dot = document.createElement('span');
  dot.className = 'w-2 h-2 rounded-full bg-emerald-400 flex-shrink-0 animate-pulse';
  const text = document.createElement('span');
  text.textContent = message;
  toast.appendChild(dot);
  toast.appendChild(text);

  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(10px)';
    setTimeout(() => {
      if (typeof toast.remove === 'function') {
        toast.remove();
      } else if (toast.parentNode) {
        toast.parentNode.removeChild(toast);
      }
    }, 300);
  }, duration);
}
