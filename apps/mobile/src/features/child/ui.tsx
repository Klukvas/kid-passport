import { ChevronDown, TriangleAlert, WifiOff } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { errorMessageKey } from '../../core/api/errors';
import { useText } from '../../core/i18n/useText';
import { radii, spacing, touch, useTheme } from '../../core/theme';
import { AppText } from '../../ui/AppText';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { ListGroup, ListRow } from '../../ui/ListRow';
import { Sheet } from '../../ui/Sheet';
import { Skeleton } from '../../ui/Skeleton';
import { Touchable } from '../../ui/Touchable';

interface GateQuery {
  data: unknown;
  isError: boolean;
  error: unknown;
  fetchStatus: string;
  refetch: () => unknown;
}

/**
 * Loading, offline and error states of the data a screen cannot do without. Saved data is shown
 * even when refreshing it failed.
 */
export function Gate({
  queries,
  children,
}: {
  queries: readonly GateQuery[];
  children: () => ReactNode;
}) {
  const { t } = useText();
  const { colors } = useTheme();
  const missing = queries.filter((query) => query.data === undefined);
  if (missing.length === 0) return <>{children()}</>;
  const retry = () => missing.forEach((query) => void query.refetch());
  const action = { label: t('actions.retry'), onPress: retry };
  const failed = missing.find((query) => query.isError);
  if (failed) {
    return (
      <EmptyState
        icon={TriangleAlert}
        title={t('states.loadFailed')}
        text={t(errorMessageKey(failed.error))}
        action={action}
      />
    );
  }
  if (missing.some((query) => query.fetchStatus === 'paused')) {
    return (
      <EmptyState
        icon={WifiOff}
        title={t('states.loadFailed')}
        text={t('states.offlineAction')}
        action={action}
      />
    );
  }
  return (
    <View style={styles.stack} aria-busy aria-label={t('states.loading')}>
      <ActivityIndicator color={colors.primary} />
      <Skeleton height={120} />
      <Skeleton height={60} />
      <Skeleton height={60} />
    </View>
  );
}

/** A destructive choice: the danger action first, the safe one below. */
export function ConfirmSheet({
  visible,
  title,
  text,
  confirmLabel,
  pending = false,
  onConfirm,
  onClose,
}: {
  visible: boolean;
  title: string;
  text: string;
  confirmLabel: string;
  pending?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { t } = useText();
  return (
    <Sheet visible={visible} onClose={onClose} title={title} text={text}>
      <Button
        label={confirmLabel}
        variant="danger"
        loading={pending}
        loadingLabel={t('states.saving')}
        onPress={onConfirm}
      />
      <Button label={t('actions.cancel')} variant="ghost" onPress={onClose} />
    </Sheet>
  );
}

/** A field whose value is picked from a list in a sheet. */
export function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
  error,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  error?: string | null;
}) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const shown = options.find((option) => option.value === value)?.label ?? '';
  return (
    <View style={styles.field}>
      <AppText variant="label" aria-hidden>
        {label}
      </AppText>
      <Touchable
        role="button"
        aria-label={`${label}, ${shown}`}
        onPress={() => setOpen(true)}
        style={[
          styles.box,
          {
            borderColor: error ? colors.danger : colors.lineStrong,
            backgroundColor: colors.surface,
          },
        ]}
      >
        <AppText style={styles.grow}>{shown}</AppText>
        <ChevronDown size={20} color={colors.inkMuted} aria-hidden />
      </Touchable>
      {error ? <FormError message={error} /> : null}
      <Sheet visible={open} onClose={() => setOpen(false)} title={label}>
        <ListGroup choiceLabel={label}>
          {options.map((option) => (
            <ListRow
              key={option.value}
              title={option.label}
              selected={option.value === value}
              onPress={() => {
                onChange(option.value);
                setOpen(false);
              }}
            />
          ))}
        </ListGroup>
      </Sheet>
    </View>
  );
}

export function FormError({ message }: { message: string | null }) {
  return message ? (
    <AppText variant="label" color="danger" role="alert" aria-live="polite">
      {message}
    </AppText>
  ) : null;
}

export function Note({ children }: { children: string }) {
  return (
    <AppText variant="label" color="inkMuted">
      {children}
    </AppText>
  );
}

/** For a screen the role has no right to, reached by an old link. */
export function NoAccess() {
  const { t } = useText();
  return <EmptyState icon={TriangleAlert} title={t('errors:FORBIDDEN')} />;
}

export const styles = StyleSheet.create({
  stack: { gap: spacing[3] },
  field: { gap: spacing[2] },
  box: {
    minHeight: touch.control,
    borderRadius: radii.sm,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[2],
  },
  grow: { flex: 1, minWidth: 0 },
});
