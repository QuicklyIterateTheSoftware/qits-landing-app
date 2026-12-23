import {
  ASTWithSource,
  Binary,
  Call,
  Conditional,
  ImplicitReceiver,
  LiteralPrimitive,
  ParenthesizedExpression,
  PrefixNot,
  PropertyRead,
  SafePropertyRead,
  TmplAstRecursiveVisitor,
  parseTemplate,
  tmplAstVisitAll,
} from '@angular/compiler';

/** An expression without the wrappers that say nothing. */
function bare(ast) {
  while (ast instanceof ASTWithSource || ast instanceof ParenthesizedExpression)
    ast = ast instanceof ASTWithSource ? ast.ast : ast.expression;
  return ast;
}

const literal = (ast) => (ast instanceof LiteralPrimitive ? ast.value : undefined);

/** The states of a read: a template that names one of them has asked how the read stands. */
const STATES = new Set(['loading', 'error', 'loaded']);

/** What the component's computed called by `ast` stands for: `empty`, `count`, or undefined. */
const asks = (ast, computeds) =>
  ast instanceof Call && ast.receiver instanceof PropertyRead
    ? computeds.get(ast.receiver.name)
    : undefined;

/** `x.length`, `x.size`, or a computed that returns one. */
const isCount = (ast, computeds) =>
  asks(ast, computeds) === 'count' ||
  ((ast instanceof PropertyRead || ast instanceof SafePropertyRead) &&
    (ast.name === 'length' || ast.name === 'size'));

/**
 * What a condition says of a list when it holds: `empty` (it has no entries), `known` (how the read
 * stands is asked, `state() === 'loaded'`, or something of the answer is there), or undefined
 * (neither, such as `state() !== 'error'`). `negated` reads the condition as not holding.
 */
function says(ast, computeds, negated = false) {
  ast = bare(ast);
  const there = negated ? undefined : 'known';
  if (ast instanceof PrefixNot) return says(ast.expression, computeds, !negated);
  if (ast instanceof Binary) {
    const { operation, left, right } = ast;
    if (operation === '&&' || operation === '||') {
      const sides = [says(left, computeds, negated), says(right, computeds, negated)];
      // Both sides hold: one that knows the answer is enough. Else either may be the reason.
      if ((operation === '&&') !== negated)
        return sides.includes('known') ? 'known' : (sides[0] ?? sides[1]);
      if (sides.includes('empty')) return 'empty';
      return sides[0] === sides[1] ? sides[0] : undefined;
    }
    const equal = /^===?$/.test(operation);
    if (equal || /^!==?$/.test(operation)) {
      if (isCount(bare(left), computeds) && literal(right) === 0)
        return equal !== negated ? 'empty' : 'known';
      if (STATES.has(literal(right))) return equal !== negated ? 'known' : undefined;
      return undefined;
    }
    if (isCount(bare(left), computeds) && operation === '>' && literal(right) === 0)
      return negated ? 'empty' : 'known';
    return undefined;
  }
  if (isCount(ast, computeds)) return negated ? 'empty' : 'known';
  if (asks(ast, computeds) === 'empty') return negated ? 'known' : 'empty';
  if (ast instanceof Call && ast.receiver.name === 'hasValue') return there;
  // A variable of the template that holds something, such as the row of an `@let`.
  if (ast instanceof PropertyRead && ast.receiver instanceof ImplicitReceiver) return there;
  return undefined;
}

/** What an element's `class` / `class.hidden` bindings say of the data while it is shown. */
function shownWhen(element, computeds) {
  for (const input of element.inputs ?? []) {
    const value = bare(input.value);
    if (input.name === 'hidden' || input.name === 'invisible') return says(value, computeds, true);
    if (input.name === 'class' && value instanceof Conditional) {
      const hides = (ast) => /\b(?:hidden|invisible)\b/.test(literal(bare(ast)) ?? '');
      if (hides(value.falseExp)) return says(value.condition, computeds);
      if (hides(value.trueExp)) return says(value.condition, computeds, true);
    }
  }
  return undefined;
}

