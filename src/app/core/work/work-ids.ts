/** The project a work item is of, by its qualified id: `nodes` of `nodes-32`; none for other text. */
export function projectOfItem(qualifiedId: string | null | undefined): string | undefined {
  return qualifiedId?.trim().match(/^(.+)-\d+$/)?.[1];
}
