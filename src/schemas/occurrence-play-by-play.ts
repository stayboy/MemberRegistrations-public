import { z } from 'zod';
import { occurrenceMediaKindSchema } from './occurrence-media.js';

/**
 * The occurrence (service) play-by-play feed contract
 * (member-registrations-event-occurrence-media.md, moments-programme II and V).
 *
 * One feed per occurrence: the append-only entries an officer posts from the
 * occurrence's start instant onward, the system-authored happened markers that
 * record a programme row's happening, and the member reaction counts under the
 * closed reaction kinds. The feed is pull-only - posting an entry creates no
 * notification, no inbox row and no trigger.
 */

/** The closed member reaction kinds (`like | heart | blast | dislike`). */
export const PLAY_BY_PLAY_REACTION_KINDS = ['like', 'heart', 'blast', 'dislike'] as const;
export type PlayByPlayReactionKind = (typeof PLAY_BY_PLAY_REACTION_KINDS)[number];
export const playByPlayReactionKindSchema = z.enum(PLAY_BY_PLAY_REACTION_KINDS);

/**
 * The reserved author sentinel. A system-authored happened marker carries it
 * as its `createdBy`; it is never accepted as an officer actor, and no client
 * payload carries an author field at all.
 */
export const PLAY_BY_PLAY_SYSTEM_AUTHOR = 'system';

/** A feed entry is either a free-text officer entry or a happened marker. */
export const PLAY_BY_PLAY_ENTRY_KINDS = ['entry', 'marker'] as const;
export type PlayByPlayEntryKind = (typeof PLAY_BY_PLAY_ENTRY_KINDS)[number];
export const playByPlayEntryKindSchema = z.enum(PLAY_BY_PLAY_ENTRY_KINDS);

/**
 * The counts a member or a verified caller reads: the positive kinds only.
 * The `dislike` count is officer-only and is never broadcast.
 */
export const playByPlayReactionCountsSchema = z
  .object({
    like: z.number().int().nonnegative(),
    heart: z.number().int().nonnegative(),
    blast: z.number().int().nonnegative(),
  })
  .strict();
export type PlayByPlayReactionCounts = z.infer<typeof playByPlayReactionCountsSchema>;

/** The officer read adds the officer-only `dislike` total. */
export const playByPlayOfficerReactionCountsSchema = playByPlayReactionCountsSchema
  .extend({ dislike: z.number().int().nonnegative() })
  .strict();
export type PlayByPlayOfficerReactionCounts = z.infer<typeof playByPlayOfficerReactionCountsSchema>;

/**
 * The inline material card of an entry: an ordinary occurrence media item,
 * posted and live. It is `null` when the entry carries no material or when the
 * item is not visible to the caller.
 */
export const playByPlayMaterialSchema = z
  .object({
    id: z.string(),
    kind: occurrenceMediaKindSchema,
    title: z.string(),
    /** The shortened first-party link, as the member media read carries it. */
    shortUrl: z.string(),
    /** Whether the item is published and still live for the caller. */
    live: z.boolean(),
  })
  .strict();
export type PlayByPlayMaterial = z.infer<typeof playByPlayMaterialSchema>;

/**
 * One feed entry. The officer read carries the author, the withdrawal facts
 * and the full reaction counts; a happened marker is the same row with a
 * source link to the programme row it records.
 */
export const playByPlayEntrySchema = z
  .object({
    id: z.string(),
    occurrenceId: z.string(),
    kind: playByPlayEntryKindSchema,
    /** Plain text, 1-280 characters: no title, no markup, no embedded links. */
    body: z.string().min(1).max(280),
    /** The server instant the entry was recorded at; the feed's order key. */
    recordedAt: z.string(),
    /** The officer actor, or the reserved `system` sentinel for an auto-posted marker. */
    createdBy: z.string(),
    /** The programme row a happened marker records; null on a free-text entry. */
    sourceSubActivityId: z.string().nullable(),
    /** The inline material card, or null. */
    material: playByPlayMaterialSchema.nullable(),
    reactionCounts: playByPlayOfficerReactionCountsSchema,
    withdrawnAt: z.string().nullable(),
    withdrawnBy: z.string().nullable(),
    withdrawReason: z.string().nullable(),
  })
  .strict();
