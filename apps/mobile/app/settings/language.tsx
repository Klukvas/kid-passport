import { LOCALES } from '@kp/shared';
import { Check } from 'lucide-react-native';
import { useText } from '../../src/core/i18n/useText';
import { languagePreference, setLanguage } from '../../src/core/i18n';
import { type LanguagePreference } from '../../src/core/i18n/locale';
import { useTheme } from '../../src/core/theme';
import { ListGroup, ListRow } from '../../src/ui/ListRow';
import { Screen } from '../../src/ui/Screen';

export default function LanguageScreen() {
  const { t } = useText();
  const { colors } = useTheme();
  const current = languagePreference.use();
  const options: LanguagePreference[] = ['system', ...LOCALES];

  return (
    <Screen title={t('settings:language')} back>
      <ListGroup>
        {options.map((option) => (
          <ListRow
            key={option}
            title={option === 'system' ? t('settings:systemLanguage') : t(`languages.${option}`)}
            onPress={() => void setLanguage(option)}
            trailing={
              current === option ? <Check size={20} color={colors.primary} aria-selected /> : null
            }
          />
        ))}
      </ListGroup>
    </Screen>
  );
}
