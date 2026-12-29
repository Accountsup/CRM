import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
import { useAuth } from './AuthContext';

export interface AdvisorUiConfig {
  [key: string]: boolean;
  show_leads: boolean;
  show_contacts: boolean;
  show_dialed: boolean;
  show_followups: boolean;
  show_account_opened: boolean;
  show_filters: boolean;
  mask_numbers: boolean;
  allow_add_lead: boolean;
  allow_whatsapp: boolean;
  allow_direct_dial: boolean;
  allow_export: boolean;
  allow_delete: boolean;
}

const DEFAULT_UI_CONFIG: AdvisorUiConfig = {
  show_leads: true,
  show_contacts: true,
  show_dialed: true,
  show_followups: true,
  show_account_opened: true,
  show_filters: true,
  mask_numbers: false,
  allow_add_lead: true,
  allow_whatsapp: true,
  allow_direct_dial: true,
  allow_export: false,
  allow_delete: false,
};

interface AdvisorUiContextValue {
  uiConfig: AdvisorUiConfig;
  refreshUiConfig: () => Promise<void>;
}

const AdvisorUiContext = createContext<AdvisorUiContextValue>({
  uiConfig: DEFAULT_UI_CONFIG,
  refreshUiConfig: async () => {},
});

export const AdvisorUiProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [uiConfig, setUiConfig] = useState<AdvisorUiConfig>(DEFAULT_UI_CONFIG);

  const refreshUiConfig = useCallback(async () => {
    if (!user) return;
    try {
      const res = await api.get('/api/settings/advisor-ui');
      setUiConfig({ ...DEFAULT_UI_CONFIG, ...(res.data || {}) });
    } catch {
      // keep defaults
    }
  }, [user?.id]);

  useEffect(() => {
    refreshUiConfig();
  }, [refreshUiConfig]);

  return (
    <AdvisorUiContext.Provider value={{ uiConfig, refreshUiConfig }}>
      {children}
    </AdvisorUiContext.Provider>
  );
};

export const useAdvisorUi = () => useContext(AdvisorUiContext);
