import { useSyncExternalStore } from 'react';
import { session } from '../services';

export function useSession() {
  return useSyncExternalStore(session.subscribe, session.state, session.state);
}
