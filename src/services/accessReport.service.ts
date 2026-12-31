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
  deviceModel?: string;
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

function getIosVersionLabel(): string {
  if (typeof navigator === 'undefined') return '';
  const match = (navigator.userAgent || '').match(/OS\s+(\d+)[._](\d+)/i);
  return match ? `iOS ${match[1]}.${match[2]}` : '';
}

function inferAppleDeviceModel(shortSide: number, longSide: number, includeIosVer = false): string {
  // Only return a specific model name when the screen size uniquely identifies that device
  const uniqueMap: Record<string, string> = {
    '402x874': 'iPhone 16 Pro',
    '440x956': 'iPhone 16 Pro Max',
    '744x1133': 'iPad mini',
    '834x1194': 'iPad Pro 11"',
    '1024x1366': 'iPad Pro 12.9"',
  };
  const resKey = `${shortSide}x${longSide}`;
  const iosVer = includeIosVer ? getIosVersionLabel() : '';
  if (uniqueMap[resKey]) {
    return iosVer ? `${uniqueMap[resKey]} (${iosVer})` : uniqueMap[resKey];
  }
  const base = shortSide >= 700 ? 'iPad' : 'iPhone';
  return iosVer ? `${base} (${iosVer})` : base;
}

/**
 * Fallback display helper: formats clean iPhone/iPad label for stored iOS records
 * (and simplifies any earlier multi-model slash guesses into a crisp label).
 */
export function resolveDeviceDisplayModel(dev: AccessDeviceEntry): string | undefined {
  if (dev.deviceModel && !dev.deviceModel.includes(' / ')) return dev.deviceModel;
  if ((dev.os || '').toLowerCase() === 'ios' && dev.hardwareSummary) {
    const match = dev.hardwareSummary.match(/(\d{3,4})\s*[×x]\s*(\d{3,4})/);
    if (match) {
      const a = parseInt(match[1], 10);
      const b = parseInt(match[2], 10);
      if (a > 0 && b > 0) {
        return inferAppleDeviceModel(Math.min(a, b), Math.max(a, b), false);
      }
    }
    return 'iPhone';
  }
  return dev.deviceModel;
}

export interface ClientHardwareProfile {
  hardwareId: string;
  hardwareCode: string;
  hardwareSummary: string;
  deviceModel?: string;
}

let cachedHardwareProfile: ClientHardwareProfile | null = null;

/**
 * Generates a deterministic hardware signature that stays stable across Incognito tabs,
 * cleared cookies, and WiFi/4G IP switches on the same physical device, plus rich device specs.
 */
