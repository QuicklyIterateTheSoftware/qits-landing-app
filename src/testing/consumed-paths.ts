import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';

/**
 * What the app's operations say they read, held against the generated types (qits-5158).
 *
 * `Consumed` drops a path its type does not have, and the pact leaves out what no recording holds,
 * so a field a provider took away goes unnoticed: the page just shows nothing. This finds such a
 * path. It reads every `qitsOperation({…})` in `src/app` with the TypeScript compiler, so an
 * operation is covered from the moment it is declared, wherever its `consumes` list is written.
 */

/** One declared operation, its `consumes` list and the type of its answer. */
export interface DeclaredOperation {
  readonly operationId: string;
  readonly consumes: readonly string[];
  /** The paths of `paths` the operation's 2xx answer does not have, each as it is written. */
  missing(paths: readonly string[]): readonly string[];
}

const SOURCE = resolve(process.cwd(), 'src/app');

/** The operations of `provider` declared in `src/app`, in the order of their files. */
export function declaredOperations(provider: string): readonly DeclaredOperation[] {
  const files = readdirSync(SOURCE, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.operations.ts'))
    .sort()
    .map((file) => join(SOURCE, file));
  const config = resolve(process.cwd(), 'tsconfig.json');
  const { options } = ts.parseJsonConfigFileContent(
    ts.readConfigFile(config, ts.sys.readFile).config,
    ts.sys,
    process.cwd(),
  );
  const program = ts.createProgram(files, { ...options, noEmit: true, types: [] });
  const checker = program.getTypeChecker();

  const found: DeclaredOperation[] = [];
  for (const file of files) {
    const visit = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        node.expression.getText() === 'qitsOperation' &&
        node.arguments.length === 1
      ) {
        const declared = operation(checker, node.arguments[0], provider);
        if (declared) found.push(declared);
      }
      ts.forEachChild(node, visit);
    };
    const source = program.getSourceFile(file);
    if (source) visit(source);
  }
  return found;
}

/** The operation `config` declares, or undefined when it is another provider's. */
function operation(
  checker: ts.TypeChecker,
  config: ts.Expression,
  provider: string,
): DeclaredOperation | undefined {
  const typeOf = (name: string): ts.Type => {
    const member = ts.isObjectLiteralExpression(config)
      ? config.properties.find((entry) => entry.name?.getText() === name)
      : undefined;
    if (!member || !ts.isPropertyAssignment(member)) {
      throw new Error(`An operation names no '${name}': ${config.getText()}`);
    }
    return checker.getTypeAtLocation(member.initializer);
  };
  const literal = (type: ts.Type): string => {
    if (!type.isStringLiteral()) {
      throw new Error(`Not one string, but ${checker.typeToString(type)}: ${config.getText()}`);
    }
    return type.value;
  };
  if (literal(typeOf('provider')) !== provider) return undefined;

  const list = typeOf('consumes');
  if (!checker.isTupleType(list)) {
    throw new Error(`'consumes' is no list of literals: ${config.getText()}`);
  }
  // The generated function answers `RequestResult<…Responses, …Errors, ThrowOnError>`.
  const [responses] =
    typeOf('call').getCallSignatures()[0]?.getReturnType().aliasTypeArguments ?? [];
  const answer = responses?.getProperties().find((status) => /^2/.test(status.name));
  if (!answer) throw new Error(`'call' is no generated function: ${config.getText()}`);
  const answered = checker.getTypeOfSymbolAtLocation(answer, config);
  return {
    operationId: literal(typeOf('operationId')),
    consumes: checker.getTypeArguments(list as ts.TypeReference).map(literal),
    missing: (paths) => paths.filter((path) => !holds(checker, config, answered, stepsOf(path))),
  };
}

/** `requests[].sources[].name` as its steps: `requests`, `[]`, `sources`, `[]`, `name`. */
const stepsOf = (path: string): readonly string[] => path.match(/\[\]|[^.[\]]+/g) ?? [];

/** Whether `type` has the path, looked up in each member of a union that is not null. */
function holds(
  checker: ts.TypeChecker,
  at: ts.Node,
  type: ts.Type,
  [step, ...rest]: readonly string[],
): boolean {
  if (step === undefined) return true;
  const present = checker.getNonNullableType(type);
  return (present.isUnion() ? present.types : [present]).some((member) => {
    const next = step === '[]' ? member.getNumberIndexType() : fieldOf(checker, at, member, step);
    return !!next && holds(checker, at, next, rest);
  });
}

/** The type of `type`'s field `name`, a map's value for any name; undefined when it has none. */
function fieldOf(checker: ts.TypeChecker, at: ts.Node, type: ts.Type, name: string) {
  const field = type.getProperty(name);
  return field ? checker.getTypeOfSymbolAtLocation(field, at) : type.getStringIndexType();
}
