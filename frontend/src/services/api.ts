import axios from 'axios';

// Automatically use the current host's IP/hostname on port 8000, or override via localStorage / env
export function getApiBaseUrl(): string {
  const saved = localStorage.getItem('aman_crm_api_url');
  if (saved) return saved;
  if (import.meta.env.VITE_API_URL) return import.meta.env.VITE_API_URL;
  const host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1' || host.startsWith('192.168.') || host.startsWith('10.')) {
    return `http://${host}:8000`;
  }
  return 'https://aman-crm-backend-production.up.railway.app';
}

export const api = axios.create({
  baseURL: getApiBaseUrl(),
});

api.interceptors.request.use((config) => {
  config.baseURL = getApiBaseUrl();
  const token = localStorage.getItem('aman_crm_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      localStorage.removeItem('aman_crm_token');
      localStorage.removeItem('aman_crm_user');
    }
    return Promise.reject(err);
  }
);
