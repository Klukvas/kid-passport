import { LOCALES } from '@kp/shared';
import { useText } from '../../src/core/i18n/useText';
import { languagePreference, setLanguage } from '../../src/core/i18n';
import { type LanguagePreference } from '../../src/core/i18n/locale';
import { ListGroup, ListRow } from '../../src/ui/ListRow';
import { Screen } from '../../src/ui/Screen';

export default function LanguageScreen() {
  const { t } = useText();
  const current = languagePreference.use();
  const options: LanguagePreference[] = ['system', ...LOCALES];

  return (
    <Screen title={t('settings:language')} back>
      <ListGroup choiceLabel={t('settings:language')}>
        {options.map((option) => (
          <ListRow
            key={option}
            title={option === 'system' ? t('settings:systemLanguage') : t(`languages.${option}`)}
            onPress={() => void setLanguage(option)}
            selected={current === option}
          />
        ))}
      </ListGroup>
    </Screen>
  );
}
