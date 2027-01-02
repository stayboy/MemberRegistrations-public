import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isGsm7 } from '../../src/domain/gsm7.js';
import { ConflictError, NotFoundError, ValidationError } from '../../src/errors/domain-errors.js';
import { truncateMessage } from '../../src/ussd/adapters.js';
import { compactDate } from '../../src/ussd/format.js';
import {
  advance,
  packBody,
  render,
  type UssdContext,
  type UssdServices,
} from '../../src/ussd/machine.js';
import {
  contextFor,
  notificationMessages,
  notificationMutes,
  sessionFor,
} from '../helpers/ussd-context.js';

/**
 * The N-11 helpers: the compact inbox date, the body packer (word-safe, `0 More`
 * only on a page that has a next one, at both declared budgets), the inbox row
 * at a maximum-width event name, and the refusal mapping the screens share.
 */

const services = {} as UssdServices;

// One pinned test clock for the pure suite: the shared 2026 fixtures stay in
// the current UTC year here, and the turn-of-year cases move the same clock.
const PINNED_NOW = '2026-12-10T12:00:00.000Z';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(PINNED_NOW));
});

afterEach(() => {
  vi.useRealTimers();
});

function missingActions(text: string, options: ReadonlyArray<{ key: string }>): string[] {
  const lines = text.split('\n');
  return options
    .map((option) => option.key)
    .filter((key) => !lines.some((line) => line === key || line.startsWith(`${key} `)));
}

/** One page's full text as the body screen renders it. */
function pageText(
  head: readonly string[],
  page: readonly string[],
  nav: readonly string[],
  more: boolean,
): string {
  return [...head, ...page, ...(more ? ['0 More'] : []), ...nav].join('\n');
}

describe('compactDate', () => {
  it('omits the year in the current UTC year and keeps it otherwise', () => {
    const now = new Date('2026-12-10T12:00:00.000Z');
    expect(compactDate('2026-11-09T09:00:00.000Z', now)).toBe('9 Nov');
    expect(compactDate(new Date('2026-01-01T00:00:00.000Z'), now)).toBe('1 Jan');
    expect(compactDate('2025-11-09T09:00:00.000Z', now)).toBe('9 Nov 2025');
  });

  it('reads a bare ISO date as the same UTC calendar date', () => {
    expect(compactDate('2020-02-29', new Date('2026-12-10T00:00:00.000Z'))).toBe('29 Feb 2020');
  });

  it('returns the value unchanged when it is not a date', () => {
    expect(compactDate('not-a-date', new Date('2026-12-10T00:00:00.000Z'))).toBe('not-a-date');
  });
});

describe('packBody', () => {
  const head = ['Communion Service', '9 Nov'];
  const nav = ['9 Back', '00 Main'];
  const body =
    'Join us for communion this Sunday. Bring your offering and invite a friend to the evening service, and please arrive early so the ushers can seat everyone before the first hymn.';

  for (const budget of [182, 120]) {
    it(`fills the head-and-nav remainder and pages word-safely at ${budget}`, () => {
      const pages = packBody(head, body, nav, budget);
      expect(pages.length).toBeGreaterThan(0);

      pages.forEach((page, index) => {
        const more = index < pages.length - 1;
        const text = pageText(head, page, nav, more);
        expect(text.length, `page ${index + 1}: ${text}`).toBeLessThanOrEqual(budget);
        expect(text.split('\n').filter((line) => line === '0 More')).toHaveLength(more ? 1 : 0);
      });

      // Nothing is truncated and no word is split: the pages, rejoined, are the
      // body's own word sequence.
      const words = pages.flat().join(' ').split(/\s+/).filter(Boolean);
      expect(words).toEqual(body.split(/\s+/));
    });
  }

  it('puts 0 More only on every page but the last, and the last has none', () => {
    const pages = packBody(head, body, nav, 120);
    expect(pages.length).toBeGreaterThan(1);
    const first = pageText(head, pages[0]!, nav, true);
    const last = pageText(head, pages.at(-1)!, nav, false);
    expect(first).toContain('0 More');
    expect(last.split('\n')).not.toContain('0 More');
  });

  it('leaves a body that fits on one page without 0 More', () => {
    const pages = packBody(head, 'Short notice.', nav, 182);
    expect(pages).toEqual([['Short notice.']]);
    expect(pageText(head, pages[0]!, nav, false)).not.toContain('0 More');
  });

  it('carries an over-long single word to its own page rather than cutting it', () => {
    const word = 'x'.repeat(200);
    const pages = packBody(['T'], word, nav, 120);
    expect(pages.flat().join('')).toBe(word);
    // The first page cannot fit the word beside the footer, so the protected
    // sections alone are the page the guard reports.
    expect(pageText(['T'], pages[0]!, nav, false).length).toBeGreaterThan(120);
  });
});

