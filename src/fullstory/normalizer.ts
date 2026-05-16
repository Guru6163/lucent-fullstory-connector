import type { FullStoryEvent, FullStorySession, LucentPayload, RrwebEvent } from '../types.js';

const RRWEB_INCREMENTAL_SNAPSHOT = 3;

function sessionReplayUrl(sessionId: string): string {
  return `https://app.fullstory.com/ui/session/${encodeURIComponent(sessionId)}`;
}

/** Map FullStory session + captured events into a Lucent ingest payload (rrweb-shaped replay). */
export function toLucentPayload(
  session: FullStorySession,
  events: FullStoryEvent[],
  options: { flush: 'normal' | 'final'; sequence?: number },
): LucentPayload {
  const rrwebEvents: RrwebEvent[] = events.map((e, index) => fullStoryEventToRrweb(e, index));
  if (rrwebEvents.length === 0) {
    rrwebEvents.push({
      timestamp: session.startTime,
      type: RRWEB_INCREMENTAL_SNAPSHOT,
      data: { source: 'fullstory', note: 'placeholder incremental frame (no events parsed)' },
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
      sequence: options.sequence ?? 0,
    },
    metadata: { userAgent: session.userAgent },
    flush: options.flush,
    source: {
      provider: 'fullstory',
      sessionUrl: sessionReplayUrl(session.id),
    },
  };
}

function fullStoryEventToRrweb(ev: FullStoryEvent, index: number): RrwebEvent {
  return {
    timestamp: ev.timestamp || Date.now(),
    type: RRWEB_INCREMENTAL_SNAPSHOT,
    data: {
      fullStoryType: ev.type,
      index,
      payload: ev.data,
    },
  };
}
