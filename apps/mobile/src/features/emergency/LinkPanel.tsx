import { Ban, QrCode } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { errorMessageKey } from '../../core/api/errors';
import { useText } from '../../core/i18n/useText';
import { formatDate } from '../../core/i18n/format';
import { files } from '../../core/native/files';
import { useOnline } from '../../core/network/online';
import { spacing } from '../../core/theme';
import { IconButton } from '../../ui/IconButton';
import { ListGroup, ListRow } from '../../ui/ListRow';
import { QrCard, type LinkTtl } from '../../ui/QrCard';
import { SectionHeader } from '../../ui/SectionHeader';
import { useToast } from '../../ui/Toast';
import { isRowLimit, useSubmit } from '../child/forms';
import { ConfirmSheet, FormError, Gate, Note } from '../child/ui';
import { createLink, revokeLink, useLinkAddress, useLinks } from './data';

export function LinkPanel({ familyId, childId }: { familyId: string; childId: string }) {
  const { t } = useText();
  const toast = useToast();
  const online = useOnline();
  const links = useLinks(familyId, childId, true);
  const [ttl, setTtl] = useState<LinkTtl>('30d');
  const [picked, setPicked] = useState<string>();
  const [revoking, setRevoking] = useState<string>();
  const active = links.data?.filter((link) => link.active) ?? [];
  const current = active.find((link) => link.id === picked) ?? active[0];
  const address = useLinkAddress(familyId, childId, current?.id);

  const create = useSubmit(
    () => createLink(familyId, childId, ttl),
    (id) => setPicked(id),
  );
  const revoke = useSubmit(
    (id: string) => revokeLink(familyId, childId, id),
    () => {
      setRevoking(undefined);
      toast({ message: t('emergency:link.revoked') });
    },
    () => {
      setRevoking(undefined);
      toast({ message: t('emergency:link.revokeFailed'), tone: 'error' });
    },
  );
  const url = address.data?.url;
  const share = () => url && void files.shareText(url).catch(() => undefined);
  const copy = () =>
    url &&
    void files.copy(url).then(
      () => toast({ message: t('emergency:link.copied') }),
      () => toast({ message: t('errors:unknown'), tone: 'error' }),
    );

  return (
    <View style={styles.root}>
      <SectionHeader title={t('emergency:link.title')} />
      <Note>{t('emergency:link.hint')}</Note>
      <Gate queries={[links]}>
        {() => (
          <>
            <QrCard
              state={create.pending ? 'creating' : current && url ? 'active' : 'inactive'}
              {...(url ? { url } : {})}
              {...(current ? { expiresAt: current.expiresAt, opens: current.openCount } : {})}
              offline={!online}
              ttl={ttl}
              onTtlChange={setTtl}
              onCreate={() => create.submit()}
              onShare={share}
              onRevoke={() => current && revoke.submit(current.id)}
              createAnother
              onCopy={copy}
              unused={links.data?.length === 0}
            />
            {url && current ? <Note>{t('emergency:link.opensNote')}</Note> : null}
            <FormError
              message={
                create.error
                  ? isRowLimit(create.error)
                    ? t('emergency:link.tooMany')
                    : t(errorMessageKey(create.error))
                  : address.error
                    ? t(errorMessageKey(address.error))
                    : null
              }
            />
            {links.data?.length ? (
              <>
                <SectionHeader title={t('emergency:link.all')} />
                <ListGroup>
                  {links.data.slice(0, Math.max(active.length, 5)).map((link) => {
                    const date = formatDate(link.expiresAt);
                    const state = link.revokedAt
                      ? t('emergency:link.stateRevoked')
                      : link.active
                        ? t('emergency:link.expires', { date })
                        : t('emergency:link.stateExpired');
                    const created = t('emergency:link.createdOn', {
                      date: formatDate(link.createdAt),
                    });
                    return (
                      <ListRow
                        key={link.id}
                        title={created}
                        subtitle={`${state} · ${t('emergency:link.opens', { count: link.openCount })}`}
                        {...(link.active
                          ? {
                              trailing: (
                                <View style={styles.actions}>
                                  <IconButton
                                    label={`${t('emergency:link.show')}: ${created}`}
                                    icon={QrCode}
                                    onPress={() => setPicked(link.id)}
                                  />
                                  <IconButton
                                    label={`${t('emergency:link.revoke')}: ${created}`}
                                    icon={Ban}
                                    onPress={() => setRevoking(link.id)}
                                  />
                                </View>
                              ),
                            }
                          : {})}
                      />
                    );
                  })}
                </ListGroup>
              </>
            ) : null}
          </>
        )}
      </Gate>
      <ConfirmSheet
        visible={revoking !== undefined}
        title={t('emergency:link.revoke')}
        text={t('emergency:link.revokeConfirm')}
        confirmLabel={t('emergency:link.revoke')}
        pending={revoke.pending}
        onConfirm={() => revoking && revoke.submit(revoking)}
        onClose={() => setRevoking(undefined)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing[3] },
  actions: { flexDirection: 'row' },
});
