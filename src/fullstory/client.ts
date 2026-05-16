import axios from 'axios';
import type { FullStoryEvent, FullStorySession } from '../types.js';

export function fullStoryBaseUrl(region: 'na1' | 'eu1'): string {
  return region === 'eu1' ? 'https://api.eu1.fullstory.com' : 'https://api.fullstory.com';
}

function authHeaders(apiKey: string): Record<string, string> {
  return {
    Authorization: `Basic ${apiKey}`,
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
}

function readAuthHeaders(apiKey: string): Record<string, string> {
  return {
    Authorization: `Basic ${apiKey}`,
    Accept: 'application/json',
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function logSegmentExport403(fullstoryOrgId?: string): void {
  const org = fullstoryOrgId ?? 'unknown';
  console.warn(
    `Segment Export requires FullStory Business plan or above.\nOrg ${org} needs to upgrade or use webhook approach.`,
  );
}

function pickExportId(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') {
    return undefined;
  }
  const o = data as Record<string, unknown>;
  const v =
    o.exportId ?? o.ExportId ?? o.id ?? o.operationId ?? o.operation_id ?? o.export_id ?? o.Id;
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

function pickPollStatus(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') {
    return undefined;
  }
  const o = data as Record<string, unknown>;
  const nested =
    o.export && typeof o.export === 'object'
      ? (o.export as Record<string, unknown>).status ?? (o.export as Record<string, unknown>).state
      : undefined;
  const s = (o.status ?? o.state ?? nested) as unknown;
  return typeof s === 'string' ? s.toLowerCase() : undefined;
}

function pickDownloadUrl(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') {
    return undefined;
  }
  const o = data as Record<string, unknown>;
  const nested = o.result && typeof o.result === 'object' ? (o.result as Record<string, unknown>) : undefined;
  const u =
    o.downloadUrl ??
    o.download_url ??
    o.url ??
    nested?.downloadUrl ??
    nested?.download_url ??
    nested?.url;
  return typeof u === 'string' && u.length > 0 ? u : undefined;
}

function parseExportSessions(raw: unknown): FullStorySession[] {
  let rows: unknown[] = [];
  if (Array.isArray(raw)) {
    rows = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        if (Array.isArray(parsed)) {
          rows = parsed;
        } else if (parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).sessions)) {
          rows = (parsed as Record<string, unknown>).sessions as unknown[];
        }
      } catch {
        rows = trimmed
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean)
          .map((line) => {
            try {
              return JSON.parse(line) as unknown;
            } catch {
              return null;
            }
          })
          .filter((x): x is unknown => x !== null);
      }
    } else {
      rows = trimmed
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          try {
            return JSON.parse(line) as unknown;
          } catch {
            return null;
          }
        })
        .filter((x): x is unknown => x !== null);
    }
  } else if (raw && typeof raw === 'object' && Array.isArray((raw as Record<string, unknown>).sessions)) {
    rows = (raw as Record<string, unknown>).sessions as unknown[];
  }

  const out: FullStorySession[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') {
      continue;
    }
    const mapped = mapExportRowToSession(row as Record<string, unknown>);
    if (mapped) {
      out.push(mapped);
    }
  }
  return out;
}

function getField(row: Record<string, unknown>, names: string[]): unknown {
  const keys = Object.keys(row);
  for (const name of names) {
    const exact = row[name];
    if (exact !== undefined && exact !== null && exact !== '') {
      return exact;
    }
    const lower = keys.find((k) => k.toLowerCase() === name.toLowerCase());
    if (lower !== undefined) {
      const v = row[lower];
      if (v !== undefined && v !== null && v !== '') {
        return v;
      }
    }
  }
  return undefined;
}

