import type { Express, Router } from 'express';
import { describe, expect, it } from 'vitest';
import openapi from '../../openapi.json' with { type: 'json' };
import { createApp } from '../../src/create-app.js';
import type { Db } from '../../src/db/sql.js';

/**
 * `openapi.json` advertises endpoints that no route serves - "phantoms" - and
 * `documents/rounds/notifications-contract-divergence.md` section C is the
 * source of record for them.
 *
 * This guard compares the inlined baseline (`PHANTOM_BASELINE`) with the app,
 * so the two cannot drift apart: the baseline is inlined verbatim from section
 * C of the estate-owned divergence page (the estate is no longer materialised
 * in CI, so a fresh clone cannot read the page at runtime). It fails in both
 * directions - a phantom the baseline does not list, and an entry the app now
 * serves.
 *
 * The set is derived from the code: the app is built with a stub `Db` (nothing
 * is queried, nothing listens) and every documented (verb, path) pair is
 * matched against the app's router stack. Granularity is the **verb**, not the
 * path: a path documented for `GET` and `DELETE` but served only for `GET` must
 * be caught, and path-level matching hides that.
 *
 * The walk is over the router stack rather than a probe request, and that is a
 * deliberate choice: a request cannot tell "no route" from "a route that answers
 * 404 for this input". `GET /fliers/{token}` is served and answers 404 for a
 * malformed token, so probing would list it as a phantom - the exact error the
 * first hand-written list made. Registration is the fact this guard needs, which
 * is why it reads `router.stack` instead of asserting a response (AGENTS §8's
 * behaviour rule covers product behaviour; this is a documentation guard).
 *
 * `app.all(path, fn)` is not a wildcard here: Express 5 expands it to one
 * registration per verb (`lib/application.js`), so it counts as serving every
 * method. The one instance, `app.all('/v1/payments/callback', notFoundHandler)`,
 * is a documented endpoint that deliberately answers 404 while payments are off;
 * it is served, and it is not in the notification register.
 *
 * No network and no database are involved.
 */
/**
 * The phantom (`VERB /path`) baseline. Section C of
 * `documents/rounds/notifications-contract-divergence.md` (estate-owned since
 * the ip-estate round A; inlined verbatim 2026-12-28 to keep CI's fresh clone
 * self-contained). Section C was emptied on 2026-12-07 by round
 * `notifications-r3b` when the last eleven phantoms gained handlers, so the
 * baseline holds zero entries.
 *
 * The moments contract round (`moments-contract-b0`, 2026-12-30) re-opens the
 * window for the programme contract it freezes: the occurrence service
 * play-by-play feed, the happened markers and the officer programme index are
 * advertised before their handlers land, exactly as the template library's
 * phantom window was (PR1 advertised, PR2 served). The rows close when the
 * backend round (`moments-backend-b1`) lands the handlers; the guard fails in
 * the other direction too, so a row that is still listed while the app serves
 * it fails the same way.
 */
const PHANTOM_BASELINE: readonly string[] = Object.freeze([
  'GET /v1/events/{eventId}/occurrences/{occurrenceId}/play-by-play',
  'POST /v1/events/{eventId}/occurrences/{occurrenceId}/play-by-play',
  'POST /v1/events/{eventId}/occurrences/{occurrenceId}/play-by-play/{entryId}/withdraw',
  'GET /v1/members/{memberNo}/occurrences/{occurrenceId}/play-by-play',
  'GET /v1/sub-activities',
]);

const VERBS = ['get', 'post', 'put', 'patch', 'delete'] as const;

/** The OpenAPI path item; only the verb keys matter here. */
interface PathItem {
  get?: unknown;
  post?: unknown;
  put?: unknown;
  patch?: unknown;
  delete?: unknown;
}

/**
 * The shape of an Express 5 layer we need. `stack` and `match` are internal to
 * the router; `route.path` and `route.methods` are the registered route, and
 * `match` sets `path` to the prefix a mounted router consumed.
 */
interface LayerLike {
  route?: { path: string; methods: Record<string, boolean> };
  handle?: { stack?: LayerLike[] };
  path?: string;
  match(path: string): boolean;
}

/** Replaces every `{param}` with a value the path matcher accepts. */
function probePath(template: string): string {
  return template.replace(/\{[^}]+\}/g, 'probe');
}

/** Does `router` answer `method` for `path`? Descends into mounted routers. */
function serves(router: Router, path: string, method: string): boolean {
  const layers = (router as unknown as { stack?: LayerLike[] }).stack ?? [];
  for (const layer of layers) {
    if (layer.route) {
      if (layer.route.methods[method] && layer.match(path)) return true;
      continue;
    }

    const nested = layer.handle?.stack;
    if (!nested) continue;
    if (!layer.match(path)) continue;

    // Express trims the mount prefix from the URL before the child sees it.
    const prefix = layer.path ?? '';
    const rest = path.slice(prefix.length) || '/';
    if (serves(layer.handle as unknown as Router, rest, method)) return true;
  }
  return false;
}

/** A `Db` that is never reached: the app is built, not exercised. */
function stubDb(): Db {
  const unavailable = async (): Promise<never> => {
    throw new Error('the divergence test never runs a query');
  };
  return {
    orm: {} as Db['orm'],
    query: unavailable,
    exec: unavailable,
    transaction: async () => {
      throw new Error('the divergence test never opens a transaction');
    },
    close: async () => {},
  };
}

/** Every documented `VERB /path` the app has no route for. */
function phantomVerbs(document: { paths?: Record<string, PathItem> }): Set<string> {
  const app: Express = createApp({
    db: stubDb(),
    notificationTriggerMinutes: 0,
    logLevel: 'silent',
  });

  const phantoms = new Set<string>();
  for (const [path, item] of Object.entries(document.paths ?? {})) {
    const probe = probePath(path);
    for (const verb of VERBS) {
      if (item[verb] === undefined) continue;
      if (!serves(app.router, probe, verb)) phantoms.add(`${verb.toUpperCase()} ${path}`);
    }
  }
  return phantoms;
}

/**
 * Both failure directions, each naming the entry: a phantom the baseline does
 * not list, and a listed entry the app now serves.
 */
function divergence(page: Iterable<string>, actual: Iterable<string>): string[] {
  const listed = new Set(page);
  const found = new Set(actual);
  const findings: string[] = [];

  for (const entry of found) {
    if (!listed.has(entry)) {
      findings.push(
        `${entry} - documented with no handler, but absent from section C (a new phantom)`,
      );
    }
  }
  for (const entry of listed) {
    if (!found.has(entry)) {
      findings.push(`${entry} - in section C, but the app now serves it (resolved, so remove it)`);
    }
  }
  return findings;
}

describe('notification contract divergence', () => {
  it('holds the inlined section C baseline, in both directions', () => {
    const snapshot = openapi as { paths?: Record<string, PathItem> };

    const findings = divergence(PHANTOM_BASELINE, phantomVerbs(snapshot));

    expect(findings, `the advertised-path baseline moved:\n${findings.join('\n')}`).toEqual([]);
  });

  it('reports a new phantom and a resolved entry', () => {
    const findings = divergence(
      ['GET /v1/notification-summary', 'GET /v1/served-now'],
      ['GET /v1/notification-summary', 'GET /v1/brand-new-phantom'],
    );

    expect(findings).toHaveLength(2);
    expect(findings[0]).toContain('/v1/brand-new-phantom');
    expect(findings[0]).toContain('new phantom');
    expect(findings[1]).toContain('/v1/served-now');
    expect(findings[1]).toContain('now serves it');
  });
});
