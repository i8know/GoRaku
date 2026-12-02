// Flag kecil pemisah niat keluar akun (dipakai oleh ProtectedRoute & SignOutButton)
// tanpa menarik modul sinkronisasi atau IndexedDB ke bundel awal.

let intentionalSignOutPending = false;
let intentionalSignOutResetTimer: ReturnType<typeof setTimeout> | null = null;

export function markIntentionalSignOut(): void {
  if (intentionalSignOutResetTimer !== null) {
    clearTimeout(intentionalSignOutResetTimer);
    intentionalSignOutResetTimer = null;
  }
  intentionalSignOutPending = true;
}

export function scheduleIntentionalSignOutReset(): void {
  if (intentionalSignOutResetTimer !== null) {
    clearTimeout(intentionalSignOutResetTimer);
  }
  intentionalSignOutResetTimer = setTimeout(() => {
    intentionalSignOutPending = false;
    intentionalSignOutResetTimer = null;
  }, 0);
}

export function isIntentionalSignOutActive(): boolean {
  return intentionalSignOutPending;
}
