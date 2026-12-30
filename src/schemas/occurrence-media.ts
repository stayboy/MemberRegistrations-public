import { z } from 'zod';
import { dateStringSchema, memberNoParamSchema } from './common.js';

/**
 * The occurrence-media and trigger wire contract
 * (member-registrations-event-occurrence-media.md, build round 1).
 *
 * Officer occurrence commands (open/scheduled open/void, sub-activities, media
 * draft/replace/post/withdraw, Copy to future occurrences, preview and typed
 * acknowledgement), the member-scoped media read, and the trigger kinds the
 * template content and send axes share.
 */

export const OCCURRENCE_MEDIA_KINDS = ['link', 'pdf'] as const;
export type OccurrenceMediaKind = (typeof OCCURRENCE_MEDIA_KINDS)[number];

export const OCCURRENCE_MEDIA_STATUSES = ['draft', 'published', 'withdrawn'] as const;
export type OccurrenceMediaStatus = (typeof OCCURRENCE_MEDIA_STATUSES)[number];

export const TRIGGER_KINDS = ['occurrence_opened', 'activity_start', 'media_posted'] as const;
export type TriggerKind = (typeof TRIGGER_KINDS)[number];

export const occurrenceMediaKindSchema = z.enum(OCCURRENCE_MEDIA_KINDS);
export const occurrenceMediaStatusSchema = z.enum(OCCURRENCE_MEDIA_STATUSES);
export const triggerKindSchema = z.enum(TRIGGER_KINDS);

const titleSchema = z.string().trim().min(1).max(200);
const descriptionSchema = z.string().max(280).nullable().optional();
const linkUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine((value) => {
    try {
      const parsed = new URL(value);
      return parsed.protocol === 'https:' && parsed.hostname.length > 0;
    } catch {
      return false;
    }
  }, 'must be an https URL with a host');
const instantSchema = z
  .string()
  .datetime({ offset: true })
  .describe('An ISO-8601 instant with an offset.');
const uuidSchema = z.string().uuid();
const acknowledgementSchema = z.object({ note: z.string().trim().min(1).max(500) }).strict();

// -- opened facts -----------------------------------------------------------------

export const markOccurrenceOpenInputSchema = z
  .object({ acknowledgement: acknowledgementSchema.optional() })
  .strict();
export type MarkOccurrenceOpenInput = z.infer<typeof markOccurrenceOpenInputSchema>;

export const setScheduledOpenInputSchema = z.object({ scheduledFor: instantSchema }).strict();
export type SetScheduledOpenInput = z.infer<typeof setScheduledOpenInputSchema>;

export const voidOccurrenceOpenInputSchema = z
  .object({ reason: z.string().trim().min(1).max(500) })
  .strict();
export type VoidOccurrenceOpenInput = z.infer<typeof voidOccurrenceOpenInputSchema>;

// -- sub-activities ---------------------------------------------------------------

const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'must be a 24-hour time (HH:MM)');

/**
 * The closed moment kinds. A moment is an `occurrence_sub_activities` row
 * carrying its 1:1 moment detail row; a row without that detail row is a
 * line item and carries no kind at all
 * (member-registrations-event-occurrence-media.md, moments-programme II).
 */
export const MOMENT_KINDS = ['sermon', 'funeral', 'child_christening', 'other'] as const;
export type MomentKind = (typeof MOMENT_KINDS)[number];
export const momentKindSchema = z.enum(MOMENT_KINDS);

/** The moment detail row's free-text fields and their caps. */
const momentSummarySchema = z.string().trim().max(280);
const momentSpeakerSchema = z.string().trim().max(120);
const momentSeriesSchema = z.string().trim().max(120);
const momentDateSchema = dateStringSchema;

