import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import { auth, db } from '../config/firebase';

export interface AccessIpEntry {
  ip: string;
  city?: string;
  country?: string;
  deviceLabel: string;
  deviceId: string;
  hardwareCode?: string;
  firstSeenAt: number;
  lastSeenAt: number;
  hitCount: number;
}

export interface AccessDeviceEntry {
  deviceId: string;
  hardwareCode?: string;
  hardwareSummary?: string;
  deviceLabel: string;
  os: string;
  browser: string;
  deviceType: string;
  lastIp: string;
  lastCity?: string;
  ipsSeen?: string[];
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
  lastHardwareCode?: string;
  lastDeviceLabel: string;
  lastSeenAt: number;
  recentIps: AccessIpEntry[];
  recentDevices: AccessDeviceEntry[];
  totalEvents: number;
  sessionSwitchCount: number;
}

export type RiskLevel = 'normal' | 'watch' | 'high';

export interface RiskEvaluation {
  risk: RiskLevel;
  reason: string;
}

const LAST_PING_STORAGE_PREFIX = 'azota_access_ping_ts_';
const HEARTBEAT_THROTTLE_MS = 30 * 60 * 1000; // 30 minutes
const LOGIN_DEDUP_MS = 15 * 1000; // 15 seconds in-memory guard against double-triggers

const inMemoryLastPing = new Map<string, number>();

function fnv1aHashHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

function getWebGLGpuName(): string {
  if (typeof document === 'undefined') return '';
  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl') as WebGLRenderingContext | null) ||
      (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
    if (!gl) return '';
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    if (!debugInfo) return '';
    const rawRenderer = String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || '');
    if (!rawRenderer) return '';
    // Remove trademark tokens first so ANGLE(..., Intel(R) UHD ...) doesn't stop at the ')' in (R)
    const normalized = rawRenderer.replace(/\(R\)|\(TM\)/gi, '');
    const angleMatch = normalized.match(/ANGLE\s*\([^,]+,\s*([^,)]+)/i);
    const cleaned = (angleMatch ? angleMatch[1] : normalized)
      .replace(/Direct3D\d+.*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    return cleaned.slice(0, 48);
  } catch {
    return '';
  }
}

function detectOsFamily(): string {
  const ua = (navigator.userAgent || '').toLowerCase();
  if (ua.includes('iphone') || ua.includes('ipad') || ua.includes('ipod')) return 'iOS';
  if (ua.includes('android')) return 'Android';
  if (ua.includes('windows')) return 'Windows';
  if (ua.includes('mac os') || ua.includes('macintosh')) return 'macOS';
  if (ua.includes('linux')) return 'Linux';
  return 'Other';
}

export interface ClientHardwareProfile {
  hardwareId: string;
  hardwareCode: string;
  hardwareSummary: string;
}

let cachedHardwareProfile: ClientHardwareProfile | null = null;

/**
 * Generates a deterministic hardware signature that stays stable across Incognito tabs,
 * cleared cookies, and WiFi/4G IP switches on the same physical device.
 */
export function getClientHardwareProfile(): ClientHardwareProfile {
  if (cachedHardwareProfile) return cachedHardwareProfile;

  const osFamily = detectOsFamily();
  const isMobileLike = osFamily === 'iOS' || osFamily === 'Android';
  const sw = typeof window !== 'undefined' && window.screen ? window.screen.width : 0;
  const sh = typeof window !== 'undefined' && window.screen ? window.screen.height : 0;
  // Orientation-independent resolution
  const longSide = Math.max(sw, sh);
  const shortSide = Math.min(sw, sh);
  const dpr = typeof window !== 'undefined' ? Math.round((window.devicePixelRatio || 1) * 100) : 100;
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 0 : 0;
  const mem = typeof navigator !== 'undefined' ? (navigator as any).deviceMemory || 0 : 0;
  const tz =
    typeof Intl !== 'undefined'
      ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
      : 'UTC';
  const gpu = getWebGLGpuName();

  const rawSignature = [
    osFamily,
    `${longSide}x${shortSide}@${dpr}`,
    // Omit hardwareConcurrency on iOS so Facebook/Zalo WebView & Safari on the same iPhone produce the exact same ID
    osFamily === 'iOS' ? 'ios' : `c${cores}`,
    osFamily === 'iOS' ? 'ios' : `m${mem}`,
    tz,
    gpu.toLowerCase(),
  ].join('|');

  const hashHex = fnv1aHashHex(rawSignature);
  const shortCode = hashHex.slice(0, 6);
  const prefix = isMobileLike ? 'MB' : 'PC';
  const hardwareId = `${prefix}-${shortCode}`;

  const summaryParts: string[] = [];
  if (longSide > 0 && shortSide > 0) summaryParts.push(`${longSide}×${shortSide}`);
  if (cores > 0) summaryParts.push(`${cores} nhân`);
  if (gpu) summaryParts.push(gpu);

  cachedHardwareProfile = {
    hardwareId,
    hardwareCode: `#${shortCode}`,
    hardwareSummary: summaryParts.join(' · ') || osFamily,
  };

  return cachedHardwareProfile;
}

