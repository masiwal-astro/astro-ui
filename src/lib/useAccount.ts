import { useSyncExternalStore } from 'react';
import { auth, type AuthStateSnapshot } from '../services';

const SERVER_SNAPSHOT: AuthStateSnapshot = {
  account: null,
  loading: false,
  needsSignup: false,
  pendingPhone: null,
  sessionHint: null,
};

export function useAccount() {
  return useSyncExternalStore(auth.subscribe, auth.getAccount, () => null);
}

export function useAuthState(): AuthStateSnapshot {
  return useSyncExternalStore(auth.subscribe, auth.getSnapshot, () => SERVER_SNAPSHOT);
}
