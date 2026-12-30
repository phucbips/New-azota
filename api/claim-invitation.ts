import { VercelRequest, VercelResponse } from '@vercel/node';
import admin from 'firebase-admin';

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
      console.error('Firebase Admin init error in claim-invitation:', e);
    }
  }
};

/**
 * Server-side migration for pre-created (invitation) user docs matching the authenticated user's email.
 * Solves Firestore client rule restriction that forbids students from self-creating/updating `enrolledCourses`.
 * Also heals already-duplicated accounts (e.g. an existing Firebase Auth user + an orphaned invitation doc
 * with the same email) by merging `enrolledCourses`, reassigning `orders.userId`, and deleting the temp doc.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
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

  let decoded: admin.auth.DecodedIdToken;
  try {
    decoded = await admin.auth().verifyIdToken(idToken);
  } catch {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const uid = decoded.uid;
  const email = (decoded.email || '').trim().toLowerCase();
  if (!email) {
    return res.status(200).json({ merged: false });
  }

  const db = admin.firestore();
  const usersCol = db.collection('users');
  const ordersCol = db.collection('orders');

  try {
    const emailMatches = await usersCol.where('email', '==', email).get();
    const duplicateDocs = emailMatches.docs.filter((d) => d.id !== uid);

    if (duplicateDocs.length === 0) {
      return res.status(200).json({ merged: false });
    }

    const realUserRef = usersCol.doc(uid);
    const realUserSnap = await realUserRef.get();
    const realData = realUserSnap.exists ? realUserSnap.data() || {} : {};

    const mergedCourses = new Set<string>(
      Array.isArray(realData.enrolledCourses) ? realData.enrolledCourses : []
    );
    let inheritedRole = realData.role || 'student';
    let inheritedGrade = realData.grade ?? null;
    let earliestJoinedAt = realData.joinedAt || admin.firestore.Timestamp.now();

    for (const dup of duplicateDocs) {
      const d = dup.data() || {};
      if (Array.isArray(d.enrolledCourses)) {
        d.enrolledCourses.forEach((cid: string) => {
          if (cid) mergedCourses.add(cid);
        });
      }
      if (inheritedRole === 'student' && d.role && d.role !== 'student') {
        inheritedRole = d.role;
      }
      if (!inheritedGrade && d.grade) {
        inheritedGrade = d.grade;
      }
      if (d.joinedAt && typeof d.joinedAt.toMillis === 'function') {
        if (
          typeof earliestJoinedAt?.toMillis !== 'function' ||
          d.joinedAt.toMillis() < earliestJoinedAt.toMillis()
        ) {
          earliestJoinedAt = d.joinedAt;
        }
      }
    }

    const mergedUserPayload: Record<string, any> = {
      uid,
      email,
      displayName:
        realData.displayName || decoded.name || email.split('@')[0] || 'User',
      photoURL:
        realData.photoURL ||
        decoded.picture ||
        `https://ui-avatars.com/api/?name=${encodeURIComponent(email[0] || 'U')}&background=4f46e5&color=fff&size=200`,
      role: inheritedRole,
      grade: inheritedGrade,
      enrolledCourses: Array.from(mergedCourses),
      joinedAt: earliestJoinedAt,
      lastLoginAt: admin.firestore.Timestamp.now(),
    };

    const batch = db.batch();
    batch.set(realUserRef, mergedUserPayload, { merge: true });

    // Reassign orders from temporary invitation UID(s) to the real Firebase UID & remove duplicate docs
    for (const dup of duplicateDocs) {
      const dupOrders = await ordersCol.where('userId', '==', dup.id).get();
      dupOrders.docs.forEach((orderDoc) => {
        batch.update(orderDoc.ref, {
          userId: uid,
          userName: mergedUserPayload.displayName,
        });
      });
      batch.delete(dup.ref);
    }

    await batch.commit();

    return res.status(200).json({
      merged: true,
      mergedCount: duplicateDocs.length,
      enrolledCoursesCount: mergedCourses.size,
    });
  } catch (error) {
    console.error('Error claiming invitation user doc:', error);
    return res.status(500).json({ error: 'Failed to claim invitation' });
  }
}
