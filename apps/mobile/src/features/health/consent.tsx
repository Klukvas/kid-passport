import {
  CONSENT_TEXT_VERSION,
  consentListSchema,
  consentSchema,
  type Consent,
  type ConsentKind,
} from '@kp/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { familyKey } from '../../core/access/persist';
import { currentLocale } from '../../core/i18n';
import { useText } from '../../core/i18n/useText';
import { api, queryClient } from '../../core/services';
import { useSession } from '../../core/session/useSession';
import { AppText } from '../../ui/AppText';
import { Button } from '../../ui/Button';
import { Checkbox } from '../../ui/Checkbox';
import { Sheet } from '../../ui/Sheet';
import { familyPath } from '../child/data';
import { FormError } from '../child/ui';

export const consentsKey = (familyId: string) => familyKey(familyId, 'consents');

export const consentsQuery = (familyId: string) => ({
  queryKey: consentsKey(familyId),
  queryFn: async (): Promise<Consent[]> =>
    (await api.request(`${familyPath(familyId)}/consents`, { schema: consentListSchema })).consents,
  enabled: Boolean(familyId),
});

/** `granted` is undefined until the server has answered: nothing may assume a consent. */
export function useConsent(familyId: string, kind: ConsentKind = 'HEALTH_DATA') {
  const userId = useSession().user?.id;
  const query = useQuery(consentsQuery(familyId));
  const granted = query.data?.some(
    (consent) =>
      consent.userId === userId &&
      consent.kind === kind &&
      !consent.withdrawnAt &&
      consent.textVersion === CONSENT_TEXT_VERSION,
  );
  return { query, granted };
}

export async function grantConsent(familyId: string, kind: ConsentKind = 'HEALTH_DATA') {
  await api.request(`${familyPath(familyId)}/consents`, {
    method: 'POST',
    body: { kind, textVersion: CONSENT_TEXT_VERSION, locale: currentLocale() },
    schema: consentSchema,
  });
  await queryClient.invalidateQueries({ queryKey: consentsKey(familyId) });
}

export function ConsentText({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useText();
  return (
    <Sheet visible={visible} onClose={onClose} title={t('consents:textTitle')}>
      <AppText>{t('consents:healthData')}</AppText>
      <AppText>{t('consents:details.what')}</AppText>
      <AppText>{t('consents:details.who')}</AppText>
      <AppText>{t('consents:details.withdraw')}</AppText>
      <Button label={t('actions.close')} variant="secondary" onPress={onClose} />
    </Sheet>
  );
}

/** The one unticked box in front of anything medical, with the full text next to it. */
export function ConsentBlock({
  checked,
  onChange,
  missing,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** The person tried to save without it. */
  missing: boolean;
}) {
  const { t } = useText();
  const [reading, setReading] = useState(false);
  return (
    <>
      <Checkbox
        label={t('consents:healthData')}
        description={t('consents:revocable')}
        checked={checked}
        onChange={onChange}
      />
      <FormError message={missing && !checked ? t('errors:CONSENT_REQUIRED') : null} />
      <Button label={t('consents:read')} variant="ghost" onPress={() => setReading(true)} />
      <ConsentText visible={reading} onClose={() => setReading(false)} />
    </>
  );
}

/**
 * The gate for a form that writes health data: `ensure` grants the consent the person has just
 * ticked and answers whether anything medical may be sent.
 */
export function useConsentGate(familyId: string) {
  const { query, granted } = useConsent(familyId);
  const [ticked, setTicked] = useState(false);
  const [missing, setMissing] = useState(false);
  return {
    query,
    granted,
    ticked,
    block: granted ? null : (
      <ConsentBlock checked={ticked} onChange={setTicked} missing={missing} />
    ),
    allowed(): boolean {
      const ok = Boolean(granted) || ticked;
      setMissing(!ok);
      return ok;
    },
    async ensure(): Promise<void> {
      if (!granted && ticked) await grantConsent(familyId);
    },
  };
}