function mapExportRowToSession(row: Record<string, unknown>): FullStorySession | null {
  const idRaw = getField(row, ['SessionId', 'sessionId', 'session_id', 'id']);
  const id = typeof idRaw === 'string' ? idRaw : idRaw !== undefined && idRaw !== null ? String(idRaw) : '';
  if (!id) {
    return null;
  }

  const userIdRaw = getField(row, ['UserId', 'userId', 'user_id', 'uid']);
  const userId = typeof userIdRaw === 'string' ? userIdRaw : userIdRaw != null ? String(userIdRaw) : '';

  const appKeyRaw = getField(row, ['UserAppKey', 'userAppKey', 'user_app_key', 'anonymousId', 'deviceId']);
  const anonymousId =
    typeof appKeyRaw === 'string' ? appKeyRaw : appKeyRaw != null ? String(appKeyRaw) : '';

  const pageUrlRaw = getField(row, ['PageUrl', 'pageUrl', 'page_url', 'url']);
  const pageUrl = typeof pageUrlRaw === 'string' ? pageUrlRaw : pageUrlRaw != null ? String(pageUrlRaw) : '';

  const uaRaw = getField(row, ['UserAgent', 'userAgent', 'user_agent']);
  const userAgent = typeof uaRaw === 'string' ? uaRaw : uaRaw != null ? String(uaRaw) : '';

  const startTime = toEpochMs(getField(row, ['StartTime', 'startTime', 'start_time', 'started']));
  const endTime = toEpochMs(getField(row, ['EndTime', 'endTime', 'end_time', 'ended'])) || startTime;

  return {
    id,
    userId,
    anonymousId,
    startTime,
    endTime,
    pageUrl,
    userAgent,
    duration: Math.max(0, endTime - startTime),
  };
}

function toEpochMs(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) {
    return v < 1e12 ? Math.round(v * 1000) : Math.round(v);
  }
  if (typeof v === 'string' && v.length > 0) {
    const n = Date.parse(v);
    if (!Number.isNaN(n)) {
      return n;
    }
  }
  return Date.now();
}

/**
 * Lists recent sessions via Segment Export (time range), then download + parse.
/**
 * Lists recent sessions via Segment Export (time range), then download + parse.
 * `fullstoryOrgId` is optional; when set, it is only used in 403 diagnostic logs.
 */
export async function fetchRecentSessions(
  apiKey: string,
  region: 'na1' | 'eu1',
  lookbackMinutes: number,
  fullstoryOrgId?: string,
): Promise<FullStorySession[]> {
  const baseUrl = fullStoryBaseUrl(region);
  const postHeaders = authHeaders(apiKey);
  const getHeaders = readAuthHeaders(apiKey);
  const end = new Date();
  const start = new Date(end.getTime() - Math.max(1, lookbackMinutes) * 60_000);

  const body = {
    type: 'time_range',
    start: start.toISOString(),
    end: end.toISOString(),
    format: 'JSON',
    fields: ['SessionId', 'UserId', 'UserAppKey', 'PageUrl', 'UserAgent', 'StartTime', 'EndTime'],
  };

  let createRes;
  try {
    createRes = await axios.post(`${baseUrl}/segments/v1/export/create`, body, {
      headers: postHeaders,
      timeout: 60_000,
      validateStatus: () => true,
    });
  } catch (e) {
    console.error('[fullstory] export create request failed:', e);
    return [];
  }

  if (createRes.status === 403) {
    logSegmentExport403(fullstoryOrgId);
    return [];
  }

  if (createRes.status < 200 || createRes.status >= 300) {
    console.warn('[fullstory] export create failed:', createRes.status, createRes.data);
    return [];
  }

  const exportId = pickExportId(createRes.data);
  if (!exportId) {
    console.warn('[fullstory] export create: missing exportId in response', createRes.data);
    return [];
  }

  let downloadUrl: string | undefined;
  for (let attempt = 0; attempt < 20; attempt++) {
    if (attempt > 0) {
      await sleep(3000);
    }

    let pollRes;
    try {
      pollRes = await axios.get(`${baseUrl}/segments/v1/export/${encodeURIComponent(exportId)}`, {
        headers: getHeaders,
        timeout: 60_000,
        validateStatus: () => true,
      });
    } catch (e) {
      console.error('[fullstory] export poll failed:', e);
      await sleep(3000);
      continue;
    }

    if (pollRes.status === 403) {
      logSegmentExport403(fullstoryOrgId);
      return [];
    }

    if (pollRes.status < 200 || pollRes.status >= 300) {
      console.warn('[fullstory] export poll HTTP', pollRes.status, pollRes.data);
      continue;
    }

    const status = pickPollStatus(pollRes.data);
    if (status === 'complete' || status === 'completed' || status === 'success') {
      downloadUrl = pickDownloadUrl(pollRes.data);
      break;
    }
    if (status === 'error' || status === 'failed') {
      throw new Error(`FullStory export ${exportId} failed: ${JSON.stringify(pollRes.data)}`);
    }
  }

  if (!downloadUrl) {
    console.warn('[fullstory] export poll timed out after 20 attempts (~60s); returning no sessions');
    return [];
  }

  let fileRes;
  try {
    fileRes = await axios.get(downloadUrl, {
      headers: {
        ...getHeaders,
        Accept: 'application/json, application/x-ndjson, */*',
      },
      timeout: 120_000,
      validateStatus: () => true,
    });
  } catch (e) {
    console.error('[fullstory] export download failed:', e);
    return [];
  }

  if (fileRes.status === 403) {
    logSegmentExport403(fullstoryOrgId);
    return [];
  }

  if (fileRes.status < 200 || fileRes.status >= 300) {
    console.warn('[fullstory] export download HTTP', fileRes.status);
    try {
      const noAuth = await axios.get(downloadUrl, {
        timeout: 120_000,
        validateStatus: () => true,
      });
      if (noAuth.status >= 200 && noAuth.status < 300) {
        return parseExportSessions(noAuth.data);
      }
    } catch {
      /* ignore */
    }
    return [];
  }

  return parseExportSessions(fileRes.data);
}