/** The empty texts of a template that show whatever its data's state: their source spans. */
export function hastyEmptyTexts(text, url, computeds = new Map()) {
  let nodes;
  try {
    nodes = parseTemplate(text, url).nodes;
  } catch {
    return []; // the build reports it
  }
  const found = [];
  let known = false;
  let spinner = false; // whether a `ui-spinner` is around
  let empty; // the block or element around that shows on an empty list, by its span
  const inside = (span, said, visit) => {
    const before = [known, empty];
    if (said === 'known') known = true;
    if (said === 'empty' && !known) empty = span;
    visit();
    [known, empty] = before;
  };
  const hasText = () => {
    if (empty && !known && !found.includes(empty)) found.push(empty);
  };
  class Visitor extends TmplAstRecursiveVisitor {
    visitIfBlock(block) {
      const passed = []; // what the earlier conditions say by not holding
      for (const branch of block.branches) {
        const own = branch.expressionAlias
          ? 'known'
          : branch.expression && says(branch.expression, computeds);
        const said = [...passed, own];
        // `@else` after an empty list has entries; after a list with entries it is empty.
        const meaning = said.includes('known') ? 'known' : said.find(Boolean);
        inside(branch.startSourceSpan, meaning, () => super.visitIfBlockBranch(branch));
        if (branch.expression)
          passed.push(
            branch.expressionAlias ? undefined : says(branch.expression, computeds, true),
          );
      }
    }
    visitForLoopBlock(block) {
      inside(undefined, 'known', () => tmplAstVisitAll(this, block.children));
      if (block.empty)
        inside(block.empty.startSourceSpan, 'empty', () =>
          tmplAstVisitAll(this, block.empty.children),
        );
    }
    visitSwitchBlock(block) {
      const cases = (group) => group.cases.map((c) => c.expression && literal(bare(c.expression)));
      const named = new Set(block.groups.flatMap(cases));
      const failed = named.has('loading') && named.has('error'); // so `@default` is the answer
      for (const group of block.groups) {
        const asked = cases(group).some((c) => STATES.has(c) || (failed && c === null));
        inside(undefined, asked ? 'known' : undefined, () => tmplAstVisitAll(this, group.children));
      }
    }
    visitTemplate(template) {
      // `let-row`: the outlet hands over something that is there.
      const said = template.variables.length ? 'known' : undefined;
      inside(undefined, said, () => super.visitTemplate(template));
    }
    visitElement(element) {
      // It waits for the answer itself: for its spinner's, or for the state it is given.
      if (element.inputs.some((input) => input.name === 'uiEmptyText')) return;
      if (spinner && element.attributes.some((a) => a.name === 'uiEmptyText')) return;
      const before = [known, spinner];
      // A spinner has a read of its own: what is known around it says nothing of that one.
      if (element.name === 'ui-spinner') [known, spinner] = [false, true];
      inside(element.startSourceSpan, shownWhen(element, computeds), () =>
        super.visitElement(element),
      );
      [known, spinner] = before;
    }
    visitText(node) {
      if (/\p{L}/u.test(node.value)) hasText();
    }
    visitBoundText() {
      hasText();
    }
  }
  tmplAstVisitAll(new Visitor(), nodes);
  return found;
}

/** What the body of a computed asks of a list, unless it asks for the answer too. */
function kindOf(body) {
  if (/'loaded'|\.hasValue\(\)/.test(body)) return undefined;
  if (/\.(?:length|size) === 0|!this\.[^&|]*\.(?:length|size)\b/.test(body)) return 'empty';
  return /\.(?:length|size)(?: \?\? 0)?,?\s*\)$/.test(body) ? 'count' : undefined;
}

/**
 * An empty text ("No targets are declared yet.") waits for the answer (ticket qits-5076): a list
 * has no entries while it is loading and after a failed load too, and a person reads the text as
 * the answer.
 *
 * Read are the components that make a read or show one's state (`qitsResource(…)`, `<ui-spinner>`).
 * Reported is text they show on an empty list: `@empty`, `@if (rows().length === 0)`, the `@else` of
 * `@if (rows().length)`, a `[class.hidden]` or `[class]` binding of the same, and a `computed` that
 * only asks that. Not reported is
 *
 * - an element with `uiEmptyText` inside a `ui-spinner`, or with a state of its own
 *   (`[uiEmptyText]="state()"`): it shows only once that has loaded;
 * - text where something around it, up to the nearest `ui-spinner`, asks for the state
 *   (`state() === 'loaded'`) or holds an answer (`@if (node(); as shown)`, a row of an `@for`, a
 *   list with entries). So a list inside an entity that is there is never reported.
 *
 * Inline templates only, which is every template of this app.
 */
export default {
  meta: {
    type: 'problem',
    docs: { description: 'An empty text shows only once the answer is there.' },
    schema: [],
    messages: {
      hasty:
        'This empty text also shows while the list is loading and after a failed load. Put uiEmptyText on its element, inside the list\'s <ui-spinner>, or [uiEmptyText]="state()" without one.',
    },
  },
  create(context) {
    const { sourceCode } = context;
    return {
      'ClassDeclaration > Decorator[expression.callee.name="Component"] Property[key.name="template"] > TemplateLiteral[expressions.length=0]'(
        node,
      ) {
        const { body } = sourceCode.getAncestors(node).find((n) => n.type === 'ClassDeclaration');
        const text = node.quasis[0].value.raw;
        // A component that is only given its list is shown when its parent has it.
        if (!text.includes('<ui-spinner') && !sourceCode.getText(body).includes('qitsResource('))
          return;
        const computeds = new Map();
        for (const { key, value } of body.body) {
          if (value?.type === 'CallExpression' && value.callee.name === 'computed')
            computeds.set(key.name, kindOf(sourceCode.getText(value)));
        }
        const start = node.range[0] + 1;
        for (const span of hastyEmptyTexts(text, context.filename, computeds)) {
          context.report({
            loc: {
              start: sourceCode.getLocFromIndex(start + span.start.offset),
              end: sourceCode.getLocFromIndex(start + span.end.offset),
            },
            messageId: 'hasty',
          });
        }
      },
    };
  },
};