export const subActivityCreateInputSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    startTime: timeSchema,
    endTime: timeSchema.nullable().optional(),
    /**
     * The moment fields, written with the row and its 1:1 detail row in one
     * transaction. A create without a kind is a line item.
     */
    kind: momentKindSchema.optional(),
    summary: momentSummarySchema.nullable().optional(),
    speaker: momentSpeakerSchema.nullable().optional(),
    series: momentSeriesSchema.nullable().optional(),
    momentDate: momentDateSchema.nullable().optional(),
  })
  .strict();
export type SubActivityCreateInput = z.infer<typeof subActivityCreateInputSchema>;

export const subActivityUpdateInputSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    startTime: timeSchema.optional(),
    endTime: timeSchema.nullable().optional(),
    /** The moment detail row's metadata; the kind may be re-picked. */
    kind: momentKindSchema.optional(),
    summary: momentSummarySchema.nullable().optional(),
    speaker: momentSpeakerSchema.nullable().optional(),
    series: momentSeriesSchema.nullable().optional(),
    momentDate: momentDateSchema.nullable().optional(),
    /**
     * The per-row `Auto-post to feed` flag, written as an ordinary audited
     * row edit. It is not accepted on create: a new row starts unflagged.
     */
    autoPostToFeed: z
      .boolean()
      .optional()
      .describe(
        'Whether the server posts a happened marker for this row at its set time; default false.',
      ),
  })
  .strict();
export type SubActivityUpdateInput = z.infer<typeof subActivityUpdateInputSchema>;

export const subActivityCancelInputSchema = z
  .object({ reason: z.string().trim().max(500).optional() })
  .strict();
export type SubActivityCancelInput = z.infer<typeof subActivityCancelInputSchema>;

export const subActivitySchema = z
  .object({
    id: z.string(),
    occurrenceId: z.string(),
    name: z.string(),
    startTime: z.string(),
    endTime: z.string().nullable(),
    status: z.enum(['scheduled', 'cancelled']),
    /** Inherited from the occurrence; never authored per sub-activity (Q6). */
    venue: z.string(),
    createdBy: z.string(),
    createdAt: z.string(),
    updatedBy: z.string(),
    updatedAt: z.string(),
    cancelledAt: z.string().nullable(),
    cancelledBy: z.string().nullable(),
    cancelReason: z.string().nullable(),
    /**
     * The moment detail row's fields, projected flat. They are absent on a
     * line item - a row without a moment detail row carries no kind.
     */
    kind: momentKindSchema.nullable().optional(),
    summary: momentSummarySchema.nullable().optional(),
    speaker: momentSpeakerSchema.nullable().optional(),
    series: momentSeriesSchema.nullable().optional(),
    /** The effective-date override; null keeps the occurrence date. */
    momentDate: momentDateSchema.nullable().optional(),
    /**
     * The per-row `Auto-post to feed` flag: whether the server posts a
     * happened marker for this row at its set time. Default false; never
     * present on a member, USSD or verified payload. The stored column is
     * `not null default false`, so the flag is always present once the
     * migration lands - it is optional here only so the contract can be
     * merged before the column exists.
     */
    autoPostToFeed: z
      .boolean()
      .optional()
      .describe(
        'Whether the server posts a happened marker for this row at its set time; default false.',
      )
      .meta({ default: false }),
  })
  .strict();
export type SubActivity = z.infer<typeof subActivitySchema>;

export const subActivityListSchema = z.object({ items: z.array(subActivitySchema) }).strict();

// -- the officer cross-event programme index ---------------------------------------

/** The derived clock state of a scheduled programme row. */
export const SUB_ACTIVITY_CLOCK_STATES = ['Upcoming', 'Now', 'Ended'] as const;
export type SubActivityClockState = (typeof SUB_ACTIVITY_CLOCK_STATES)[number];
export const subActivityClockStateSchema = z.enum(SUB_ACTIVITY_CLOCK_STATES);

/** The newest entry of a row's own feed, as the landing's snippet reads it. */
export const subActivityLatestEntrySchema = z
  .object({ recordedAt: z.string(), snippet: z.string() })
  .strict();