describe('the inbox row', () => {
  it('keeps a 24-character event name whole and truncates a longer one to 24', () => {
    const messages = notificationMessages();
    const exact = 'Convention Opening Night';
    expect(exact).toHaveLength(24);
    const context: UssdContext = {
      ...contextFor('notifications'),
      notifications: [
        { ...messages[0]!, eventName: exact },
        { ...messages[1]!, eventName: 'Convention Opening Nights' },
      ],
      pendingCount: 2,
      notificationCursor: undefined,
    };

    const rendered = render('notifications', context, sessionFor(182), services);

    expect(rendered.text).toContain(`1 ${exact} - 9 Nov`);
    expect(rendered.text).toContain('2 Convention Opening Ni... - 9 Nov');
    expect(rendered.text).not.toContain('Convention Opening Nights');
  });

  it('names a system message by its title', () => {
    const messages = notificationMessages();
    const context: UssdContext = {
      ...contextFor('notifications'),
      notifications: [messages[2]!],
      pendingCount: 0,
      notificationCursor: undefined,
    };
    const rendered = render('notifications', context, sessionFor(182), services);
    expect(rendered.text).toContain('SMS blocked - 9 Nov');
    expect(rendered.text.split('\n')[0]).toBe('Notifications');
  });

  it('narrows the row name to 16 at 120 and keeps two rows plus Upcoming inside the budget', () => {
    const messages = notificationMessages();
    const sixteen = 'Convention Openi';
    expect(sixteen).toHaveLength(16);
    const context: UssdContext = {
      ...contextFor('notifications'),
      notifications: [
        { ...messages[0]!, eventName: sixteen },
        { ...messages[1]!, eventName: sixteen },
      ],
      pendingCount: 2,
      notificationCursor: undefined,
    };

    const rendered = render('notifications', context, sessionFor(120), services);

    expect(rendered.text.length).toBeLessThanOrEqual(120);
    expect(isGsm7(rendered.text)).toBe(true);
    expect(rendered.text).toContain(`1 ${sixteen} - 9 Nov`);
    expect(rendered.text).toContain(`2 ${sixteen} - 9 Nov`);
    expect(rendered.text).toContain('7 Upcoming');
    // The 24-character width at 182 would put this frame over the budget.
    expect(rendered.text).not.toContain('...');
  });

  it('truncates a 24-character name to the 16-character row width at 120', () => {
    const messages = notificationMessages();
    const wide = 'Convention Opening Night';
    expect(wide).toHaveLength(24);
    const context: UssdContext = {
      ...contextFor('notifications'),
      notifications: [{ ...messages[0]!, eventName: wide }],
      pendingCount: 1,
      notificationCursor: undefined,
    };

    const rendered = render('notifications', context, sessionFor(120), services);

    expect(rendered.text).toContain('1 Convention Op... - 9 Nov');
    expect(rendered.text.length).toBeLessThanOrEqual(120);
  });

  it('keeps the full 24-character name at 182', () => {
    const messages = notificationMessages();
    const wide = 'Convention Opening Night';
    const context: UssdContext = {
      ...contextFor('notifications'),
      notifications: [{ ...messages[0]!, eventName: wide }],
      pendingCount: 1,
      notificationCursor: undefined,
    };

    const rendered = render('notifications', context, sessionFor(182), services);

    expect(rendered.text).toContain(`1 ${wide} - 9 Nov`);
  });
});

/**
 * The turn-of-year inbox rule at 120: while every rendered row's compact date
 * is in the current UTC year the 16-character width holds; as soon as any row
 * carries a year suffix, every row's name width comes from the frame remainder
 * and the remainder is shared floor-then-leftover across the rows.
 */
