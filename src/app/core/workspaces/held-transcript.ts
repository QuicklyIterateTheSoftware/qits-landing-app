import type { CommandTranscript } from './agent-chat.consumes';

type Line = CommandTranscript['lines'][number];

/** The lines one answer or all answers so far add up to, in order by `sequence`. */
export interface TranscriptLines {
  readonly lines: Line[];
}

/** One read on its way: the cursor it sends, and its place among the reads of its holder. */
export interface TranscriptAsk {
  readonly cursor: string | undefined;
  readonly turn: number;
}

/**
 * What a reader holds of ONE agent's transcript (qits-5544): its lines, and the daemon's `cursor`
 * after the last answer, which the next read sends to get only what is new. Another agent, slot,
 * channel or severity is another holder: a cursor belongs to the log it came from.
 *
 * It is no signal on purpose. It travels in the params of the read (`AGENT_TRANSCRIPT`), which
 * `reload()` uses again as they are; a cursor that the params read would make each answer start the
 * next read.
 */
export class HeldTranscript {
  private held: TranscriptLines | undefined;
  private cursor: string | undefined;
  private asked = 0;
  private taken = 0;

  /** Starts a read: `answer` takes what comes back for it. */
  ask(): TranscriptAsk {
    return { cursor: this.cursor, turn: ++this.asked };
  }

  /** The daemon refused the cursor: the next read asks for everything, and the lines stay. */
  forgetCursor(): void {
    this.cursor = undefined;
  }

  /**
   * Takes the answer to `ask`, and gives all lines there are now: the very same object when nothing
   * is new, so that nothing is built or drawn again.
   *
   * - `reset: false`: the answer's lines came since the cursor; they are added, and all put in order
   *   by `sequence` (a chat's new error line has a lower one than lines already here);
   * - anything else: the answer is all there is and takes the lines' place. A daemon from before the
   *   cursor sends no `reset` and always everything.
   *
   * An answer that comes after a newer one was taken, or whose cursor is no longer the one held, is
   * dropped: added twice, its lines would stand there twice.
   */
  answer(ask: TranscriptAsk, answer: CommandTranscript): TranscriptLines {
    if (this.held && (ask.turn < this.taken || ask.cursor !== this.cursor)) return this.held;
    this.taken = ask.turn;
    this.cursor = answer.cursor;
    if (answer.reset !== false || !this.held) {
      this.held = { lines: inOrder(answer.lines) };
    } else if (answer.lines.length > 0) {
      this.held = { lines: inOrder([...this.held.lines, ...answer.lines]) };
    }
    return this.held;
  }
}

function inOrder(lines: readonly Line[]): Line[] {
  return [...lines].sort((a, b) => a.sequence - b.sequence);
}