export const subActivityIndexItemSchema = subActivitySchema
  .extend({
    eventId: z.string(),
    eventName: z.string(),
    occurrenceDate: z.string(),
    /** The derived clock state; a cancelled row carries none. */
    state: subActivityClockStateSchema.nullable(),
    /** The non-withdrawn entry count of this row's own feed. */
    playByPlayEntryCount: z.number().int().nonnegative(),
    /** The newest non-withdrawn entry of this row's own feed; null when none. */
    latestPlayByPlayEntry: subActivityLatestEntrySchema.nullable(),
    /**
     * The same stored flag, read-only on the index. It is always present
     * here and defaults to false.
     */
    autoPostToFeed: z
      .boolean()
      .default(false)
      .describe(
        'Whether the server posts a happened marker for this row at its set time; default false.',
      ),
  })
  .strict();
export type SubActivityIndexItem = z.infer<typeof subActivityIndexItemSchema>;

export const subActivityIndexListSchema = z
  .object({ items: z.array(subActivityIndexItemSchema) })
  .strict();
export type SubActivityIndexList = z.infer<typeof subActivityIndexListSchema>;

/**
 * The cross-event index's query. `moments=true` keeps the rows that carry a
 * moment detail row and `moments=false` the line items; `kind` filters the
 * moment kind.
 */
export const subActivityIndexQuerySchema = z
  .object({
    eventId: z.string().optional(),
    occurrenceId: z.string().optional(),
    from: dateStringSchema.optional(),
    to: dateStringSchema.optional(),
    status: z.enum(['scheduled', 'cancelled']).optional(),
    kind: momentKindSchema.optional(),
    moments: z.enum(['true', 'false']).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    cursor: z.string().optional(),
  })
  .strict();
export type SubActivityIndexQuery = z.infer<typeof subActivityIndexQuerySchema>;

// -- occurrence media -------------------------------------------------------------

export const occurrenceMediaCreateSchema = z
  .object({
    kind: z.literal('link'),
    title: titleSchema,
    description: descriptionSchema,
    subActivityId: uuidSchema.nullable().optional(),
    visibleUntil: instantSchema.nullable().optional(),
    linkUrl: linkUrlSchema,
    copyToFutureOccurrences: z.boolean().optional(),
  })
  .strict();
export type OccurrenceMediaCreateInput = z.infer<typeof occurrenceMediaCreateSchema>;

/** Query metadata carried beside a raw `application/pdf` body. */
export const occurrenceMediaPdfQuerySchema = z
  .object({
    title: titleSchema,
    description: z.string().max(280).optional(),
    subActivityId: uuidSchema.nullable().optional(),
    visibleUntil: instantSchema.nullable().optional(),
    copyToFutureOccurrences: z
      .union([z.literal('true'), z.literal('false'), z.boolean()])
      .optional(),
  })
  .strict();
export type OccurrenceMediaPdfQuery = z.infer<typeof occurrenceMediaPdfQuerySchema>;

export const occurrenceMediaPatchSchema = z
  .object({
    title: titleSchema.optional(),
    description: descriptionSchema,
    subActivityId: uuidSchema.nullable().optional(),
    visibleUntil: instantSchema.nullable().optional(),
    copyToFutureOccurrences: z.boolean().optional(),
    allowVerifiedAnonymous: z
      .boolean()
      .optional()
      .describe('Per-item opt-in for verified anonymous access; default off.'),
  })
  .strict();
export type OccurrenceMediaPatchInput = z.infer<typeof occurrenceMediaPatchSchema>;

export const occurrenceMediaReplaceSchema = z
  .object({
    linkUrl: linkUrlSchema,
    title: titleSchema.optional(),
    description: descriptionSchema,
  })
  .strict();
export type OccurrenceMediaReplaceInput = z.infer<typeof occurrenceMediaReplaceSchema>;

