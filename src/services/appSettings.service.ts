import { doc, getDoc, setDoc, onSnapshot } from 'firebase/firestore';
import { db } from '../config/firebase';

export interface AppSettings {
  contact: {
    hotline: string;
    email: string;
    zaloUrl: string;
    facebookUrl: string;
  };
  integrations: {
    payosClientId: string;
    payosApiKey: string;
    payosChecksumKey: string;
  };
  features: {
    enableRegistration: boolean;
    maintenanceMode: boolean;
  };
  homepage: {
    heroTitle: string;
    heroSubtitle: string;
    heroBackgroundUrl?: string;
    stats: { label: string; value: string }[];
    showHero: boolean;
    showCourses: boolean;
    showStats: boolean;
    showAbout: boolean;
    showTestimonials: boolean;
  };
}

export const DEFAULT_SETTINGS: AppSettings = {
  contact: {
    hotline: '1900 xxxx',
    email: 'support@example.com',
    zaloUrl: 'https://zalo.me/xxxx',
    facebookUrl: 'https://facebook.com/xxxx',
  },
  integrations: {
    payosClientId: '',
    payosApiKey: '',
    payosChecksumKey: '',
  },
  features: {
    enableRegistration: true,
    maintenanceMode: false,
  },
  homepage: {
    heroTitle: 'Học Tập Không Giới Hạn',
    heroSubtitle: 'Khám phá hàng ngàn khóa học chất lượng từ các chuyên gia hàng đầu. Nâng cao kỹ năng của bạn ngay hôm nay.',
    heroBackgroundUrl: '',
    stats: [
        { label: "Học Viên", value: "10,000+" },
        { label: "Khóa Học", value: "500+" },
        { label: "Giảng Viên", value: "150+" },
        { label: "Hoàn Thành", value: "98%" }
    ],
    showHero: true,
    showCourses: true,
    showStats: true,
    showAbout: true,
    showTestimonials: true,
  },
};

const SETTINGS_DOC_ID = 'general';
const SETTINGS_COLLECTION = 'app_settings';
const SETTINGS_CACHE_KEY = 'azota_app_settings_cache_v1';

export function getCachedAppSettings(): AppSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const raw = localStorage.getItem(SETTINGS_CACHE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      contact: { ...DEFAULT_SETTINGS.contact, ...(parsed?.contact || {}) },
      features: { ...DEFAULT_SETTINGS.features, ...(parsed?.features || {}) },
      homepage: { ...DEFAULT_SETTINGS.homepage, ...(parsed?.homepage || {}) },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function saveCachedAppSettings(settings: AppSettings): void {
  if (typeof window === 'undefined') return;
  try {
    // Never cache sensitive integration keys in localStorage
    const safeCopy: AppSettings = {
      ...settings,
      integrations: { payosClientId: '', payosApiKey: '', payosChecksumKey: '' },
    };
    localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(safeCopy));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

class AppSettingsService {
  /**
   * Fetch current app settings. Creates default settings if they don't exist.
   */
  async getSettings(): Promise<AppSettings> {
    try {
      const docRef = doc(db, SETTINGS_COLLECTION, SETTINGS_DOC_ID);
      const docSnap = await getDoc(docRef);

      if (docSnap.exists()) {
        return { ...DEFAULT_SETTINGS, ...docSnap.data() } as AppSettings;
      } else {
        await this.updateSettings(DEFAULT_SETTINGS);
        return DEFAULT_SETTINGS;
      }
    } catch (error) {
      console.error('Error fetching app settings:', error);
      return DEFAULT_SETTINGS;
    }
  }

  /**
   * Update app settings completely or partially
   */
  async updateSettings(settings: Partial<AppSettings>): Promise<void> {
    try {
      const docRef = doc(db, SETTINGS_COLLECTION, SETTINGS_DOC_ID);
      await setDoc(docRef, settings, { merge: true });
    } catch (error) {
      console.error('Error updating app settings:', error);
      throw error;
    }
  }

  /**
   * Subscribe to real-time app settings updates
   */
  subscribeToSettings(callback: (settings: AppSettings) => void): () => void {
    const docRef = doc(db, SETTINGS_COLLECTION, SETTINGS_DOC_ID);

    return onSnapshot(
      docRef,
      (docSnap) => {
        if (docSnap.exists()) {
          const next = { ...DEFAULT_SETTINGS, ...docSnap.data() } as AppSettings;
          saveCachedAppSettings(next);
          callback(next);
        } else {
          saveCachedAppSettings(DEFAULT_SETTINGS);
          callback(DEFAULT_SETTINGS);
        }
      },
      (error) => {
        console.error('Error subscribing to app settings:', error);
        callback(getCachedAppSettings());
      }
    );
  }
}

export const appSettingsService = new AppSettingsService();
