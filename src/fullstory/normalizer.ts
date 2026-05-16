import type { FullStoryEvent, FullStorySession, LucentPayload, RrwebEvent } from '../types.js';

/** rrweb `EventType` numeric values (replay event stream). */
const RRWEB_DOM_CONTENT_LOADED = 0;
const RRWEB_LOAD = 1;
const RRWEB_FULL_SNAPSHOT = 2;
const RRWEB_INCREMENTAL_SNAPSHOT = 3;
const RRWEB_META = 4;
const RRWEB_CUSTOM = 5;

const MIN_USEFUL_SESSION_MS = 5000;
const MAX_SESSION_SPAN_MS = 60 * 60 * 1000;

function sessionReplayUrl(sessionId: string): string {
  return `https://app.fullstory.com/ui/session/${encodeURIComponent(sessionId)}`;
}

/** Leading rrweb Meta frame so replay consumers have document href / viewport context. */
function syntheticMeta(session: FullStorySession): RrwebEvent {
  return {
    timestamp: session.startTime,
    type: RRWEB_META,
    data: {
      href: session.pageUrl || 'about:blank',
      width: 1920,
      height: 1080,
    },
  };
}

/**
 * Map a FullStory wire event into an rrweb-shaped `RrwebEvent`.
 * Unknown / vendor-specific types become rrweb Custom (5) with a stable envelope.
 */
function mapFullStoryEventToRrweb(ev: FullStoryEvent): RrwebEvent {
  const ts = Number.isFinite(ev.timestamp) ? ev.timestamp : Date.now();
  const rawType = String(ev.type ?? '').trim();
  const t = rawType.toLowerCase().replace(/[\s_-]+/g, '');

  if (t === '4' || t === 'meta') {
    return { timestamp: ts, type: RRWEB_META, data: cloneData(ev.data) };
  }
  if (t === '0' || t === 'domcontentloaded') {
    return { timestamp: ts, type: RRWEB_DOM_CONTENT_LOADED, data: cloneData(ev.data) };
  }
  if (t === '1' || t === 'load') {
    return { timestamp: ts, type: RRWEB_LOAD, data: cloneData(ev.data) };
  }
  if (t === '2' || t === 'fullsnapshot' || t === 'snapshot') {
    return { timestamp: ts, type: RRWEB_FULL_SNAPSHOT, data: cloneData(ev.data) };
  }
  if (t === '3' || t === 'incrementalsnapshot' || t === 'incremental') {
    const data = cloneData(ev.data);
    if (isRecord(data) && typeof data.source === 'number') {
      return { timestamp: ts, type: RRWEB_INCREMENTAL_SNAPSHOT, data };
    }
    return {
      timestamp: ts,
      type: RRWEB_INCREMENTAL_SNAPSHOT,
      data: {
        source: 0,
        adds: [],
        removes: [],
        texts: [],
        attributes: [],
        _fullstory: { originalType: ev.type, payload: ev.data },
      },
    };
  }
  if (t === '5' || t === 'custom') {
    return { timestamp: ts, type: RRWEB_CUSTOM, data: cloneData(ev.data) };
  }

  return {
    timestamp: ts,
    type: RRWEB_CUSTOM,
    data: {
      tag: 'fullstory',
      fullStoryType: ev.type,
      payload: ev.data,
    },
  };
}

function cloneData(data: Record<string, any>): unknown {
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(data);
    } catch {
      /* fall through */
    }
  }
  try {
    return JSON.parse(JSON.stringify(data)) as unknown;
  } catch {
    return { ...data };
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Skip sessions that are too short to be useful or so long they are likely a stale tab.
 */
export function shouldSkipSession(session: FullStorySession): boolean {
  const span = session.endTime - session.startTime;

  if (session.duration < MIN_USEFUL_SESSION_MS) {
    console.warn(
      `[normalizer] skip session ${session.id}: duration ${session.duration}ms is under ${MIN_USEFUL_SESSION_MS}ms (too short)`,
    );
    return true;
  }

  if (span > MAX_SESSION_SPAN_MS) {
    console.warn(
      `[normalizer] skip session ${session.id}: endTime-startTime=${span}ms exceeds ${MAX_SESSION_SPAN_MS}ms (likely stale tab)`,
    );
    return true;
  }

  return false;
}

/**
 * Pure translation: FullStory session + events → Lucent ingest payload (rrweb replay stream).
 */
export function normalize(session: FullStorySession, events: FullStoryEvent[], orgId: string): LucentPayload {
  const rrwebEvents: RrwebEvent[] = [syntheticMeta(session)];

  for (const ev of events) {
    rrwebEvents.push(mapFullStoryEventToRrweb(ev));
  }

  if (rrwebEvents.length === 1) {
    rrwebEvents.push({
      timestamp: session.startTime + 1,
      type: RRWEB_INCREMENTAL_SNAPSHOT,
      data: {
        source: 0,
        adds: [],
        removes: [],
        texts: [],
        attributes: [],
        _note: 'synthetic placeholder — no FullStory events in window',
      },
    });
  }

  const lastTs = rrwebEvents.reduce((max, ev) => Math.max(max, ev.timestamp), session.startTime);

  return {
    session: {
      id: session.id,
      windowId: `${session.id}:0`,
      startedAt: session.startTime,
      lastActivityAt: Math.max(session.endTime, lastTs),
      url: session.pageUrl,
    },
    user: {
      anonymousId: session.anonymousId || session.userId || `anon:${session.id}`,
      id: session.userId || undefined,
    },
    page: { url: session.pageUrl },
    replay: {
      events: rrwebEvents,
      sequence: 0,
    },
    metadata: { userAgent: session.userAgent },
    flush: 'final',
    source: {
      provider: 'fullstory',
      orgId,
      sessionUrl: sessionReplayUrl(session.id),
    },
  };
}
