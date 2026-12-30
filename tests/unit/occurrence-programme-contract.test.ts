import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  memberOccurrenceMediaItemSchema,
  subActivityCreateInputSchema,
  subActivityIndexItemSchema,
  subActivityIndexQuerySchema,
  subActivitySchema,
  subActivityUpdateInputSchema,
} from '../../src/schemas/occurrence-media.js';
import {
  PLAY_BY_PLAY_REACTION_KINDS,
  PLAY_BY_PLAY_SYSTEM_AUTHOR,
  memberPlayByPlayEntrySchema,
  playByPlayEntryCreateInputSchema,
  playByPlayEntrySchema,
  playByPlayMarkerSchema,
  playByPlayOfficerReactionCountsSchema,
  playByPlayReactionCountsSchema,
  playByPlayReactionKindSchema,
} from '../../src/schemas/occurrence-play-by-play.js';

/**
 * The programme contract of the moments programme (II, III, IV and V's
 * happened-marker clauses): the line-item/moment row, the additive
 * `Auto-post to feed` flag, the occurrence play-by-play feed entry and the
 * happened marker. These are the wire facts the backend and the portal build
 * against, so they are asserted here rather than only in a route test.
 */

/** A line item: an `occurrence_sub_activities` row without a moment detail row. */
const lineItemRow = {
  id: '5b1f7a10-2c3d-4e5f-8a9b-0c1d2e3f4a5b',
  occurrenceId: '7c2d8b11-3d4e-4f60-9b0c-1d2e3f4a5b6c',
  name: 'Welcome and notices',
  startTime: '17:30',
  endTime: '18:00',
  status: 'scheduled' as const,
  venue: 'Main Auditorium',
  createdBy: 'officer-ada',
  createdAt: '2026-12-30T09:00:00.000Z',
  updatedBy: 'officer-ada',
  updatedAt: '2026-12-30T09:00:00.000Z',
  cancelledAt: null,
  cancelledBy: null,
  cancelReason: null,
};

/** A moment: the same row carrying its 1:1 moment detail row's fields. */
const momentRow = {
  ...lineItemRow,
  name: 'The sermon',
  kind: 'sermon' as const,
  summary: 'A short summary of the sermon',
  speaker: 'Rev. Ada Mensah',
  series: 'Faith',
  momentDate: '2026-12-30',
};

const indexContext = {
  eventId: '9d3e9c12-4e5f-4061-8c1d-2e3f4a5b6c7d',
  eventName: 'Sunday Celebration',
  occurrenceDate: '2026-12-30',
  state: 'Upcoming' as const,
  playByPlayEntryCount: 0,
  latestPlayByPlayEntry: null,
};

const entryRow = {
  id: '1e4f5a6b-7c8d-49e0-a1b2-c3d4e5f6a7b8',
  occurrenceId: lineItemRow.occurrenceId,
  kind: 'entry' as const,
  body: 'The choir has taken the stage.',
  recordedAt: '2026-12-30T17:42:00.000Z',
  createdBy: 'officer-ada',
  sourceSubActivityId: null,
  material: null,
  reactionCounts: { like: 2, heart: 0, blast: 1, dislike: 0 },
  withdrawnAt: null,
  withdrawnBy: null,
  withdrawReason: null,
};

const markerRow = {
  ...entryRow,
  kind: 'marker' as const,
  body: 'The sermon · 18:00-19:15',
  recordedAt: '2026-12-30T18:00:00.000Z',
  createdBy: PLAY_BY_PLAY_SYSTEM_AUTHOR,
  sourceSubActivityId: lineItemRow.id,
  material: null,
  reactionCounts: { like: 0, heart: 0, blast: 0, dislike: 0 },
};

/** A member-scoped media item, as the member wire carries it. */
const memberMediaItemPayload = {
  id: '3c4d5e6f-7081-4b9c-8d2e-3f4a5b6c7d8e',
  kind: 'link',
  title: 'Service programme',
  description: null,
  subActivityId: lineItemRow.id,
  subActivityName: lineItemRow.name,
  url: '/m/abcdef0123456789',
  shortUrl: 'https://short.example/ABCDEFGHJK',
  shortToken: 'ABCDEFGHJK',
  postedAt: '2026-12-30T09:00:00.000Z',
  visibleUntil: null,
};

