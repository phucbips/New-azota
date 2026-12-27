// src/config/firebase.ts
import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { initializeFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';

const isProductionVercelHost =
  typeof window !== 'undefined' && window.location.hostname === 'azota.vercel.app';

const firebaseConfig = {
  apiKey: "AIzaSyBLeBmdJ85IhfeJ7sGBHOlSjUmYJ6V_YIY",
  authDomain:
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ||
    (isProductionVercelHost ? "azota.vercel.app" : "thpt-chi-linh.firebaseapp.com"),
  projectId: "thpt-chi-linh",
  storageBucket: "thpt-chi-linh.firebasestorage.app",
  messagingSenderId: "59436766218",
  appId: "1:59436766218:web:8621e33cc12f6129e6fbf3",
  measurementId: "G-442TZLSK9J"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Initialize Firebase Authentication and get a reference to the service
export const auth = getAuth(app);

// Initialize Cloud Firestore with auto-detected long polling so iOS Safari / iPhone in-app browsers never hang
export const db = initializeFirestore(app, {
  experimentalAutoDetectLongPolling: true,
});

// Initialize Cloud Storage
export const storage = getStorage(app);

export default app;