describe('the inbox row at the turn of the year', () => {
  const messages = notificationMessages();

  function inboxContext(overrides: Partial<UssdContext> = {}): UssdContext {
    return {
      ...contextFor('notifications'),
      notifications: [
        { ...messages[0]!, eventName: 'Convention Opening Night' },
        { ...messages[1]!, eventName: 'Convention Closing Night' },
      ],
      pendingCount: 2,
      notificationCursor: undefined,
      ...overrides,
    };
  }

  it('fits a prior-year inbox at 120 with both rows and every accepted action named', () => {
    vi.setSystemTime(new Date('2027-01-02T12:00:00.000Z'));
    const rendered = render('notifications', inboxContext(), sessionFor(120), services);
    const lines = rendered.text.split('\n');

    expect(rendered.text.length).toBeLessThanOrEqual(120);
    expect(isGsm7(rendered.text)).toBe(true);
    expect(lines).toEqual([
      'Notifications - 2 new',
      '1 Convention Op... - 9 Nov 2026',
      '2 Convention C... - 9 Nov 2026',
      '7 Upcoming',
      '8 Profile',
      '9 Back',
      '00 Main',
    ]);
    expect(missingActions(rendered.text, rendered.options)).toEqual([]);
  });

  it('fits an 11-character prior-year date (31 Dec 2026) at 120', () => {
    vi.setSystemTime(new Date('2027-01-02T12:00:00.000Z'));
    const context = inboxContext({
      notifications: [
        {
          ...messages[0]!,
          eventName: 'Convention Opening Night',
          sentAt: '2026-12-31T09:00:00.000Z',
        },
        {
          ...messages[1]!,
          eventName: 'Convention Closing Night',
          sentAt: '2026-12-31T17:00:00.000Z',
        },
      ],
    });

    const rendered = render('notifications', context, sessionFor(120), services);
    const lines = rendered.text.split('\n');

    expect(rendered.text.length).toBeLessThanOrEqual(120);
    expect(isGsm7(rendered.text)).toBe(true);
    expect(lines).toEqual([
      'Notifications - 2 new',
      '1 Convention O... - 31 Dec 2026',
      '2 Convention ... - 31 Dec 2026',
      '7 Upcoming',
      '8 Profile',
      '9 Back',
      '00 Main',
    ]);
    expect(missingActions(rendered.text, rendered.options)).toEqual([]);
  });

  it('fits a notice line and a multi-digit pending count at 120', () => {
    vi.setSystemTime(new Date('2027-01-02T12:00:00.000Z'));
    const context = inboxContext({
      notice: 'notifications.gone',
      pendingCount: 123,
      notifications: [
        {
          ...messages[0]!,
          eventName: 'Convention Opening Night',
          sentAt: '2026-12-31T09:00:00.000Z',
        },
        {
          ...messages[1]!,
          eventName: 'Convention Closing Night',
          sentAt: '2026-12-31T17:00:00.000Z',
        },
      ],
    });

    const rendered = render('notifications', context, sessionFor(120), services);
    const lines = rendered.text.split('\n');

    expect(rendered.text.length).toBeLessThanOrEqual(120);
    expect(isGsm7(rendered.text)).toBe(true);
    expect(lines).toEqual([
      'Gone',
      'Notifications - 123 new',
      '1 Conventi... - 31 Dec 2026',
      '2 Conventi... - 31 Dec 2026',
      '7 Upcoming',
      '8 Profile',
      '9 Back',
      '00 Main',
    ]);
    expect(missingActions(rendered.text, rendered.options)).toEqual([]);
  });

  it('narrows every row when any rendered row carries a year suffix', () => {
    vi.setSystemTime(new Date('2027-01-02T12:00:00.000Z'));
    const context = inboxContext({
      notifications: [
        {
          ...messages[0]!,
          eventName: 'Convention Opening Night',
          sentAt: '2027-01-01T09:00:00.000Z',
        },
        {
          ...messages[1]!,
          eventName: 'Convention Closing Night',
          sentAt: '2026-12-31T17:00:00.000Z',
        },
      ],
    });

    const rendered = render('notifications', context, sessionFor(120), services);

    expect(rendered.text.length).toBeLessThanOrEqual(120);
    expect(isGsm7(rendered.text)).toBe(true);
    expect(rendered.text).toContain('1 Convention Op... - 1 Jan');
    expect(rendered.text).toContain('2 Convention Cl... - 31 Dec 2026');
    expect(missingActions(rendered.text, rendered.options)).toEqual([]);
  });

  for (const iso of [
    '2026-12-31T12:00:00.000Z',
    '2027-01-01T00:00:00.000Z',
    '2027-01-02T12:00:00.000Z',
    '2028-02-29T12:00:00.000Z',
  ]) {
    it(`keeps the 120 frame valid at the pinned boundary clock ${iso}`, () => {
      vi.setSystemTime(new Date(iso));
      const now = new Date(iso);
      const year = now.getUTCFullYear();
      const currentDate = now.toISOString().slice(0, 10);
      const priorDate = `${year - 1}-12-31`;

      // The compactDate contract itself is unchanged.
      expect(compactDate(`${currentDate}T09:00:00.000Z`, now)).not.toMatch(/\s\d{4}$/);
      expect(compactDate(`${priorDate}T17:00:00.000Z`, now)).toMatch(new RegExp(`\\s${year - 1}$`));

      const context = inboxContext({
        notifications: [
          {
            ...messages[0]!,
            eventName: 'Convention Opening Night',
            sentAt: `${currentDate}T09:00:00.000Z`,
          },
          {
            ...messages[1]!,
            eventName: 'Convention Closing Night',
            sentAt: `${priorDate}T17:00:00.000Z`,
          },
        ],
      });
      const rendered = render('notifications', context, sessionFor(120), services);
      const lines = rendered.text.split('\n');

      expect(rendered.text.length).toBeLessThanOrEqual(120);
      expect(isGsm7(rendered.text)).toBe(true);
      expect(lines[1]).toMatch(/^1 \S.* - /);
      expect(lines[2]).toMatch(/^2 \S.* - /);
      expect(lines[1]).toContain(compactDate(`${currentDate}T09:00:00.000Z`, now));
      expect(lines[2]).toContain(compactDate(`${priorDate}T17:00:00.000Z`, now));
      expect(missingActions(rendered.text, rendered.options)).toEqual([]);
    });
  }

  /**
   * Tight frames with a prior-year 11-character date: the remainder is pushed
   * down by the pending-count digits, a notice line and the `0 More` footer
   * until the shared widths fall below 3 (and, past 0, the protected lines
   * alone exceed the budget). Markers match `truncateMessage`'s cap-fitting dot
   * rule: `..` at 2, `.` at 1 and empty at 0.
   */
  const tightCases: Array<{
    label: string;
    pendingCount: number;
    notice: UssdContext['notice'];
    widths: [number, number];
  }> = [
    {
      label: 'remainder 5 (widths 3 and 2)',
      pendingCount: 1_000_000_000_000,
      notice: 'notifications.gone',
      widths: [3, 2],
    },
    {
      label: 'remainder 4 (widths 2 and 2)',
      pendingCount: 10_000_000_000_000,
      notice: 'notifications.gone',
      widths: [2, 2],
    },
    {
      label: 'remainder 2 (widths 1 and 1)',
      pendingCount: 1_000_000_000_000_000,
      notice: 'notifications.gone',
      widths: [1, 1],
    },
    {
      label: 'remainder 1 (widths 1 and 0)',
      pendingCount: 1_000_000_000_000_000,
      notice: 'notifications.not_live',
      widths: [1, 0],
    },
    {
      label: 'remainder 0 (widths 0 and 0)',
      pendingCount: 1_000_000_000_000,
      notice: 'error.session_not_today',
      widths: [0, 0],
    },
  ];

  for (const { label, pendingCount, notice, widths } of tightCases) {
    it(`uses the cap-fitting marker at ${label}`, () => {
      vi.setSystemTime(new Date('2027-01-02T12:00:00.000Z'));
      const context = inboxContext({
        notice,
        pendingCount,
        notificationCursor: 'cursor-page-2',
        notifications: [
          {
            ...messages[0]!,
            eventName: 'Convention Opening Night',
            sentAt: '2026-12-31T09:00:00.000Z',
          },
          {
            ...messages[1]!,
            eventName: 'Convention Closing Night',
            sentAt: '2026-12-31T17:00:00.000Z',
          },
        ],
      });

      const rendered = render('notifications', context, sessionFor(120), services);
      const lines = rendered.text.split('\n');
      const firstMark = truncateMessage('x'.repeat(24), widths[0]);
      const secondMark = truncateMessage('x'.repeat(24), widths[1]);

      expect(rendered.text.length).toBeLessThanOrEqual(120);
      expect(isGsm7(rendered.text)).toBe(true);
      expect(lines).toContain(`1 ${firstMark} - 31 Dec 2026`);
      expect(lines).toContain(`2 ${secondMark} - 31 Dec 2026`);
      expect(rendered.options.filter((option) => option.key === '1' || option.key === '2')).toEqual(
        [
          { key: '1', label: firstMark },
          { key: '2', label: secondMark },
        ],
      );
      expect(missingActions(rendered.text, rendered.options)).toEqual([]);
    });
  }

  it('leaves the frame over 120 unchanged when the remainder is negative', () => {
    vi.setSystemTime(new Date('2027-01-02T12:00:00.000Z'));
    const context = inboxContext({
      notice: 'error.session_not_today',
      pendingCount: 1_000_000_000_000_000,
      notificationCursor: 'cursor-page-2',
      notifications: [
        {
          ...messages[0]!,
          eventName: 'Convention Opening Night',
          sentAt: '2026-12-31T09:00:00.000Z',
        },
        {
          ...messages[1]!,
          eventName: 'Convention Closing Night',
          sentAt: '2026-12-31T17:00:00.000Z',
        },
      ],
    });

    const rendered = render('notifications', context, sessionFor(120), services);
    const lines = rendered.text.split('\n');

    // The protected lines alone overflow: the frame is handed back whole, the
    // design-defect signal, with every accepted key still named.
    expect(rendered.text.length).toBeGreaterThan(120);
    expect(isGsm7(rendered.text)).toBe(true);
    expect(lines).toHaveLength(9);
    expect(lines).toContain('Not today');
    expect(lines).toContain('1  - 31 Dec 2026');
    expect(lines).toContain('2  - 31 Dec 2026');
    expect(lines).toContain('0 More');
    expect(lines).toContain('00 Main');
    expect(missingActions(rendered.text, rendered.options)).toEqual([]);
  });
});