export async function fetchSessionEvents(
  apiKey: string,
  region: 'na1' | 'eu1',
  sessionId: string,
): Promise<FullStoryEvent[]> {
  const baseUrl = fullStoryBaseUrl(region);
  const encoded = encodeURIComponent(sessionId);
  const path = `/sessions/v2/${encoded}/events`;

  let res;
  try {
    res = await axios.get(`${baseUrl}${path}`, {
      headers: readAuthHeaders(apiKey),
      timeout: 60_000,
      validateStatus: () => true,
    });
  } catch (e) {
    console.warn('[fullstory] fetchSessionEvents network error:', e);
    return [];
  }

  if (res.status === 403 || res.status === 404) {
    console.warn(`[fullstory] fetchSessionEvents ${res.status} for session ${sessionId}`);
    return [];
  }

  if (res.status < 200 || res.status >= 300) {
    console.warn(`[fullstory] fetchSessionEvents HTTP ${res.status} for session ${sessionId}`);
    return [];
  }

  return normalizeSessionEventsResponse(res.data);
}

export async function testConnection(apiKey: string, region: 'na1' | 'eu1'): Promise<boolean> {
  const baseUrl = fullStoryBaseUrl(region);
  const headers = readAuthHeaders(apiKey);

  const candidates = [`${baseUrl}/users/v1/individual/me`, `${baseUrl}/me`];
  for (const url of candidates) {
    try {
      const res = await axios.get(url, { headers, timeout: 15_000, validateStatus: () => true });
      if (res.status === 200) {
        return true;
      }
    } catch {
      /* try next */
    }
  }
  return false;
}

function normalizeSessionEventsResponse(data: unknown): FullStoryEvent[] {
  if (!data || typeof data !== 'object') {
    return [];
  }
  const obj = data as Record<string, unknown>;
  const rawEvents = Array.isArray(obj.events)
    ? obj.events
    : Array.isArray(obj.session_events)
      ? obj.session_events
      : Array.isArray(obj.data)
        ? obj.data
        : [];

  const events: FullStoryEvent[] = [];
  for (const ev of rawEvents) {
    if (!ev || typeof ev !== 'object') {
      continue;
    }
    const e = ev as Record<string, unknown>;
    const type = pickString(e, ['type', 'eventType', 'event_type']) || 'unknown';
    const timestamp = pickTimeMs(e, ['timestamp', 'time', 'ts', 'event_time']);
    const inner = e.data;
    const dataObj: Record<string, any> =
      inner && typeof inner === 'object' && !Array.isArray(inner)
        ? (inner as Record<string, any>)
        : { value: inner as any };
    events.push({ type, timestamp, data: dataObj });
  }
  return events;
}

function pickString(obj: Record<string, unknown>, keys: string[]): string | undefined {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'string' && v.length > 0) {
      return v;
    }
  }
  return undefined;
}

function pickTimeMs(obj: Record<string, unknown>, keys: string[]): number {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'number' && Number.isFinite(v)) {
      return v < 1e12 ? v * 1000 : v;
    }
    if (typeof v === 'string' && v.length > 0) {
      const n = Date.parse(v);
      if (!Number.isNaN(n)) {
        return n;
      }
    }
  }
  return Date.now();
}
