/**
 * The heading's trail as it reads, such as `Qits›Contract project›contract-service`: the brand and
 * its crumbs, without the menu of applications beside the brand (qits-5015).
 */
export function trailText(): string {
  const items = document.querySelectorAll('nav[aria-label="Breadcrumb"] > ol > li');
  return [...items]
    .map((item) => {
      const crumb = item.cloneNode(true) as HTMLElement;
      crumb.querySelector('[data-ui-menu]')?.remove();
      return crumb.textContent?.trim() ?? '';
    })
    .join('');
}