/**
 * The refusal mapping (N-11): a selection that no longer exists is gone, a lift
 * of an ended row is not live, a validation refusal is the settled retry, and
 * anything else is rethrown so a real failure is never disguised. Each refusal
 * returns to the list it came from with the notice on its first line. A stubbed
 * service is the only way to reach the validation and unexpected branches: the
 * real repository raises NotFound and the `preference_not_live` conflict.
 */
describe('refused notification writes', () => {
  it('answers notifications.gone when the message no longer exists', async () => {
    const context: UssdContext = {
      ...contextFor('notifications.item'),
      notice: undefined,
    };
    const stub = {
      notificationMarkRead: async () => {
        throw new NotFoundError('Message was not found');
      },
    } as unknown as UssdServices;

    const result = await advance('notifications.item', context, '1', sessionFor(182), stub);

    expect(result.state).toBe('notifications');
    expect(result.context.notice).toBe('notifications.gone');
    const frame = render(result.state, result.context, sessionFor(182), services);
    expect(frame.text.split('\n')[0]).toBe('Gone');
  });

  it('answers notifications.not_live when the mute has already ended', async () => {
    const context: UssdContext = {
      ...contextFor('notifications.mute'),
      notice: undefined,
    };
    const stub = {
      notificationLiftMute: async () => {
        throw new ConflictError('The mute has expired', 'preference_not_live');
      },
    } as unknown as UssdServices;

    const result = await advance('notifications.mute', context, '1', sessionFor(182), stub);

    expect(result.state).toBe('notifications.muted_items');
    expect(result.context.notice).toBe('notifications.not_live');
    expect(
      render(result.state, result.context, sessionFor(182), services).text.split('\n')[0],
    ).toBe('Ended');
  });

  it('answers error.try_again for a validation refusal and rethrows anything else', async () => {
    const context: UssdContext = {
      ...contextFor('notifications.duration'),
      durationScope: { kind: 'mute', scopeType: 'event', scopeId: 'e1', name: 'Communion Service' },
      notice: undefined,
    };
    const refused = {
      notificationCreateMute: async () => {
        throw new ValidationError('the event was not found', 'event_not_found');
      },
    } as unknown as UssdServices;

    const result = await advance('notifications.duration', context, '1', sessionFor(182), refused);

    expect(result.state).toBe('notifications');
    expect(result.context.notice).toBe('error.try_again');
    expect(
      render(result.state, result.context, sessionFor(182), services).text.split('\n')[0],
    ).toBe('Try again');

    // An unexpected failure is not a retryable refusal: it must surface.
    const broken = {
      notificationCreateMute: async () => {
        throw new Error('the database is unreachable');
      },
    } as unknown as UssdServices;
    await expect(
      advance('notifications.duration', context, '1', sessionFor(182), broken),
    ).rejects.toThrow('the database is unreachable');
  });
});

