import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { itemMark } from '@qits/angular';
import type { LanguageLines } from '$core/loc/lines-of-code';

/**
 * A lines-of-code table (qits-3653, taken out of the project card): one row per language, its main
 * and test lines apart, thousands separated with commas. The rows come cut already
 * (`languageRows`); with none, one cell four rows tall says "No lines yet" once `loaded`, and
 * nothing before. When the git host cannot read a repository the lines are of (qits-4766),
 * `unreadable` says so: below the rows, or in place of "No lines yet".
 *
 * The project card shows a project's lines, a repository tile one repository's. The rows are sums
 * `lineTotals` makes of `LinesOfCode`'s read, a root service's value the data-marks rule cannot
 * trace, so they carry plain marks: the table names qits-githost's `listLoc` as its source, each
 * row its language (`data-qits-item`), and each value the languages it is summed from.
 */
@Component({
  selector: 'app-language-lines',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <table
      class="languages w-full border-collapse text-[0.8125rem] tabular-nums"
      data-qits-source="qits-githost-service#listLoc"
    >
      <thead class="text-[0.5417rem] text-fg-muted">
        <tr>
          <th scope="col" class="pt-[calc(0.40625rem+1px)] pb-px pr-6 pl-2 text-left font-normal">
            Language
          </th>
          <th scope="col" class="px-2 pt-[calc(0.40625rem+1px)] pb-px text-right font-normal">
            Main
          </th>
          <th scope="col" class="pt-[calc(0.40625rem+1px)] pb-px pr-2 pl-4 text-right font-normal">
            Tests
          </th>
        </tr>
      </thead>
      <tbody>
        @if (!rows().length) {
          <!-- No rows to show: one cell four rows tall, any message in its middle. -->
          <tr>
            <td
              colspan="3"
              class="lines h-[calc(4*(1.21875rem+2px))] text-center align-middle text-fg-muted"
            >
              @if (unreadable(); as message) {
                <span
                  class="unreadable block px-2 text-danger"
                  data-qits-derived="entries.status"
                  >{{ message }}</span
                >
              } @else {
                {{ loaded() ? 'No lines yet' : '' }}
              }
            </td>
          </tr>
        } @else {
          @for (row of rows(); track row.language) {
            <tr class="even:bg-surface-muted" [attr.data-qits-item]="item(row)">
              <th
                scope="row"
                class="py-px pr-6 pl-2 text-left font-normal"
                data-qits-derived="entries.languages.language"
              >
                {{ row.language }}
              </th>
              <td class="px-2 py-px text-right" data-qits-derived="entries.languages.mainLines">
                {{ format(row.main) }}
              </td>
              <td
                class="py-px pr-2 pl-4 text-right"
                data-qits-derived="entries.languages.testLines"
              >
                {{ format(row.test) }}
              </td>
            </tr>
          }
        }
      </tbody>
      @if (rows().length && unreadable(); as message) {
        <tfoot>
          <tr>
            <td
              colspan="3"
              class="unreadable px-2 py-1 text-left text-danger"
              data-qits-derived="entries.status"
            >
              {{ message }}
            </td>
          </tr>
        </tfoot>
      }
    </table>
  `,
})
export class LanguageLinesTable {
  /** The rows to show, cut already. */
  readonly rows = input.required<readonly LanguageLines[]>();
  /** Whether the lines are read: only then does an empty table say "No lines yet". */
  readonly loaded = input(false);
  /** What to say when the git host cannot read a repository the lines are of. */
  readonly unreadable = input<string>();

  /** A row's `data-qits-item`: its language. */
  protected item(row: LanguageLines): string | null {
    return itemMark('language', row.language);
  }

  /** Thousands separated with commas, the same on every machine. */
  protected format(value: number): string {
    return value.toLocaleString('en-US');
  }
}
