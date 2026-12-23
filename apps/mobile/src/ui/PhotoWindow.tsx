import { Image } from 'expo-image';
import { View } from 'react-native';
import { radii, useTheme } from '../core/theme';
import { AppText } from './AppText';

/** The arched photo window; without a photo it shows the first letter of the name. */
export function PhotoWindow({
  name,
  photoUri,
  large = false,
}: {
  name: string;
  /** A data or object URI: photos are fetched with authorisation and never cached on disk. */
  photoUri?: string | null | undefined;
  large?: boolean;
}) {
  const { colors } = useTheme();
  const width = large ? 84 : 64;
  return (
    <View
      aria-hidden
      style={{
        width,
        height: large ? 102 : 76,
        borderTopLeftRadius: width / 2,
        borderTopRightRadius: width / 2,
        borderBottomLeftRadius: radii.sm,
        borderBottomRightRadius: radii.sm,
        borderWidth: 3,
        borderColor: colors.surface,
        backgroundColor: colors.primarySoft,
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {photoUri ? (
        <Image
          source={{ uri: photoUri }}
          cachePolicy="none"
          contentFit="cover"
          style={{ width: '100%', height: '100%' }}
        />
      ) : (
        <AppText variant="title" color="onPrimarySoft" maxFontSizeMultiplier={1.2}>
          {name.trim().charAt(0).toLocaleUpperCase()}
        </AppText>
      )}
    </View>
  );
}