/** A member-scoped play-by-play entry, as the member wire carries it. */
const memberEntryPayload = {
  id: entryRow.id,
  occurrenceId: entryRow.occurrenceId,
  kind: 'entry',
  body: entryRow.body,
  recordedAt: entryRow.recordedAt,
  sourceSubActivityId: null,
  material: null,
  reactionCounts: { like: 2, heart: 0, blast: 1 },
  myReaction: null,
};

/** The unknown keys a strict parse refused by name. */
function refusedKeys(result: { success: boolean; error?: { issues: unknown[] } }): string[] {
  return (result.error?.issues ?? []).flatMap((issue) => {
    const found = issue as { code?: string; keys?: string[] };
    return found.code === 'unrecognized_keys' ? (found.keys ?? []) : [];
  });
}

describe('the programme row and the auto-post flag', () => {
  it('carries the auto-post flag with a default of false', () => {
    const jsonSchema = z.toJSONSchema(subActivitySchema, {
      target: 'draft-2020-12',
      io: 'output',
    }) as { properties: Record<string, { default?: unknown }> };
    expect(jsonSchema.properties.autoPostToFeed?.default).toBe(false);

    expect(
      subActivityIndexItemSchema.parse({ ...lineItemRow, ...indexContext }).autoPostToFeed,
    ).toBe(false);
    expect(
      subActivityIndexItemSchema.parse({
        ...lineItemRow,
        ...indexContext,
        autoPostToFeed: true,
      }).autoPostToFeed,
    ).toBe(true);
  });

  it('writes the flag only through the ordinary audited row update', () => {
    expect(subActivityUpdateInputSchema.parse({ autoPostToFeed: true })).toEqual({
      autoPostToFeed: true,
    });
    expect(subActivityUpdateInputSchema.safeParse({ autoPostToFeed: 'yes' }).success).toBe(false);
  });

  it('never accepts the flag on create, where it defaults to false', () => {
    expect(
      subActivityCreateInputSchema.safeParse({
        name: 'Welcome and notices',
        startTime: '17:30',
        autoPostToFeed: true,
      }).success,
    ).toBe(false);
    expect(
      subActivityCreateInputSchema.parse({ name: 'Welcome and notices', startTime: '17:30' }),
    ).toEqual({ name: 'Welcome and notices', startTime: '17:30' });
  });

  it('keeps the flag off every member payload', () => {
    const memberItem = memberOccurrenceMediaItemSchema.parse(memberMediaItemPayload);
    expect(memberItem).not.toHaveProperty('autoPostToFeed');

    const memberEntry = memberPlayByPlayEntrySchema.parse(memberEntryPayload);
    expect(memberEntry).not.toHaveProperty('autoPostToFeed');
    expect(memberEntry).not.toHaveProperty('createdBy');
  });

  it('refuses the flag on every member payload by name', () => {
    // The member DTOs are strict, so a payload that carries the officer's
    // flag is refused outright - not silently stripped - and the refusal
    // names the key.
    const item = memberOccurrenceMediaItemSchema.safeParse({
      ...memberMediaItemPayload,
      autoPostToFeed: true,
    });
    expect(item.success).toBe(false);
    expect(refusedKeys(item)).toContain('autoPostToFeed');

    const entry = memberPlayByPlayEntrySchema.safeParse({
      ...memberEntryPayload,
      autoPostToFeed: true,
    });
    expect(entry.success).toBe(false);
    expect(refusedKeys(entry)).toContain('autoPostToFeed');
  });

  it('separates a line item from a moment by the moment detail row', () => {
    const lineItem = subActivitySchema.parse(lineItemRow);
    expect(lineItem.kind).toBeUndefined();
    expect(lineItem.summary).toBeUndefined();
    expect(lineItem.momentDate).toBeUndefined();

    const moment = subActivitySchema.parse(momentRow);
    expect(moment.kind).toBe('sermon');
    expect(moment.summary).toBe('A short summary of the sermon');
    expect(moment.speaker).toBe('Rev. Ada Mensah');
    expect(moment.series).toBe('Faith');
    expect(moment.momentDate).toBe('2026-12-30');
  });

  it('filters the index by the presence of a moment detail row', () => {
    expect(subActivityIndexQuerySchema.parse({ moments: 'true' }).moments).toBe('true');
    expect(subActivityIndexQuerySchema.parse({ moments: 'false' }).moments).toBe('false');
    expect(subActivityIndexQuerySchema.safeParse({ moments: 'yes' }).success).toBe(false);
  });
});

