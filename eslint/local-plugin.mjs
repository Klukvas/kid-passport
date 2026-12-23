// Project rules that no maintained plugin covers on ESLint 10.

const COLOR_PATTERN =
  /(#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![0-9a-z_-]))|\b(?:rgba?|hsla?)\(/i;
const COLOR_PROPERTY = /^(?:color|.+Color|background|fill|stroke)$/;
const NAMED_COLOR = /^(?:black|white|red|green|blue|gray|grey|yellow|orange|purple|pink|brown)$/i;

const HAS_LETTER = /\p{L}/u;
const TEXT_ATTRIBUTES = new Set([
  'accessibilityHint',
  'accessibilityLabel',
  'alt',
  'aria-description',
  'aria-label',
  'label',
  'placeholder',
  'title',
]);

function propertyName(node) {
  if (node?.type === 'Identifier') return node.name;
  return typeof node?.value === 'string' ? node.value : undefined;
}

const noColorLiteral = {
  meta: {
    type: 'problem',
    schema: [],
    messages: { literal: 'Colour literals belong in the design tokens; read them from the theme.' },
  },
  create(context) {
    const report = (node) => context.report({ node, messageId: 'literal' });
    const isNamedColor = (node) => {
      const parent = node.parent;
      const key =
        parent?.type === 'Property' && parent.value === node
          ? propertyName(parent.key)
          : parent?.type === 'JSXAttribute'
            ? parent.name.name
            : undefined;
      return key !== undefined && COLOR_PROPERTY.test(key) && NAMED_COLOR.test(node.value);
    };
    return {
      Literal(node) {
        if (typeof node.value !== 'string') return;
        if (COLOR_PATTERN.test(node.value) || isNamedColor(node)) report(node);
      },
      TemplateElement(node) {
        if (COLOR_PATTERN.test(node.value.raw)) report(node);
      },
    };
  },
};

function literalText(node) {
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node?.type === 'TemplateLiteral') return node.quasis.map((q) => q.value.raw).join('');
  if (node?.type === 'ConditionalExpression') {
    return `${literalText(node.consequent) ?? ''}${literalText(node.alternate) ?? ''}`;
  }
  if (node?.type === 'LogicalExpression') return literalText(node.right);
  return undefined;
}

const noRawJsxText = {
  meta: {
    type: 'problem',
    schema: [],
    messages: { raw: 'User-facing text must come from the i18n dictionaries.' },
  },
  create(context) {
    const check = (node, text) => {
      if (text && HAS_LETTER.test(text)) context.report({ node, messageId: 'raw' });
    };
    return {
      JSXText(node) {
        check(node, node.value);
      },
      JSXExpressionContainer(node) {
        if (node.parent.type === 'JSXAttribute') return;
        check(node, literalText(node.expression));
      },
      JSXAttribute(node) {
        if (!TEXT_ATTRIBUTES.has(node.name.name)) return;
        const value = node.value;
        check(
          node,
          value?.type === 'JSXExpressionContainer'
            ? literalText(value.expression)
            : literalText(value),
        );
      },
    };
  },
};

export default {
  meta: { name: 'local' },
  rules: { 'no-color-literal': noColorLiteral, 'no-raw-jsx-text': noRawJsxText },
};