export async function getClientHardwareProfile(): Promise<ClientHardwareProfile> {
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

  // Keep rawSignature 100% compatible with existing hardware hashes
  const rawSignature = [
    osFamily,
    `${longSide}x${shortSide}@${dpr}`,
    osFamily === 'iOS' ? 'ios' : `c${cores}`,
    osFamily === 'iOS' ? 'ios' : `m${mem}`,
    tz,
    gpu.toLowerCase(),
  ].join('|');

  const hashHex = fnv1aHashHex(rawSignature);
  const shortCode = hashHex.slice(0, 6);
  const prefix = isMobileLike ? 'MB' : 'PC';
  const hardwareId = `${prefix}-${shortCode}`;

  // Clean GPU display (strip trailing PCI hex id like "(0x00003EA0")
  const displayGpu = gpu.replace(/\s*\(0x[0-9a-f]+.*$/i, '').trim();

  // Rich device model detection (Client Hints on Chromium/Android/Windows + iPhone screen table)
  let deviceModel = '';
  if (osFamily === 'iOS') {
    deviceModel = inferAppleDeviceModel(shortSide, longSide, true);
  } else if (typeof navigator !== 'undefined' && (navigator as any).userAgentData?.getHighEntropyValues) {
    try {
      const hints = await (navigator as any).userAgentData.getHighEntropyValues([
        'model',
        'platformVersion',
        'architecture',
        'bitness',
      ]);
      if (hints?.model && typeof hints.model === 'string' && hints.model.trim()) {
        deviceModel = hints.model.trim();
      } else if (osFamily === 'Windows' && hints?.platformVersion) {
        const major = parseInt(String(hints.platformVersion).split('.')[0] || '0', 10);
        const winLabel = major >= 13 ? 'Windows 11' : major > 0 ? 'Windows 10' : 'Windows';
        const arch = hints.bitness ? ` (${hints.bitness}-bit)` : '';
        deviceModel = `${winLabel}${arch}`;
      } else if (osFamily === 'macOS' && hints?.architecture) {
        deviceModel =
          hints.architecture === 'arm' ? 'Mac (Apple Silicon)' : `Mac (${hints.architecture})`;
      }
    } catch {
      // Ignore if browser blocks high-entropy client hints
    }
  }

  const summaryParts: string[] = [];
  if (longSide > 0 && shortSide > 0) summaryParts.push(`${longSide}×${shortSide}`);
  if (cores > 0) summaryParts.push(`${cores} nhân`);
  if (mem > 0) summaryParts.push(`${mem}GB RAM`);
  if (displayGpu) summaryParts.push(displayGpu);

  cachedHardwareProfile = {
    hardwareId,
    hardwareCode: `#${shortCode}`,
    hardwareSummary: summaryParts.join(' · ') || osFamily,
    ...(deviceModel ? { deviceModel } : {}),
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

      // 4. Identical hardwareSummary + at least 1 overlapping IP (e.g. iOS hash changed once after formula update)
      const sA = existing.hardwareSummary || '';
      const sB = dev.hardwareSummary || '';
      if (sA && sB && sA === sB && hasOverlappingIp) return true;

      // 5. One-time merge for ANY pre-fix truncated GPU summary (Intel(R, Adreno (TM, Radeon (TM, NVIDIA(R, or unclosed '(')
      const hasTruncatedGpu = (s: string) => /\((?:R|TM)\b/i.test(s) || (s.includes('(') && !s.includes(')'));
      if ((hasTruncatedGpu(sA) || hasTruncatedGpu(sB)) && sA && sB) {
        const prefixA = sA.split(' · ').slice(0, 2).join(' · ');
        const prefixB = sB.split(' · ').slice(0, 2).join(' · ');
        if (prefixA && prefixA === prefixB) return true;
      }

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

      // Prefer the stable hardware ID & clean non-truncated metadata over legacy records
      const isTruncated = (s?: string) =>
        Boolean(s && (/\((?:R|TM)\b/i.test(s) || (s.includes('(') && !s.includes(')'))));
      const preferDev =
        (devStable && !existingStable) ||
        Boolean(isTruncated(existing.hardwareSummary) && !isTruncated(dev.hardwareSummary));
      const primaryMeta = preferDev ? dev : existing;
      const cleanSummary =
        !isTruncated(dev.hardwareSummary) && dev.hardwareSummary
          ? dev.hardwareSummary
          : existing.hardwareSummary || dev.hardwareSummary;

      mergedList[matchIndex] = {
        ...newer,
        deviceId: primaryMeta.deviceId,
        hardwareCode: primaryMeta.hardwareCode || dev.hardwareCode || existing.hardwareCode,
        hardwareSummary: cleanSummary,
        deviceModel: dev.deviceModel || existing.deviceModel,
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
      const hw = await getClientHardwareProfile();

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
          deviceModel: hw.deviceModel,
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

  async removeDeviceFromReport(uid: string, deviceId: string): Promise<void> {
    const currentUser = auth.currentUser;
    if (!currentUser) throw new Error('Chưa đăng nhập');
    const idToken = await currentUser.getIdToken();
    const res = await fetch('/api/track-access', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ uid, deviceId }),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || 'Không thể xóa thiết bị khỏi báo cáo');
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
