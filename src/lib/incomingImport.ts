/**
 * In-memory handoff channel for incoming `.apkg`/`.colpkg`/`.zip` files opened
 * via Android "Open with" or "Share to GoRaku" intents.
 */

type IncomingImportListener = (file: File) => void;

let pendingIncomingFile: File | null = null;
const listeners = new Set<IncomingImportListener>();

export function enqueueIncomingImportFile(file: File): void {
  pendingIncomingFile = file;
  for (const listener of listeners) {
    listener(file);
  }
}

export function consumePendingIncomingImportFile(): File | null {
  const file = pendingIncomingFile;
  pendingIncomingFile = null;
  return file;
}

export function subscribeIncomingImportFile(listener: IncomingImportListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