describe('the summary and the body', () => {
  it('offers 4 only while the message is pending', () => {
    const pending = render(
      'notifications.item',
      contextFor('notifications.item'),
      sessionFor(182),
      services,
    );
    expect(pending.text).toContain('4 Read');

    const [message] = notificationMessages();
    const read = render(
      'notifications.item',
      {
        ...contextFor('notifications.item'),
        selectedMessage: { ...message!, readAt: message!.createdAt },
      },
      sessionFor(182),
      services,
    );
    expect(read.text).not.toContain('4 Read');
  });

  it('offers no mute on a system message and dates none of its lines', () => {
    const [message] = notificationMessages();
    const system = notificationMessages()[2]!;
    const rendered = render(
      'notifications.item',
      {
        ...contextFor('notifications.item'),
        selectedMessage: { ...system, readAt: message!.createdAt },
        notificationPeriod: undefined,
      },
      sessionFor(182),
      services,
    );
    expect(rendered.text).toContain('1 Open');
    expect(rendered.text).not.toContain('Mute');
    // The summary's head is the system title alone; there is no event date line.
    expect(rendered.text.split('\n')[0]).toBe('SMS blocked');
    expect(rendered.text.split('\n')[1]).toBe('1 Open');
  });

  it('marks read on the keypress and shows the body in the same advance', async () => {
    const [message] = notificationMessages();
    const calls: string[] = [];
    const stub = {
      notificationMarkRead: async (_memberNo: string, id: string) => {
        calls.push(id);
        return { ...message!, readAt: '2026-12-10T09:00:00.000Z' };
      },
    } as unknown as UssdServices;
    const context: UssdContext = { ...contextFor('notifications.item'), notice: undefined };

    const result = await advance('notifications.item', context, '1', sessionFor(182), stub);

    expect(calls).toEqual([message!.id]);
    expect(result.state).toBe('notifications.body');
    expect(result.context.selectedMessage?.readAt).not.toBeNull();
    const frame = render(result.state, result.context, sessionFor(182), services);
    expect(frame.text).toContain(message!.bodyText.slice(0, 20));
  });

  it('pages the body with 0 and stops on the last page', async () => {
    const context: UssdContext = { ...contextFor('notifications.body'), bodyPage: 0 };
    const first = render('notifications.body', context, sessionFor(120), services);
    expect(first.options.map((option) => option.key)).toContain('0');

    const next = await advance('notifications.body', context, '0', sessionFor(120), services);
    expect(next.state).toBe('notifications.body');
    expect(next.context.bodyPage).toBe(1);
  });
});

