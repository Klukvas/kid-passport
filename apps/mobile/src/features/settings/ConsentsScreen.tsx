import { consentKindSchema, withdrawConsentResponseSchema, type ConsentKind } from '@kp/shared';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { familyKey } from '../../core/access/persist';
import { errorMessageKey } from '../../core/api/errors';
import { useText } from '../../core/i18n/useText';
import { formatDate } from '../../core/i18n/format';
import { api, queryClient } from '../../core/services';
import { spacing } from '../../core/theme';
import { AppText, Heading } from '../../ui/AppText';
import { Button } from '../../ui/Button';
import { Screen } from '../../ui/Screen';
import { Sheet } from '../../ui/Sheet';
import { familyPath, useFamily } from '../child/data';
import { useSubmit } from '../child/forms';
import { FormError, Gate, NoAccess, Note } from '../child/ui';
import { refreshCards } from '../emergency/data';
import { ConsentText, grantConsent, useConsent } from '../health/consent';

const withdrawCall = (familyId: string, kind: ConsentKind, confirm: boolean) =>
  api.request(`${familyPath(familyId)}/consents/${kind}/withdraw`, {
    method: 'POST',
    body: { confirm },
    schema: withdrawConsentResponseSchema,
  });

/** Everything that may have been erased leaves the memory and, with the next save, the disk. */
export async function forgetErased(familyId: string): Promise<void> {
  const children = queryClient.getQueryData<{ id: string }[]>(familyKey(familyId, 'children'));
  await queryClient.resetQueries({ queryKey: familyKey(familyId) });
  await refreshCards(familyId, children?.map((child) => child.id) ?? []);
}

export function ConsentsScreen() {
  const { t } = useText();
  const { family, query } = useFamily();
  const parent = family?.role === 'PARENT';

  return (
    <Screen title={t('settings:consents')} back>
      {family && !parent ? (
        <NoAccess />
      ) : family ? (
        consentKindSchema.options.map((kind) => (
          <Consent key={kind} familyId={family.familyId} kind={kind} />
        ))
      ) : (
        <Gate queries={[query]}>{() => <Note>{t('consents:noFamily')}</Note>}</Gate>
      )}
    </Screen>
  );
}

function Consent({ familyId, kind }: { familyId: string; kind: ConsentKind }) {
  const { t } = useText();
  const router = useRouter();
  const { query, granted } = useConsent(familyId, kind);
  const [counts, setCounts] = useState<number | null>(null);
  const [result, setResult] = useState<'done' | 'scheduled' | null>(null);
  const [reading, setReading] = useState(false);

  const preview = useSubmit(
    () => withdrawCall(familyId, kind, false),
    (found) => setCounts(Object.values(found.counts).reduce((sum, n) => sum + n, 0)),
  );
  const withdraw = useSubmit(
    async () => {
      const done = await withdrawCall(familyId, kind, true);
      await forgetErased(familyId).catch(() => undefined);
      return done;
    },
    (done) => {
      setCounts(null);
      setResult(done.erasure ?? 'done');
    },
    () => setCounts(null),
  );
  const grant = useSubmit(() => grantConsent(familyId, kind));

  const mine = query.data?.find((consent) => consent.kind === kind && !consent.withdrawnAt);
  // Documents and parsing are asked for where they are first used.
  if (kind !== 'HEALTH_DATA' && !granted && !result) return null;
  const failure = preview.error ?? withdraw.error ?? grant.error;

  return (
    <View style={styles.section}>
      <Heading variant="heading">{t(`consents:kind.${kind}`)}</Heading>
      <Gate queries={[query]}>
        {() => (
          <>
            <AppText>
              {granted && mine
                ? t('consents:grantedOn', { date: formatDate(mine.grantedAt) })
                : t('consents:notGranted')}
            </AppText>
            {result ? (
              <AppText role="status">{t(`consents:withdrawnResult.${result}`)}</AppText>
            ) : null}
            {kind === 'HEALTH_DATA' ? (
              <Button label={t('consents:read')} variant="ghost" onPress={() => setReading(true)} />
            ) : null}
            {granted ? (
              <Button
                label={t('consents:withdraw')}
                variant="danger"
                loading={preview.pending}
                loadingLabel={t('states.loading')}
                onPress={() => preview.submit()}
              />
            ) : (
              <Button
                label={t('consents:grant')}
                variant="secondary"
                loading={grant.pending}
                loadingLabel={t('states.saving')}
                onPress={() => {
                  setResult(null);
                  setReading(true);
                }}
              />
            )}
          </>
        )}
      </Gate>
      <FormError message={failure ? t(errorMessageKey(failure)) : null} />
      {granted ? (
        <ConsentText visible={reading} onClose={() => setReading(false)} />
      ) : (
        <Sheet
          visible={reading}
          onClose={() => setReading(false)}
          title={t('consents:textTitle')}
          text={t('consents:healthData')}
        >
          <AppText>{t('consents:details.what')}</AppText>
          <AppText>{t('consents:details.who')}</AppText>
          <AppText>{t('consents:details.withdraw')}</AppText>
          <Button
            label={t('consents:agree')}
            onPress={() => {
              setReading(false);
              grant.submit();
            }}
          />
          <Button label={t('actions.cancel')} variant="ghost" onPress={() => setReading(false)} />
        </Sheet>
      )}
      <Sheet
        visible={counts !== null}
        onClose={() => setCounts(null)}
        title={t('consents:withdrawTitle')}
        text={t(`consents:withdrawText.${kind}`)}
      >
        {kind === 'DOCUMENT_PARSING' ? null : (
          <>
            <AppText variant="bodyStrong">
              {t('consents:recordsToDelete', { count: counts ?? 0 })}
            </AppText>
            <Button
              label={t('consents:exportFirst')}
              variant="secondary"
              onPress={() => {
                setCounts(null);
                router.push('/settings/export');
              }}
            />
          </>
        )}
        <Button
          label={t(`consents:withdrawConfirm.${kind}`)}
          variant="danger"
          loading={withdraw.pending}
          loadingLabel={t('states.saving')}
          onPress={() => withdraw.submit()}
        />
        <Button label={t('actions.cancel')} variant="ghost" onPress={() => setCounts(null)} />
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({ section: { gap: spacing[2] } });