export type PlayByPlayEntry = z.infer<typeof playByPlayEntrySchema>;

/**
 * The happened marker: a real feed entry row that records a programme row's
 * happening. It carries the marker/source link to that row, no inline
 * material and no reactions.
 */
export const playByPlayMarkerSchema = playByPlayEntrySchema
  .extend({
    kind: z.literal('marker'),
    sourceSubActivityId: z.string(),
    material: z.null(),
    reactionCounts: z
      .object({
        like: z.literal(0),
        heart: z.literal(0),
        blast: z.literal(0),
        dislike: z.literal(0),
      })
      .strict(),
  })
  .strict();
export type PlayByPlayMarker = z.infer<typeof playByPlayMarkerSchema>;

/**
 * The member read of one feed entry: the time, the text and the material
 * card only - never the officer actor - with the positive reaction counts and
 * the caller's own reaction.
 */
export const memberPlayByPlayEntrySchema = z
  .object({
    id: z.string(),
    occurrenceId: z.string(),
    kind: playByPlayEntryKindSchema,
    body: z.string().min(1).max(280),
    recordedAt: z.string(),
    sourceSubActivityId: z.string().nullable(),
    material: playByPlayMaterialSchema.nullable(),
    reactionCounts: playByPlayReactionCountsSchema,
    /** The caller's own active reaction, or null when the caller has none. */
    myReaction: playByPlayReactionKindSchema.nullable(),
  })
  .strict();
export type MemberPlayByPlayEntry = z.infer<typeof memberPlayByPlayEntrySchema>;

/**
 * Posting an entry: the plain-text body, optionally with the one inline
 * material item the composer attached. There is no author field - the server
 * records the acting officer, so the reserved `system` sentinel can never be
 * supplied by a client.
 */
export const playByPlayEntryCreateInputSchema = z
  .object({
    body: z.string().trim().min(1).max(280),
    /** The occurrence media item to render inline; at most one per entry. */
    materialId: z.string().uuid().optional(),
  })
  .strict();
export type PlayByPlayEntryCreateInput = z.infer<typeof playByPlayEntryCreateInputSchema>;

/** Withdrawing an entry: an optional reason, as every other withdrawal. */
export const playByPlayEntryWithdrawInputSchema = z
  .object({ reason: z.string().trim().max(500).optional() })
  .strict();
export type PlayByPlayEntryWithdrawInput = z.infer<typeof playByPlayEntryWithdrawInputSchema>;

/** The officer read of one feed, newest first. */
export const playByPlayEntryListSchema = z
  .object({ items: z.array(playByPlayEntrySchema) })
  .strict();
export type PlayByPlayEntryList = z.infer<typeof playByPlayEntryListSchema>;

/** The member read of one occurrence feed, newest first. */
export const memberPlayByPlayFeedSchema = z
  .object({
    memberNo: z.string(),
    occurrenceId: z.string(),
    eventId: z.string(),
    eventName: z.string(),
    occurrenceDate: z.string(),
    items: z.array(memberPlayByPlayEntrySchema),
  })
  .strict();
export type MemberPlayByPlayFeed = z.infer<typeof memberPlayByPlayFeedSchema>;

/**
 * The feed read's query: cursor paging over the newest-first order
 * (`recorded_at desc, id desc`). The limit window is the contract's 1-100.
 */
export const playByPlayFeedQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).optional(),
    cursor: z.string().optional(),
  })
  .strict();
export type PlayByPlayFeedQuery = z.infer<typeof playByPlayFeedQuerySchema>;
