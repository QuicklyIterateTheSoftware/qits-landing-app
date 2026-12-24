/** The repository of `entries` (the project's, as qits-githost lists them) named `name`. */
export function repositoryNamed<R extends { readonly name?: string | null }>(
  entries: readonly { readonly repository?: R | null }[],
  name: string,
): R | undefined {
  return (
    entries.find((entry) => !!name && entry.repository?.name === name)?.repository ?? undefined
  );
}