const TWO_HOURS_MS = 2 * 60 * 60 * 1000;

/**
 * Merges redundant device entries that clearly belong to the same physical machine
 * (e.g. switching between Facebook/Zalo in-app browser and Safari on the same iPhone at the same IP,
 * or legacy pre-fingerprint UUID records from the same OS/type/IP).
 */
export function mergeSamePhysicalDevices(devices: AccessDeviceEntry[]): AccessDeviceEntry[] {
  const isStableId = (id?: string) => /^(PC|MB)-[0-9A-F]{6}$/.test(id || '');
  const getDeviceIpSet = (d: AccessDeviceEntry) =>
    new Set([...(Array.isArray(d.ipsSeen) ? d.ipsSeen : []), ...(d.lastIp ? [d.lastIp] : [])]);

  // Process stable hardware fingerprints first so legacy UUIDs merge into them cleanly
  const ordered = [...devices].sort((a, b) => {
    const stableDiff = Number(isStableId(b.deviceId)) - Number(isStableId(a.deviceId));
    if (stableDiff !== 0) return stableDiff;
    return (b.lastSeenAt || 0) - (a.lastSeenAt || 0);
  });

  const mergedList: AccessDeviceEntry[] = [];

  for (const dev of ordered) {
    const devStable = isStableId(dev.deviceId);
    const devIps = getDeviceIpSet(dev);

    const matchIndex = mergedList.findIndex((existing) => {
      // 1. Exact same stable hardware fingerprint
      if (devStable && existing.deviceId === dev.deviceId) return true;

      // Must be same OS and device category to merge across browser/legacy IDs
      if (
        (existing.os || 'unknown') !== (dev.os || 'unknown') ||
        (existing.deviceType || 'Desktop') !== (dev.deviceType || 'Desktop')
      ) {
        return false;
      }

      const existingStable = isStableId(existing.deviceId);
      const existingIps = getDeviceIpSet(existing);
      const hasOverlappingIp = Array.from(devIps).some((ip) => existingIps.has(ip));

      // 2. Legacy UUID record shares any IP with a device of the same OS & type (e.g. #fcdb -> #5D4E13)
      if ((!devStable || !existingStable) && hasOverlappingIp) return true;

      // 3. Same OS + type currently on the exact same IP (e.g. Facebook WebView + Safari, Chrome + Edge)
      if (dev.lastIp && existing.lastIp && dev.lastIp === existing.lastIp) return true;

      return false;
    });

    if (matchIndex < 0) {
      mergedList.push({
        ...dev,
        ipsSeen: Array.from(devIps),
      });
    } else {
      const existing = mergedList[matchIndex];
      const existingStable = isStableId(existing.deviceId);

      const browsers = Array.from(
        new Set(
          [existing.browser, dev.browser]
            .filter(Boolean)
            .flatMap((b) => b.split(',').map((s) => s.trim()))
            .filter(Boolean)
        )
      ).join(', ');

      const mergedIps = Array.from(new Set([...getDeviceIpSet(existing), ...devIps]));
      const newer = (dev.lastSeenAt || 0) >= (existing.lastSeenAt || 0) ? dev : existing;
      const olderFirstSeen = Math.min(
        existing.firstSeenAt || Infinity,
        dev.firstSeenAt || Infinity
      );

      // Prefer the stable hardware ID & metadata over legacy UUID
      const primaryMeta = devStable && !existingStable ? dev : existing;

      mergedList[matchIndex] = {
        ...newer,
        deviceId: primaryMeta.deviceId,
        hardwareCode: dev.hardwareCode || existing.hardwareCode,
        hardwareSummary: dev.hardwareSummary || existing.hardwareSummary,
        browser: browsers || newer.browser,
        deviceLabel: `${newer.os || existing.os} · ${browsers || newer.browser} (${newer.deviceType || existing.deviceType})`,
        ipsSeen: mergedIps,
        firstSeenAt: Number.isFinite(olderFirstSeen) ? olderFirstSeen : newer.lastSeenAt,
        lastSeenAt: Math.max(existing.lastSeenAt || 0, dev.lastSeenAt || 0),
        hitCount: (existing.hitCount || 0) + (dev.hitCount || 0),
      };
    }
  }

  return mergedList.sort((a, b) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0));
}

/**
 * Context-aware shared-account classifier (view-only, never blocks users).
 * Eliminates false positives from:
 * - Switching browsers/WebViews on the same phone/PC (Facebook/Zalo -> Safari, Chrome -> Edge)
 * - Same physical device switching WiFi/4G IPs
 * - Single IP usage (e.g. home WiFi with laptop + phone)
 */
