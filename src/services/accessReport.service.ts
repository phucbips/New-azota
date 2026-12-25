import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import { auth, db } from '../config/firebase';

export interface AccessIpEntry {
  ip: string;
  city?: string;
  country?: string;
  deviceLabel: string;
  deviceId: string;
  firstSeenAt: number;
  lastSeenAt: number;
  hitCount: number;
}

export interface AccessDeviceEntry {
  deviceId: string;
  deviceLabel: string;
  os: string;
  browser: string;
  deviceType: string;
  lastIp: string;
  firstSeenAt: number;
  lastSeenAt: number;
  hitCount: number;
}

export interface UserAccessReport {
  uid: string;
  email: string;
  displayName: string;
  role: string;
  lastIp: string;
  lastCity?: string;
  lastCountry?: string;
  lastDeviceId: string;
  lastDeviceLabel: string;
  lastSeenAt: number;
  recentIps: AccessIpEntry[];
  recentDevices: AccessDeviceEntry[];
  totalEvents: number;
  sessionSwitchCount: number;
}

export type RiskLevel = 'normal' | 'watch' | 'high';

const DEVICE_ID_STORAGE_KEY = 'azota_device_fingerprint_id';
const LAST_PING_STORAGE_PREFIX = 'azota_access_ping_ts_';
const HEARTBEAT_THROTTLE_MS = 30 * 60 * 1000; // 30 minutes

function getOrCreateDeviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (!id) {
      id =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(DEVICE_ID_STORAGE_KEY, id);
    }
    return id;
  } catch {
    return `dev_${Date.now().toString(36)}`;
  }
}

export function classifyAccountRisk(
  ipCount: number,
  deviceCount: number,
  sessionSwitchCount: number
): RiskLevel {
  if (deviceCount >= 3 || ipCount >= 5 || sessionSwitchCount >= 4) {
    return 'high';
  }
  if (deviceCount >= 2 || ipCount >= 3 || sessionSwitchCount >= 2) {
    return 'watch';
  }
  return 'normal';
}

class AccessReportService {
  /**
   * Sends a lightweight, throttled access beacon to /api/track-access.
   * Never throws or blocks user flows (local dev without Vercel functions simply skips).
   */
  async recordAccess(event: 'login' | 'heartbeat'): Promise<void> {
    if (typeof window === 'undefined') return;
    const currentUser = auth.currentUser;
    if (!currentUser) return;

    const pingKey = `${LAST_PING_STORAGE_PREFIX}${currentUser.uid}`;
    const now = Date.now();

    if (event === 'heartbeat') {
      try {
        const lastPing = Number(localStorage.getItem(pingKey) || '0');
        if (lastPing > 0 && now - lastPing < HEARTBEAT_THROTTLE_MS) {
          return;
        }
      } catch {
        // Continue even if localStorage is blocked
      }
    }

    try {
      const idToken = await currentUser.getIdToken();
      const deviceId = getOrCreateDeviceId();

      const res = await fetch('/api/track-access', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ deviceId, event }),
      });

      if (res.ok) {
        try {
          localStorage.setItem(pingKey, String(now));
        } catch {
          // Ignore storage quota / private mode
        }
      }
    } catch {
      // Silently ignore network or local preview errors so student learning is never interrupted
    }
  }

  subscribeToAccessReports(
    callback: (reports: UserAccessReport[]) => void,
    onError?: (error: Error) => void
  ): () => void {
    const q = query(collection(db, 'user_access_reports'), orderBy('lastSeenAt', 'desc'));
    return onSnapshot(
      q,
      (snapshot) => {
        const reports = snapshot.docs.map((docSnap) => ({
          uid: docSnap.id,
          ...docSnap.data(),
        })) as UserAccessReport[];
        callback(reports);
      },
      (err) => {
        console.error('Error subscribing to user_access_reports:', err);
        onError?.(err);
      }
    );
  }
}

export const accessReportService = new AccessReportService();
