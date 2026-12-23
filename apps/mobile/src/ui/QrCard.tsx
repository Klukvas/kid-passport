import { colors as palette } from '@kp/shared';
import { Copy, Share2, ShieldAlert } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useText } from '../core/i18n/useText';
import QRCode from 'react-native-qrcode-svg';
import { formatDate } from '../core/i18n/format';
import { raiseBrightness } from '../core/native/brightness';
import { radii, spacing, useTheme } from '../core/theme';
import { AppText } from './AppText';
import { Button } from './Button';
import { shadow } from './elevation';
import { Segmented } from './Segmented';
import { Sheet } from './Sheet';
import { Skeleton } from './Skeleton';

export type LinkTtl = '24h' | '30d' | '1y';

export interface QrCardProps {
  state: 'active' | 'inactive' | 'creating';
  url?: string;
  expiresAt?: string;
  opens?: number;
  /** Shown from the cache: revoking needs the server. */
  offline?: boolean;
  ttl: LinkTtl;
  onTtlChange: (ttl: LinkTtl) => void;
  onCreate: () => void;
  onShare: () => void;
  onRevoke: () => void;
  /** Offers a further link while one is shown. */
  createAnother?: boolean;
  onCopy?: () => void;
  /** No link has ever been made, so there is none to call expired. */
  unused?: boolean;
}

const QR_SIZE = 208;

export function QrCard({
  state,
  url,
  expiresAt,
  opens = 0,
  offline = false,
  ttl,
  onTtlChange,
  onCreate,
  onShare,
  onRevoke,
  createAnother = false,
  onCopy,
  unused = false,
}: QrCardProps) {
  const { colors, scheme } = useTheme();
  const { t } = useText();
  const [confirming, setConfirming] = useState(false);
  const active = state === 'active' && Boolean(url);

  useEffect(() => {
    if (!active) return;
    const raised = raiseBrightness();
    return () => void raised.then((restore) => restore());
  }, [active]);

  return (
    <View style={styles.root}>
      {unused && state !== 'creating' ? null : (
        <View style={[styles.card, { backgroundColor: colors.surface }, shadow(2, scheme)]}>
          <View style={[styles.header, { backgroundColor: colors.danger }]}>
            <ShieldAlert size={20} color={colors.onDanger} aria-hidden />
            <AppText variant="meta" color="onDanger" style={styles.headerText}>
              {active ? t('card.showCode') : t('emergency:title')}
            </AppText>
          </View>
          {active && url ? (
            <>
              {/* Dark on white with a quiet zone in both themes, so that any camera reads it. */}
              <View style={styles.plateRow}>
                <View role="img" aria-label={t('emergency:link.title')} style={styles.plate}>
                  <QRCode
                    value={url}
                    size={QR_SIZE}
                    color={palette.light.ink}
                    backgroundColor={palette.light.onPrimary}
                  />
                </View>
              </View>
              <View aria-hidden style={[styles.perforation, { borderColor: colors.lineStrong }]} />
              <View style={styles.facts}>
                {expiresAt ? (
                  <View accessible>
                    <AppText variant="meta" color="inkMuted">
                      {t('card.validUntil')}
                    </AppText>
                    <AppText variant="bodyStrong">{formatDate(expiresAt)}</AppText>
                  </View>
                ) : null}
                <View accessible>
                  <AppText variant="meta" color="inkMuted">
                    {t('card.opensLabel')}
                  </AppText>
                  <AppText variant="bodyStrong">{String(opens)}</AppText>
                </View>
              </View>
            </>
          ) : state === 'creating' ? (
            <View style={styles.body}>
              <Skeleton height={QR_SIZE} />
            </View>
          ) : (
            <View style={styles.body}>
              <AppText center>{t('emergency:link.inactive')}</AppText>
            </View>
          )}
        </View>
      )}

      {offline ? (
        <AppText variant="caption" color="inkMuted">
          {t('states.offlineRead')}
        </AppText>
      ) : null}
      <Segmented
        label={t('card.newLinkDuration')}
        value={ttl}
        onChange={onTtlChange}
        options={[
          { value: '24h', label: t('emergency:link.ttl24h') },
          { value: '30d', label: t('emergency:link.ttl30d') },
          { value: '1y', label: t('emergency:link.ttl1y') },
        ]}
      />
      {active ? (
        <>
          <Button label={t('actions.share')} icon={Share2} onPress={onShare} />
          {onCopy ? (
            <Button
              label={t('emergency:link.copy')}
              icon={Copy}
              variant="secondary"
              onPress={onCopy}
            />
          ) : null}
          <Button
            label={t('emergency:link.revoke')}
            variant="danger"
            disabled={offline}
            onPress={() => setConfirming(true)}
          />
          {createAnother ? (
            <Button
              label={t('emergency:link.createAnother')}
              variant="ghost"
              disabled={offline}
              onPress={onCreate}
            />
          ) : null}
        </>
      ) : (
        <Button
          label={t('emergency:link.create')}
          loading={state === 'creating'}
          loadingLabel={t('states.saving')}
          disabled={offline}
          onPress={onCreate}
        />
      )}
      <Sheet
        visible={confirming}
        onClose={() => setConfirming(false)}
        title={t('emergency:link.revoke')}
        text={t('emergency:link.revokeConfirm')}
      >
        <Button
          label={t('emergency:link.revoke')}
          variant="danger"
          onPress={() => {
            setConfirming(false);
            onRevoke();
          }}
        />
        <Button label={t('actions.cancel')} variant="ghost" onPress={() => setConfirming(false)} />
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing[3] },
  card: { borderRadius: radii.lg, overflow: 'hidden' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
  },
  headerText: { flex: 1, textAlign: 'right' },
  plateRow: { alignItems: 'center', paddingVertical: spacing[3] },
  plate: { padding: spacing[3], borderRadius: radii.sm, backgroundColor: palette.light.onPrimary },
  perforation: { borderTopWidth: 2, borderStyle: 'dashed' },
  facts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: spacing[3],
    padding: spacing[4],
  },
  body: { padding: spacing[4] },
});
