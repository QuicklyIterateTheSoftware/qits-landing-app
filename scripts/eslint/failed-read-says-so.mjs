/**
 * A read that fails is said (ticket qits-5567). A `qitsResource` does it by itself: the shell's
 * `app-stale-note` tells of every one whose reload failed. Two ways around that are reported:
 *
 * - `showsReloadError: true`, which leaves a read out of that note, in a file that never asks for
 *   `reloadError()` (or `readFailed(…)`, which does): nothing would say it then;
 * - `const { data } = await SOME_OPERATION.fetch(…)`, which reads past the note and drops the
 *   `error`. Read through a `qitsResource`, or take the `error` and show it.
 *
 * Where a failure really is of no interest, disable the rule for the line and say why.
 */
export default {
  meta: {
    type: 'problem',
    docs: { description: 'A read that fails is said.' },
    schema: [],
    messages: {
      unsaid:
        'This read is left out of the note about failed refreshes, but this file never reads its reloadError(). Show it, or drop showsReloadError.',
      dropped:
        'This read drops its error, so nobody learns that it failed. Read it through a qitsResource, or take the error and show it.',
    },
  },
  create(context) {
    const text = context.sourceCode.getText();
    return {
      'CallExpression[callee.name="qitsResource"] Property[key.name="showsReloadError"][value.value=true]'(
        node,
      ) {
        if (!/\breloadError\(\)|\breadFailed\(/.test(text))
          context.report({ node, messageId: 'unsaid' });
      },
      'VariableDeclarator[id.type="ObjectPattern"] > AwaitExpression > CallExpression[callee.property.name="fetch"][callee.object.name=/^[A-Z][A-Z0-9_]+$/]'(
        node,
      ) {
        const { id } = node.parent.parent;
        if (!id.properties.some((p) => p.type === 'RestElement' || p.key.name === 'error'))
          context.report({ node: id, messageId: 'dropped' });
      },
    };
  },
};
