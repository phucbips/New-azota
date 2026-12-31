import { VercelRequest, VercelResponse } from '@vercel/node';
import admin from 'firebase-admin';
import { UAParser } from 'ua-parser-js';

const initAdmin = () => {
  if (!admin.apps?.length) {
    try {
      if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
        const serviceAccountStr = process.env.FIREBASE_SERVICE_ACCOUNT_KEY.trim();
        const parsedStr = serviceAccountStr.replace(/\\\\n/g, '\\n');
        const serviceAccount = JSON.parse(parsedStr);
        admin.initializeApp({
          credential: admin.credential.cert(serviceAccount),
        });
      } else if (
        process.env.FIREBASE_PROJECT_ID &&
        process.env.FIREBASE_CLIENT_EMAIL &&
        process.env.FIREBASE_PRIVATE_KEY
      ) {
        admin.initializeApp({
          credential: admin.credential.cert({
            projectId: process.env.FIREBASE_PROJECT_ID,
            clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
            privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\\\n/g, '\\n'),
          }),
        });
      }
    } catch (e) {
      console.error('Firebase Admin init error in track-access:', e);
    }
  }
};

const MAX_RECENT_IPS = 20;
const MAX_RECENT_DEVICES = 10;
const MAX_IPS_PER_DEVICE = 5;

