export interface CustomerConfig {
  id: number;
  orgId: string;
  lucentApiKey: string;
  fullstoryApiKey: string;
  fullstoryOrgId: string;
  fullstoryRegion: 'na1' | 'eu1';
  connectedAt: number;
  lastSyncAt: number | null;
  isActive: boolean;
  sessionsSyncedTotal: number;
  lastError: string | null;
}

export interface SyncResult {
  orgId: string;
  sessionsFound: number;
  sessionsPushed: number;
  sessionsSkipped: number;
  errors: string[];
  durationMs: number;
}

export interface FullStorySession {
  id: string;
  userId: string;
  anonymousId: string;
  startTime: number;
  endTime: number;
  pageUrl: string;
  userAgent: string;
  duration: number;
}

export interface FullStoryEvent {
  type: string;
  timestamp: number;
  data: Record<string, any>;
}

export interface RrwebEvent {
  timestamp: number;
  type: number;
  data: unknown;
}

export interface LucentPayload {
  session: {
    id: string;
    windowId: string;
    startedAt: number;
    lastActivityAt: number;
    url: string;
  };
  user: {
    anonymousId: string;
    id?: string;
  };
  page: { url: string };
  replay: {
    events: RrwebEvent[];
    sequence: number;
  };
  metadata?: { userAgent?: string };
  flush: 'normal' | 'final';
  source: {
    provider: 'fullstory';
    orgId: string;
    sessionUrl: string;
  };
}