export function evaluateAccountRisk(
  ipsInWindow: AccessIpEntry[],
  rawDevicesInWindow: AccessDeviceEntry[]
): RiskEvaluation {
  const devicesInWindow = mergeSamePhysicalDevices(rawDevicesInWindow);
  const ipCount = ipsInWindow.length;
  const deviceCount = devicesInWindow.length;

  // 1. Same 1 physical machine (regardless of how many WiFi/4G IPs it switched)
  if (deviceCount <= 1) {
    if (ipCount >= 2) {
      return {
        risk: 'normal',
        reason: `Cùng 1 thiết bị (đổi ${ipCount} IP mạng)`,
      };
    }
    return {
      risk: 'normal',
      reason: 'Hoạt động ổn định trên 1 thiết bị',
    };
  }

  // 2. Single IP across 2 devices (same home WiFi / browser switch) -> Normal
  if (ipCount <= 1 && deviceCount <= 2) {
    return {
      risk: 'normal',
      reason: 'Cùng 1 địa chỉ IP duy nhất (dùng chung WiFi / đổi trình duyệt)',
    };
  }

  // 3. 3+ distinct physical devices
  if (deviceCount >= 3) {
    if (ipCount >= 2) {
      return {
        risk: 'high',
        reason: `Phát hiện ${deviceCount} thiết bị khác nhau từ ${ipCount} IP`,
      };
    }
    return {
      risk: 'watch',
      reason: `Phát hiện ${deviceCount} thiết bị khác nhau trên cùng 1 IP`,
    };
  }

  // 4. Exactly 2 distinct physical devices across >=2 IPs
  const [d1, d2] = devicesInWindow;
  const sameDeviceCategory =
    (d1.deviceType === 'Desktop' && d2.deviceType === 'Desktop') ||
    (d1.deviceType !== 'Desktop' && d2.deviceType !== 'Desktop');

  const d1Ips = new Set([...(d1.ipsSeen || []), ...(d1.lastIp ? [d1.lastIp] : [])]);
  const d2Ips = new Set([...(d2.ipsSeen || []), ...(d2.lastIp ? [d2.lastIp] : [])]);
  const sharedIp = Array.from(d1Ips).find((ip) => d2Ips.has(ip));

  // If 1 Desktop + 1 Mobile have shared the same home WiFi IP (even if the phone later switched to 4G), it's the same student
  if (!sameDeviceCategory && sharedIp) {
    return {
      risk: 'normal',
      reason: `1 máy tính + 1 di động cùng mạng WiFi (${sharedIp})`,
    };
  }

  const timeGapMs = Math.abs((d1.lastSeenAt || 0) - (d2.lastSeenAt || 0));
  const differentIp = Boolean(d1.lastIp && d2.lastIp && d1.lastIp !== d2.lastIp);
  const differentCity = Boolean(
    d1.lastCity && d2.lastCity && d1.lastCity.toLowerCase() !== d2.lastCity.toLowerCase()
  );

  if (differentIp && differentCity && timeGapMs <= TWO_HOURS_MS) {
    return {
      risk: 'high',
      reason: `2 thiết bị ở 2 khu vực (${d1.lastCity} & ${d2.lastCity}) trong vòng 2 giờ`,
    };
  }

  if (sameDeviceCategory && differentIp && timeGapMs <= TWO_HOURS_MS) {
    const label = d1.deviceType === 'Desktop' ? 'máy tính' : 'điện thoại/máy tính bảng';
    return {
      risk: 'high',
      reason: `2 ${label} khác nhau dùng 2 IP khác nhau trong vòng 2 giờ`,
    };
  }

  if (sameDeviceCategory && differentIp) {
    const label = d1.deviceType === 'Desktop' ? 'máy tính' : 'điện thoại/máy tính bảng';
    return {
      risk: 'watch',
      reason: `2 ${label} khác nhau ở 2 IP khác nhau`,
    };
  }

  if (!sameDeviceCategory && differentCity) {
    return {
      risk: 'watch',
      reason: `1 máy tính + 1 di động ở 2 khu vực khác nhau (${d1.lastCity} & ${d2.lastCity})`,
    };
  }

  // 1 Desktop + 1 Mobile in same city (e.g. laptop WiFi + phone 4G) -> Normal
  return {
    risk: 'normal',
    reason: '1 máy tính + 1 di động (nhiều khả năng WiFi + 4G của cùng học sinh)',
  };
}

class AccessReportService {
  /**
   * Sends a lightweight, deduplicated access beacon to /api/track-access.
   * Never throws or blocks user flows.
   */
  async recordAccess(event: 'login' | 'heartbeat'): Promise<void> {
    if (typeof window === 'undefined') return;
    const currentUser = auth.currentUser;
    if (!currentUser) return;

    const uid = currentUser.uid;
    const now = Date.now();

    // Prevent rapid double-calls (e.g. signIn + onAuthStateChanged firing together)
    const lastMem = inMemoryLastPing.get(uid) || 0;
    if (now - lastMem < LOGIN_DEDUP_MS) {
      return;
    }

    const pingKey = `${LAST_PING_STORAGE_PREFIX}${uid}`;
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

    // Mark in-memory timestamp immediately before async fetch to block concurrent duplicate calls
    inMemoryLastPing.set(uid, now);

    try {
      const idToken = await currentUser.getIdToken();
      const hw = getClientHardwareProfile();

      const res = await fetch('/api/track-access', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          deviceId: hw.hardwareId,
          hardwareCode: hw.hardwareCode,
          hardwareSummary: hw.hardwareSummary,
          event,
        }),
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
