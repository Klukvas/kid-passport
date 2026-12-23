import { LOCALES, userSchema } from '@kp/shared';
import { api } from '../../src/core/services';
import { useText } from '../../src/core/i18n/useText';
import { currentLocale, languagePreference, setLanguage } from '../../src/core/i18n';
import { type LanguagePreference } from '../../src/core/i18n/locale';
import { ListGroup, ListRow } from '../../src/ui/ListRow';
import { Screen } from '../../src/ui/Screen';

export default function LanguageScreen() {
  const { t } = useText();
  const current = languagePreference.use();
  const options: LanguagePreference[] = ['system', ...LOCALES];

  // Letters and reminders are written by the server, so it hears of the choice too.
  const choose = async (option: LanguagePreference) => {
    await setLanguage(option);
    await api
      .request('/me', { method: 'PATCH', body: { locale: currentLocale() }, schema: userSchema })
      .catch(() => undefined);
  };

  return (
    <Screen title={t('settings:language')} back>
      <ListGroup choiceLabel={t('settings:language')}>
        {options.map((option) => (
          <ListRow
            key={option}
            title={option === 'system' ? t('settings:systemLanguage') : t(`languages.${option}`)}
            onPress={() => void choose(option)}
            selected={current === option}
          />
        ))}
      </ListGroup>
    </Screen>
  );
}