export const occurrenceMediaPdfReplaceQuerySchema = z
  .object({
    title: titleSchema.optional(),
    description: z.string().max(280).optional(),
  })
  .strict();
export type OccurrenceMediaPdfReplaceQuery = z.infer<typeof occurrenceMediaPdfReplaceQuerySchema>;

export const occurrenceMediaPostInputSchema = z
  .object({
    acknowledgement: acknowledgementSchema.optional(),
    copyToFutureOccurrences: z.boolean().optional(),
  })
  .strict();
export type OccurrenceMediaPostInput = z.infer<typeof occurrenceMediaPostInputSchema>;

export const occurrenceMediaWithdrawInputSchema = z
  .object({ reason: z.string().trim().max(500).optional() })
  .strict();
export type OccurrenceMediaWithdrawInput = z.infer<typeof occurrenceMediaWithdrawInputSchema>;

export const occurrenceMediaContentSchema = z
  .object({
    linkUrl: z.string().nullable(),
    contentType: z.string().nullable(),
    byteSize: z.number().int().nullable(),
    sha256: z.string().nullable(),
  })
  .strict();

export const occurrenceMediaItemSchema = z
  .object({
    id: z.string(),
    occurrenceId: z.string(),
    subActivityId: z.string().nullable(),
    subActivityName: z.string().nullable(),
    kind: occurrenceMediaKindSchema,
    title: z.string(),
    description: z.string().nullable(),
    status: occurrenceMediaStatusSchema,
    visibleUntil: z.string().nullable(),
    allowVerifiedAnonymous: z
      .boolean()
      .describe('Whether verified anonymous access may list and show this item; default false.'),
    token: z.string().describe('The stable 64-hex capability token.'),
    shortToken: z
      .string()
      .describe('The 10-character Crockford base32 code derived from the token prefix (50 bits).'),
    url: z.string().describe('The full capability path `/m/{token}`.'),
    shortUrl: z
      .string()
      .describe('The absolute shortened first-party link `https://<short-host>/<shortToken>`.'),
    revision: z.number().int().positive(),
    content: occurrenceMediaContentSchema,
    postedAt: z.string().nullable(),
    postedBy: z.string().nullable(),
    withdrawnAt: z.string().nullable(),
    withdrawnBy: z.string().nullable(),
    withdrawReason: z.string().nullable(),
    copiedFromItemId: z.string().nullable(),
    createdBy: z.string(),
    createdAt: z.string(),
    updatedBy: z.string(),
    updatedAt: z.string(),
  })
  .strict();
export type OccurrenceMediaItem = z.infer<typeof occurrenceMediaItemSchema>;

export const occurrenceMediaListSchema = z
  .object({ items: z.array(occurrenceMediaItemSchema) })
  .strict();

// -- trigger notice results and preview -------------------------------------------

export const triggerNoticeReasonSchema = z.enum([
  'no_plan',
  'no_content',
  'not_eligible',
  'already_notified',
  'voided',
  'plan_allowance',
  'suppressed',
]);
export type TriggerNoticeReason = z.infer<typeof triggerNoticeReasonSchema>;

export const triggerNoticeSchema = z
  .object({
    kind: triggerKindSchema,
    status: z.enum(['queued', 'no_notice', 'plan_allowance', 'already_notified', 'voided']),
    reason: triggerNoticeReasonSchema.nullable(),
    instanceId: z.string().nullable(),
    /** Channels short against the active plan allowance, when refused. */
    shortfall: z.record(z.string(), z.number().int().positive()).nullable(),
    message: z.string(),
  })
  .strict();
export type TriggerNotice = z.infer<typeof triggerNoticeSchema>;

