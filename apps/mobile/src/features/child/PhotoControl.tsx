import { Camera, ImagePlus, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useText } from '../../core/i18n/useText';
import { camera, type Photo } from '../../core/native/camera';
import { spacing } from '../../core/theme';
import { AppText } from '../../ui/AppText';
import { Button } from '../../ui/Button';
import { PhotoWindow } from '../../ui/PhotoWindow';
import { Sheet } from '../../ui/Sheet';
import { FormError } from './ui';

export function PhotoControl({
  name,
  uri,
  busy = false,
  onPick,
  onRemove,
}: {
  name: string;
  uri: string | null;
  busy?: boolean;
  onPick: (photo: Photo) => void;
  onRemove?: (() => void) | undefined;
}) {
  const { t } = useText();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);

  const choose = (from: () => Promise<Photo | null>) => {
    setOpen(false);
    setFailed(false);
    from().then(
      (photo) => photo && onPick(photo),
      () => setFailed(true),
    );
  };

  return (
    <View style={styles.root}>
      <View style={styles.row}>
        <PhotoWindow name={name} photoUri={uri} large />
        <View style={styles.side}>
          <Button
            label={uri ? t('children:changePhoto') : t('children:addPhoto')}
            variant="secondary"
            icon={Camera}
            loading={busy}
            loadingLabel={t('states.saving')}
            onPress={() => setOpen(true)}
          />
          <AppText variant="caption" color="inkMuted">
            {t('children:photoOptional')}
          </AppText>
        </View>
      </View>
      <FormError message={failed ? t('children:photoFailed') : null} />
      <Sheet visible={open} onClose={() => setOpen(false)} title={t('children:addPhoto')}>
        <Button
          label={t('children:takePhoto')}
          icon={Camera}
          onPress={() => choose(camera.takePhoto)}
        />
        <Button
          label={t('children:pickPhoto')}
          icon={ImagePlus}
          variant="secondary"
          onPress={() => choose(camera.pickPhoto)}
        />
        {uri && onRemove ? (
          <Button
            label={t('children:removePhoto')}
            icon={Trash2}
            variant="danger"
            onPress={() => {
              setOpen(false);
              onRemove();
            }}
          />
        ) : null}
        <Button label={t('actions.cancel')} variant="ghost" onPress={() => setOpen(false)} />
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing[2] },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing[3] },
  side: { flexGrow: 1, flexBasis: 160, gap: spacing[2] },
});
