/** The project an idea is of, by its logical id: `nodes` of `nodes-i-32`; none for other text. */
export function projectOfIdea(ideaId: string | null | undefined): string | undefined {
  return ideaId?.trim().match(/^(.+)-i-\d+$/)?.[1];
}

/** The slug of the project an idea is of: the one its answer names, else its logical id's. */
export function projectOfIdeaEntry(
  idea: { readonly projectSlug?: string | null; readonly qualifiedId?: string | null } | undefined,
): string | undefined {
  return idea?.projectSlug ?? projectOfIdea(idea?.qualifiedId);
}
