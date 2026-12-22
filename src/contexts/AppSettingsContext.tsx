import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import { AppSettings, appSettingsService, getCachedAppSettings } from '../services/appSettings.service';

interface AppSettingsContextType {
  settings: AppSettings;
  loading: boolean;
  updateSettings: (newSettings: Partial<AppSettings>) => Promise<void>;
}

const AppSettingsContext = createContext<AppSettingsContextType | undefined>(undefined);

export const AppSettingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Render immediately from cached settings / DEFAULT_SETTINGS for 0ms first paint
  const [settings, setSettings] = useState<AppSettings>(() => getCachedAppSettings());
  const [loading, setLoading] = useState<boolean>(false);

  useEffect(() => {
    const unsubscribe = appSettingsService.subscribeToSettings((updatedSettings) => {
      setSettings(updatedSettings);
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const updateSettings = useCallback(async (newSettings: Partial<AppSettings>) => {
    await appSettingsService.updateSettings(newSettings);
  }, []);

  const value = useMemo(
    () => ({ settings, loading, updateSettings }),
    [settings, loading, updateSettings]
  );

  return (
    <AppSettingsContext.Provider value={value}>
      {children}
    </AppSettingsContext.Provider>
  );
};

export const useAppSettings = () => {
  const context = useContext(AppSettingsContext);
  if (context === undefined) {
    throw new Error('useAppSettings must be used within an AppSettingsProvider');
  }
  return context;
};
