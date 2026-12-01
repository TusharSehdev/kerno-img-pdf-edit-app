/**
 * Zero-persistence ephemeral memory cleanup.
 * Registers pagehide / beforeunload handlers to zero-out PDF byte arrays,
 * canvas buffers, undo history, and terminate active Web Workers.
 */

type CleanupCallback = () => void;

const cleanupCallbacks = new Set<CleanupCallback>();
let registered = false;

export function zeroUint8Array(buf: Uint8Array | null | undefined): void {
  if (!buf) return;
  try {
    buf.fill(0);
  } catch {
    // Ignore detached buffers
  }
}

export function registerCleanupTask(cb: CleanupCallback): () => void {
  cleanupCallbacks.add(cb);
  return () => {
    cleanupCallbacks.delete(cb);
  };
}

export function wipeSessionMemory(): void {
  for (const cb of cleanupCallbacks) {
    try {
      cb();
    } catch {
      // Best-effort cleanup
    }
  }
  cleanupCallbacks.clear();
}

export function initEphemeralLifecycle(): () => void {
  if (typeof window === "undefined" || registered) {
    return () => {};
  }
  registered = true;

  const handleUnload = () => {
    wipeSessionMemory();
  };

  window.addEventListener("pagehide", handleUnload);
  window.addEventListener("beforeunload", handleUnload);

  return () => {
    window.removeEventListener("pagehide", handleUnload);
    window.removeEventListener("beforeunload", handleUnload);
    registered = false;
  };
}
