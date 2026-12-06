// GENERATED from shared/ui/notify.js by scripts/sync-shared.js. Do not edit this copy.

// Non-blocking messages instead of window.alert(). Source: shared/ui/notify.js.
//
//   notify('Saved')                      -> polite status message
//   notify('Could not save', 'error')    -> assertive error message
//
// Plain DOM (no React) so it works from services and event handlers alike.
// Screen readers announce it (role="status" / role="alert"), it never blocks
// the page, and each message disappears after a few seconds or on click.

const HOST_ATTR = 'data-orderin-toast-host';
const ERROR_WORDS = /\b(error|failed|fail|could ?n[o']t|cannot|can't|invalid|wrong|denied|not allowed|unable|missing|required|please)\b/i;

const ensureHost = () => {
  let host = document.querySelector(`[${HOST_ATTR}]`);
  if (host) return host;
  host = document.createElement('div');
  host.setAttribute(HOST_ATTR, '');
  Object.assign(host.style, {
    position: 'fixed',
    left: '50%',
    bottom: '24px',
    transform: 'translateX(-50%)',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    zIndex: '2147483000',
    maxWidth: 'min(92vw, 480px)',
    pointerEvents: 'none',
  });
  document.body.appendChild(host);
  return host;
};

export function notify(message, type) {
  const text = message == null ? '' : String(message);
  if (typeof document === 'undefined' || !document.body) {
    // Non-browser context (e.g. a script): fall back to the console.
    if (typeof console !== 'undefined') console.warn(text);
    return;
  }
  const kind = type || (ERROR_WORDS.test(text) ? 'error' : 'info');
  const el = document.createElement('div');
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  el.setAttribute('aria-live', kind === 'error' ? 'assertive' : 'polite');
  el.className = `orderin-toast orderin-toast--${kind}`;
  el.textContent = text;
  Object.assign(el.style, {
    pointerEvents: 'auto',
    cursor: 'pointer',
    padding: '12px 16px',
    borderRadius: '10px',
    boxShadow: '0 6px 24px rgba(0,0,0,.25)',
    font: '500 15px/1.4 system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
    color: '#fff',
    background: kind === 'error' ? '#b91c1c' : kind === 'success' ? '#15803d' : '#1f2937',
    whiteSpace: 'pre-line',
  });
  const remove = () => el.remove();
  el.addEventListener('click', remove);
  ensureHost().appendChild(el);
  setTimeout(remove, kind === 'error' ? 7000 : 4000);
}

/** Tests: remove every message. */
export function clearNotifications() {
  if (typeof document === 'undefined') return;
  document.querySelectorAll(`[${HOST_ATTR}]`).forEach((n) => n.remove());
}

export default notify;