interface AccessIpEntry {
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

interface AccessDeviceEntry {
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

function extractClientIp(req: VercelRequest): string {
  const candidates = [
    req.headers['x-vercel-forwarded-for'],
    req.headers['x-forwarded-for'],
    req.headers['x-real-ip'],
  ];

  for (const raw of candidates) {
    if (!raw) continue;
    const str = Array.isArray(raw) ? raw[0] : raw;
    const first = str.split(',')[0]?.trim();
    if (first) return first;
  }

  return req.socket?.remoteAddress || 'unknown';
}

function decodeHeaderValue(raw: string | string[] | undefined): string | undefined {
  if (!raw) return undefined;
  const val = Array.isArray(raw) ? raw[0] : raw;
  const trimmed = val?.trim();
  if (!trimmed) return undefined;
  try {
    return decodeURIComponent(trimmed);
  } catch {
    return trimmed;
  }
}

const SUPER_ADMIN_EMAILS = ['thanhphucn06@gmail.com', 'thanhphucn4u@gmail.com'];

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST' && req.method !== 'DELETE') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  initAdmin();
  if (!admin.apps?.length) {
    return res.status(503).json({ error: 'Firebase Admin not configured' });
  }

  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing Authorization token' });
  }

  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    return res.status(401).json({ error: 'Invalid Authorization token' });
  }

  let decodedToken: admin.auth.DecodedIdToken;
  try {
    decodedToken = await admin.auth().verifyIdToken(idToken);
  } catch {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const db = admin.firestore();

  // Admin-only DELETE: remove a specific device (e.g. Admin's own test PC) and its exclusive IP entries from a student's report
  if (req.method === 'DELETE') {
    const callerEmail = (decodedToken.email || '').toLowerCase();
    let isCallerAdmin = SUPER_ADMIN_EMAILS.includes(callerEmail);
    if (!isCallerAdmin) {
      const callerSnap = await db.collection('users').doc(decodedToken.uid).get();
      if (callerSnap.exists && callerSnap.data()?.role === 'admin') {
        isCallerAdmin = true;
      }
    }
    if (!isCallerAdmin) {
      return res.status(403).json({ error: 'Admin permission required' });
    }

    const body = typeof req.body === 'object' && req.body !== null ? req.body : {};
    const targetUid = typeof body.uid === 'string' ? body.uid.trim() : '';
    const targetDeviceIds: string[] = Array.isArray(body.deviceIds)
      ? body.deviceIds.filter((x: unknown): x is string => typeof x === 'string' && x.trim().length > 0)
      : typeof body.deviceId === 'string' && body.deviceId.trim()
        ? [body.deviceId.trim()]
        : [];

    if (!targetUid || targetDeviceIds.length === 0) {
      return res.status(400).json({ error: 'Missing uid or deviceId' });
    }

    const removeSet = new Set(targetDeviceIds);
    const targetRef = db.collection('user_access_reports').doc(targetUid);

    try {
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(targetRef);
        if (!snap.exists) return;
        const data = snap.data() || {};
        const prevDevices: AccessDeviceEntry[] = Array.isArray(data.recentDevices)
          ? data.recentDevices
          : [];
        const prevIps: AccessIpEntry[] = Array.isArray(data.recentIps) ? data.recentIps : [];

        const nextDevices = prevDevices.filter((d) => !removeSet.has(d.deviceId));
        const remainingIpsOnOtherDevices = new Set<string>();
        nextDevices.forEach((d) => {
          if (d.lastIp) remainingIpsOnOtherDevices.add(d.lastIp);
          if (Array.isArray(d.ipsSeen)) d.ipsSeen.forEach((ip) => remainingIpsOnOtherDevices.add(ip));
        });

        const nextIps = prevIps.filter(
          (entry) => !removeSet.has(entry.deviceId) || remainingIpsOnOtherDevices.has(entry.ip)
        );

        const latestDev = nextDevices[0];
        const latestIp = nextIps[0];

        tx.update(targetRef, {
          recentDevices: nextDevices,
          recentIps: nextIps,
          lastDeviceId: latestDev?.deviceId || '',
          lastHardwareCode: latestDev?.hardwareCode || '',
          lastDeviceLabel: latestDev?.deviceLabel || '',
          lastIp: latestIp?.ip || latestDev?.lastIp || '',
          lastCity: latestIp?.city || latestDev?.lastCity || '',
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      });

      return res.status(200).json({ ok: true });
    } catch (err) {
      console.error('Error removing device from access report:', err);
      return res.status(500).json({ error: 'Failed to remove device' });
    }
  }

  const uid = decodedToken.uid;
  const body = typeof req.body === 'object' && req.body !== null ? req.body : {};
  const deviceId =
    typeof body.deviceId === 'string' && body.deviceId.trim().length > 0
      ? body.deviceId.trim().slice(0, 64)
      : 'unknown_device';
  const hardwareCode =
    typeof body.hardwareCode === 'string' && body.hardwareCode.trim().length > 0
      ? body.hardwareCode.trim().slice(0, 24)
      : undefined;
  const hardwareSummary =
    typeof body.hardwareSummary === 'string' && body.hardwareSummary.trim().length > 0
      ? body.hardwareSummary.trim().slice(0, 120)
      : undefined;
  const clientDeviceModel =
    typeof body.deviceModel === 'string' && body.deviceModel.trim().length > 0
      ? body.deviceModel.trim().slice(0, 80)
      : undefined;

  const ip = extractClientIp(req);
  const city = decodeHeaderValue(req.headers['x-vercel-ip-city']);
  const country = decodeHeaderValue(req.headers['x-vercel-ip-country']);
  const uaString = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';

  const parser = new UAParser(uaString);
  const osName = parser.getOS().name || 'Khác';
  const osVersion = parser.getOS().version || '';
  const browserName = parser.getBrowser().name || 'Khác';
  const parsedDevice = parser.getDevice();
  const rawDeviceType = parsedDevice.type;
  const deviceType =
    rawDeviceType === 'mobile'
      ? 'Mobile'
      : rawDeviceType === 'tablet'
        ? 'Tablet'
        : 'Desktop';
  const uaVendorModel = [parsedDevice.vendor, parsedDevice.model].filter(Boolean).join(' ').trim();
  const deviceModel =
    clientDeviceModel ||
    (uaVendorModel && uaVendorModel.toLowerCase() !== 'apple iphone'
      ? uaVendorModel
      : osVersion
        ? `${osName} ${osVersion}`
        : undefined);
  const deviceLabel = `${osName} · ${browserName} (${deviceType})`;

  const now = Date.now();
  const reportRef = db.collection('user_access_reports').doc(uid);
  const userRef = db.collection('users').doc(uid);

  try {
    const userSnap = await userRef.get();
    const userData = userSnap.exists ? userSnap.data() || {} : {};

    await db.runTransaction(async (tx) => {
      const reportSnap = await tx.get(reportRef);
      const existing = reportSnap.exists ? reportSnap.data() || {} : {};

      // Server-side 8-second deduplication for identical deviceId + ip
      if (
        existing.lastDeviceId === deviceId &&
        existing.lastIp === ip &&
        now - (Number(existing.lastSeenAt) || 0) < 8000
      ) {
        return;
      }

      const recentIps: AccessIpEntry[] = Array.isArray(existing.recentIps)
        ? [...existing.recentIps]
        : [];
      const recentDevices: AccessDeviceEntry[] = Array.isArray(existing.recentDevices)
        ? [...existing.recentDevices]
        : [];

      // Update or add IP entry
      const ipIdx = recentIps.findIndex((entry) => entry.ip === ip);
      if (ipIdx >= 0) {
        recentIps[ipIdx] = {
          ...recentIps[ipIdx],
          ...(city ? { city } : {}),
          ...(country ? { country } : {}),
          ...(hardwareCode ? { hardwareCode } : {}),
          deviceLabel,
          deviceId,
          lastSeenAt: now,
          hitCount: (Number(recentIps[ipIdx].hitCount) || 1) + 1,
        };
      } else {
        recentIps.push({
          ip,
          ...(city ? { city } : {}),
          ...(country ? { country } : {}),
          ...(hardwareCode ? { hardwareCode } : {}),
          deviceLabel,
          deviceId,
          firstSeenAt: now,
          lastSeenAt: now,
          hitCount: 1,
        });
      }

      const trimmedIps = recentIps
        .sort((a, b) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0))
        .slice(0, MAX_RECENT_IPS);

      // Update or add hardware device entry
      const devIdx = recentDevices.findIndex((entry) => entry.deviceId === deviceId);
      if (devIdx >= 0) {
        const prevIpsSeen = Array.isArray(recentDevices[devIdx].ipsSeen)
          ? recentDevices[devIdx].ipsSeen!
          : recentDevices[devIdx].lastIp
            ? [recentDevices[devIdx].lastIp]
            : [];
        const mergedIpsSeen = [ip, ...prevIpsSeen.filter((x) => x !== ip)].slice(
          0,
          MAX_IPS_PER_DEVICE
        );

        recentDevices[devIdx] = {
          ...recentDevices[devIdx],
          ...(hardwareCode ? { hardwareCode } : {}),
          ...(hardwareSummary ? { hardwareSummary } : {}),
          ...(deviceModel ? { deviceModel } : {}),
          deviceLabel,
          os: osName,
          browser: browserName,
          deviceType,
          lastIp: ip,
          ...(city ? { lastCity: city } : {}),
          ipsSeen: mergedIpsSeen,
          lastSeenAt: now,
          hitCount: (Number(recentDevices[devIdx].hitCount) || 1) + 1,
        };
      } else {
        recentDevices.push({
          deviceId,
          ...(hardwareCode ? { hardwareCode } : {}),
          ...(hardwareSummary ? { hardwareSummary } : {}),
          ...(deviceModel ? { deviceModel } : {}),
          deviceLabel,
          os: osName,
          browser: browserName,
          deviceType,
          lastIp: ip,
          ...(city ? { lastCity: city } : {}),
          ipsSeen: [ip],
          firstSeenAt: now,
          lastSeenAt: now,
          hitCount: 1,
        });
      }

      const trimmedDevices = recentDevices
        .sort((a, b) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0))
        .slice(0, MAX_RECENT_DEVICES);

      const previousDeviceId = existing.lastDeviceId || null;
      const isLegacyToHardwareUpgrade =
        Boolean(previousDeviceId) &&
        !/^(PC|MB)-[0-9A-F]{6}$/.test(previousDeviceId) &&
        /^(PC|MB)-[0-9A-F]{6}$/.test(deviceId) &&
        existing.lastIp === ip;
      const isNewMachineSwitch =
        Boolean(previousDeviceId) &&
        previousDeviceId !== deviceId &&
        !isLegacyToHardwareUpgrade;

      tx.set(
        reportRef,
        {
          uid,
          email: (userData.email || decodedToken.email || '').toLowerCase(),
          displayName: userData.displayName || decodedToken.name || '',
          role: userData.role || 'student',
          lastIp: ip,
          ...(city ? { lastCity: city } : {}),
          ...(country ? { lastCountry: country } : {}),
          lastDeviceId: deviceId,
          ...(hardwareCode ? { lastHardwareCode: hardwareCode } : {}),
          lastDeviceLabel: deviceLabel,
          lastSeenAt: now,
          recentIps: trimmedIps,
          recentDevices: trimmedDevices,
          totalEvents: (Number(existing.totalEvents) || 0) + 1,
          sessionSwitchCount:
            (Number(existing.sessionSwitchCount) || 0) + (isNewMachineSwitch ? 1 : 0),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    });

    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error('Error recording user access report:', error);
    return res.status(500).json({ error: 'Failed to record access report' });
  }
}
