/** The project a work item is of, by its qualified id: `nodes` of `nodes-32`; none for other text. */
export function projectOfItem(qualifiedId: string | null | undefined): string | undefined {
  return qualifiedId?.trim().match(/^(.+)-\d+$/)?.[1];
}

/** The slug of the project a work item is of: the one its answer names, else its id's. */
export function projectOf(
  item: { readonly projectSlug?: string | null; readonly qualifiedId?: string | null } | undefined,
): string | undefined {
  return item?.projectSlug ?? projectOfItem(item?.qualifiedId);
}
