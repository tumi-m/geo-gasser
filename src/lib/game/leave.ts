/**
 * Words for leaving a match and for the pause screen. They carry rules
 * (who ends a party, what a streak counts), so the screens and the tests
 * both read them from here.
 */

export interface LeavePrompt {
  /** The question, read first. */
  question: string;
  /** What leaving costs, under the question. */
  note: string;
  /** The label on the button that leaves. */
  leave: string;
}

/**
 * Leaving asks first: a match is only recorded when it finishes, so one tap
 * used to throw away up to a hundred places. A party host who leaves ends the
 * party for every guest, so the question says so.
 */
export function leavePrompt(where: { party?: boolean; host?: boolean } = {}): LeavePrompt {
  if (where.party && where.host) {
    return {
      question: "Leave and end the party for everyone?",
      note: "Every guest is told the party has ended.",
      leave: "End party",
    };
  }
  if (where.party) {
    return {
      question: "Leave the party?",
      note: "Your seat is given up and this match will not count toward your career.",
      leave: "Leave party",
    };
  }
  return {
    question: "Leave this match?",
    note: "It will not count toward your career.",
    leave: "Leave match",
  };
}

export interface PauseFacts {
  place: string;
  score: string;
  clock: string;
}

/** The three facts on the pause screen: where you are, your score, the clock. */
export function pauseFacts(input: {
  /** Zero-based index of the place being played. */
  index: number;
  total: number;
  /** Country Streak: no end in sight, and the score is the run. */
  streak?: boolean;
  /** Points so far, or the run so far in a streak. */
  score: number;
  /** Seconds left on the stopped clock. */
  remaining: number;
}): PauseFacts {
  const n = input.index + 1;
  return {
    place: input.streak || !input.total ? `Place ${n}` : `Place ${n} of ${input.total}`,
    score: input.streak ? `${input.score} in a row` : `${input.score.toLocaleString("en-US")} pts`,
    clock: `${clockSeconds(input.remaining)}s left`,
  };
}

/** Whole seconds shown for a stopped clock: never negative, never rounded down to 0 early. */
export function clockSeconds(remaining: number): number {
  return Math.max(0, Math.ceil(remaining));
}

/** The share of the round still on the clock, for the frozen ring (0 to 1). */
export function clockShare(remaining: number, duration: number): number {
  if (!(duration > 0)) return 0;
  return Math.min(1, Math.max(0, remaining / duration));
}
