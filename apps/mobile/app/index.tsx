import { brand } from '@kp/config';
import { Text, View } from 'react-native';

export default function IndexScreen() {
  return (
    <View>
      <Text accessibilityRole="header">{brand.name}</Text>
    </View>
  );
}
