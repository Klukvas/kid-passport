import { useText } from '../../core/i18n/useText';
import { useToast } from '../../ui/Toast';
import { undoBulk, type Bulk } from './data';

/** Takes back a bulk mark from wherever the person is, and says how it went. */
export function useUndo() {
  const { t } = useText();
  const toast = useToast();
  return async (bulk: Bulk): Promise<void> => {
    try {
      await undoBulk(bulk);
      toast({ message: t('vaccinations:undone') });
    } catch {
      toast({ message: t('vaccinations:undoFailed'), tone: 'error' });
    }
  };
}