export const occurrenceOpenStateSchema = z
  .object({
    occurrenceId: z.string(),
    /** The current unvoided opened fact, or null. */
    opened: z
      .object({
        id: z.string(),
        openedAt: z.string(),
        openedBy: z.string(),
        scheduled: z.boolean(),
        scheduledFor: z.string().nullable(),
      })
      .strict()
      .nullable(),
    /** The officer-set future open instant currently active, or null. */
    scheduledFor: z.string().nullable(),
    /** The latest void fact, or null. */
    voided: z
      .object({
        id: z.string(),
        at: z.string(),
        actor: z.string(),
        reason: z.string(),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type OccurrenceOpenState = z.infer<typeof occurrenceOpenStateSchema>;

export const markOccurrenceOpenResultSchema = occurrenceOpenStateSchema
  .extend({
    created: z.boolean(),
    notice: triggerNoticeSchema,
  })
  .strict();
export type MarkOccurrenceOpenResult = z.infer<typeof markOccurrenceOpenResultSchema>;

export const voidOccurrenceOpenResultSchema = occurrenceOpenStateSchema
  .extend({ created: z.boolean(), suppressedInstance: z.boolean() })
  .strict();

export const scheduledOpenResultSchema = occurrenceOpenStateSchema.strict();

const projectedChannelsSchema = z
  .object({
    email: z.number().int().nonnegative(),
    sms: z.number().int().nonnegative(),
    whatsapp: z.number().int().nonnegative(),
  })
  .strict();

export const triggerPreviewSchema = z
  .object({
    kind: triggerKindSchema,
    occurrenceId: z.string(),
    occurrenceDate: z.string(),
    willNotify: z.boolean(),
    reason: triggerNoticeReasonSchema.nullable(),
    /** Projected audience and per-channel reach at the occurrence date; counts only. */
    projected: z
      .object({
        recipients: z.number().int().nonnegative(),
        channels: projectedChannelsSchema,
      })
      .strict(),
    smsReach: z.number().int().nonnegative(),
    smsConfirmThreshold: z.number().int().nonnegative(),
    acknowledgementRequired: z.boolean(),
    smsBodyPresent: z.boolean(),
    kindSuppressed: z.boolean(),
    smsSuppressed: z.boolean(),
    message: z.string(),
  })
  .strict();
export type TriggerPreview = z.infer<typeof triggerPreviewSchema>;

export const triggerPreviewQuerySchema = z
  .object({
    kind: triggerKindSchema,
    subActivityId: uuidSchema.optional(),
    mediaId: uuidSchema.optional(),
  })
  .strict();

export const occurrenceMediaMutationResultSchema = z
  .object({
    item: occurrenceMediaItemSchema,
    copiedToOccurrenceIds: z.array(z.string()).default([]),
    notice: triggerNoticeSchema.nullable().default(null),
  })
  .strict();
export type OccurrenceMediaMutationResult = z.infer<typeof occurrenceMediaMutationResultSchema>;

// -- member-scoped read -----------------------------------------------------------

export const memberOccurrenceMediaItemSchema = z
  .object({
    id: z.string(),
    kind: occurrenceMediaKindSchema,
    title: z.string(),
    description: z.string().nullable(),
    subActivityId: z.string().nullable(),
    subActivityName: z.string().nullable(),
    url: z.string().describe('The full capability path `/m/{token}`.'),
    shortUrl: z
      .string()
      .describe('The absolute shortened first-party link `https://<short-host>/<10-char code>`.'),
    shortToken: z
      .string()
      .describe('The 10-character Crockford base32 code for the shortened first-party link.'),
    postedAt: z.string(),
    visibleUntil: z.string().nullable(),
  })
  .strict();

export const memberOccurrenceMediaSchema = z
  .object({
    memberNo: z.string(),
    occurrenceId: z.string(),
    eventId: z.string(),
    eventName: z.string(),
    occurrenceDate: z.string(),
    items: z.array(memberOccurrenceMediaItemSchema),
  })
  .strict();
export type MemberOccurrenceMedia = z.infer<typeof memberOccurrenceMediaSchema>;

export const memberOccurrenceMediaParamsSchema = z.object({
  memberNo: memberNoParamSchema,
  occurrenceId: z.string().uuid(),
});