describe('the occurrence play-by-play feed entry', () => {
  it('bounds the body to 1-280 plain characters', () => {
    expect(playByPlayEntryCreateInputSchema.parse({ body: 'a'.repeat(280) }).body).toHaveLength(
      280,
    );
    expect(playByPlayEntryCreateInputSchema.safeParse({ body: 'a'.repeat(281) }).success).toBe(
      false,
    );
    expect(playByPlayEntryCreateInputSchema.safeParse({ body: '' }).success).toBe(false);
    expect(playByPlayEntryCreateInputSchema.safeParse({ body: '   ' }).success).toBe(false);
    expect(playByPlayEntrySchema.safeParse({ ...entryRow, body: 'a'.repeat(281) }).success).toBe(
      false,
    );
    expect(playByPlayEntrySchema.safeParse({ ...entryRow, body: '' }).success).toBe(false);
  });

  it('keeps the reaction kinds closed', () => {
    expect(PLAY_BY_PLAY_REACTION_KINDS).toEqual(['like', 'heart', 'blast', 'dislike']);
    for (const kind of PLAY_BY_PLAY_REACTION_KINDS) {
      expect(playByPlayReactionKindSchema.parse(kind)).toBe(kind);
    }
    expect(playByPlayReactionKindSchema.safeParse('clap').success).toBe(false);
  });

  it('never broadcasts the dislike count', () => {
    expect(playByPlayReactionCountsSchema.safeParse({ like: 1, heart: 0, blast: 0 }).success).toBe(
      true,
    );
    expect(
      playByPlayReactionCountsSchema.safeParse({ like: 1, heart: 0, blast: 0, dislike: 1 }).success,
    ).toBe(false);
    expect(
      playByPlayOfficerReactionCountsSchema.parse({ like: 1, heart: 0, blast: 0, dislike: 1 })
        .dislike,
    ).toBe(1);
  });

  it('reads an officer entry with its author and withdrawal facts', () => {
    const entry = playByPlayEntrySchema.parse(entryRow);
    expect(entry.kind).toBe('entry');
    expect(entry.body).toBe('The choir has taken the stage.');
    expect(entry.recordedAt).toBe('2026-12-30T17:42:00.000Z');
    expect(entry.createdBy).toBe('officer-ada');
    expect(entry.sourceSubActivityId).toBeNull();
    expect(entry.material).toBeNull();
  });
});

describe('the happened marker', () => {
  it('is a real feed entry carrying the reserved system sentinel', () => {
    expect(PLAY_BY_PLAY_SYSTEM_AUTHOR).toBe('system');
    const marker = playByPlayMarkerSchema.parse(markerRow);
    expect(marker.kind).toBe('marker');
    expect(marker.createdBy).toBe('system');
    expect(marker.sourceSubActivityId).toBe(lineItemRow.id);
    expect(marker.recordedAt).toBe('2026-12-30T18:00:00.000Z');
  });

  it('carries no material and no reactions', () => {
    expect(playByPlayMarkerSchema.safeParse({ ...markerRow, material: null }).success).toBe(true);
    expect(
      playByPlayMarkerSchema.safeParse({
        ...markerRow,
        material: {
          id: '3c4d5e6f-7081-4b9c-8d2e-3f4a5b6c7d8e',
          kind: 'link',
          title: 'Programme',
          shortUrl: 'https://short.example/ABCDEFGHJK',
          live: true,
        },
      }).success,
    ).toBe(false);
    expect(
      playByPlayMarkerSchema.safeParse({
        ...markerRow,
        reactionCounts: { like: 1, heart: 0, blast: 0, dislike: 0 },
      }).success,
    ).toBe(false);
  });

  it('always links to the programme row it records', () => {
    expect(
      playByPlayMarkerSchema.safeParse({ ...markerRow, sourceSubActivityId: null }).success,
    ).toBe(false);
    expect(playByPlayMarkerSchema.safeParse({ ...markerRow, kind: 'entry' }).success).toBe(false);
  });

  it('never lets a client name the author', () => {
    expect(Object.keys(playByPlayEntryCreateInputSchema.shape)).not.toContain('createdBy');
    expect(
      playByPlayEntryCreateInputSchema.safeParse({
        body: 'The choir has taken the stage.',
        createdBy: PLAY_BY_PLAY_SYSTEM_AUTHOR,
      }).success,
    ).toBe(false);
  });
});
