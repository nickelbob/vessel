// Global error logger — sends all JS errors to server for persistent logging
const ErrorLog = {
  send(source, message, stack, context) {
    fetch('/api/error', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source, message, stack, context }),
    }).catch(() => {}); // don't recurse on fetch errors
  },
};

window.addEventListener('error', (e) => {
  ErrorLog.send('window.onerror', e.message, e.error?.stack, `${e.filename}:${e.lineno}:${e.colno}`);
});

window.addEventListener('unhandledrejection', (e) => {
  const msg = e.reason?.message || String(e.reason);
  ErrorLog.send('unhandledrejection', msg, e.reason?.stack);
});

// Patch console.error to also log to server
const _origError = console.error;
console.error = function (...args) {
  _origError.apply(console, args);
  const msg = args.map(a => (a instanceof Error ? a.message : typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
  const stack = args.find(a => a instanceof Error)?.stack;
  ErrorLog.send('console.error', msg, stack);
};
