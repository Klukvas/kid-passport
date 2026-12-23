import { test } from 'node:test';
import { RuleTester } from 'eslint';
import plugin from './local-plugin.mjs';

RuleTester.describe = (_name, fn) => fn();
RuleTester.it = (_name, fn) => fn();

const tester = new RuleTester({
  languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
});

test('no-color-literal', () => {
  tester.run('no-color-literal', plugin.rules['no-color-literal'], {
    valid: ['const a = theme.color.primary;', 'const id = "issue #12";', 'const s = "red";'],
    invalid: [
      { code: 'const a = "#1D5A57";', errors: 1 },
      { code: 'const a = `border: 1px solid rgba(0,0,0,0.1)`;', errors: 1 },
      { code: 'const s = { backgroundColor: "white" };', errors: 1 },
      { code: '<Icon color="red" />;', errors: 1 },
    ],
  });
});

test('no-raw-jsx-text', () => {
  tester.run('no-raw-jsx-text', plugin.rules['no-raw-jsx-text'], {
    valid: ['<Text>{t("a.b")}</Text>;', '<Text> · </Text>;', '<View testID="home" />;'],
    invalid: [
      { code: '<Text>Hello</Text>;', errors: 1 },
      { code: '<Text>{"Привіт"}</Text>;', errors: 1 },
      { code: '<Text>{ok ? "Yes" : "No"}</Text>;', errors: 1 },
      { code: '<Input placeholder="Name" />;', errors: 1 },
    ],
  });
});