describe('the muted list', () => {
  it('pages at the channel row count and opens a row detail', async () => {
    const mutes = [...notificationMutes(), ...notificationMutes()].map((row, index) => ({
      ...row,
      id: `${row.id}-${index}`,
    }));
    const context: UssdContext = {
      ...contextFor('notifications.muted_items'),
      mutes,
      notificationPage: 0,
    };

    const first = render('notifications.muted_items', context, sessionFor(120), services);
    expect(first.text.split('\n').filter((line) => /^[1-2] \S/.test(line))).toHaveLength(2);
    expect(first.options.map((option) => option.key)).toContain('0');

    const result = await advance(
      'notifications.muted_items',
      context,
      '1',
      sessionFor(120),
      services,
    );
    expect(result.state).toBe('notifications.mute');
    expect(result.context.selectedPreference?.id).toBe(mutes[0]!.id);
  });

  it('names a narrowed mute beside its scope and lifts it like any other', async () => {
    const mutes = notificationMutes();
    const context: UssdContext = {
      ...contextFor('notifications.muted_items'),
      mutes,
      notificationPage: 0,
    };

    const list = render('notifications.muted_items', context, sessionFor(120), services);
    // The first row is the narrowed one: the scope, the narrowing and the end
    // date, in that order (N-11).
    expect(list.text).toContain('1 Communion Service - reminders -');
    // The second is a whole-event period mute and names no narrowing.
    expect(list.text).toContain('2 Communion week -');

    const detail = render('notifications.mute', context, sessionFor(120), services);
    expect(detail.text).toContain('Communion Service - reminders');

    // The lift itself is the ordinary one: the row is revoked and the list is
    // left. The handset records no authorisation pair (N-11).
    const lifted: string[] = [];
    const liftServices = {
      ...services,
      notificationLiftMute: async (_memberNo: string, id: string) => {
        lifted.push(id);
        return { id };
      },
      notificationSettings: async () => ({
        memberNo: 'M-1001',
        displayName: 'Ama Mensah',
        cadence: 'all',
        updatedAt: null,
        mutes: [],
        blocks: [],
      }),
    } as unknown as UssdServices;

    const result = await advance('notifications.mute', context, '1', sessionFor(120), liftServices);
    expect(result.state).toBe('notifications.muted_items');
    expect(lifted).toEqual([mutes[0]!.id]);
  });
});
