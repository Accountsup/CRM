import axios from 'axios';

// Automatically use the current host's IP/hostname on port 8000, or override via localStorage / env
export function getApiBaseUrl(): string {
  const saved = localStorage.getItem('aman_crm_api_url');
  if (saved) return saved;
  if (import.meta.env.VITE_API_URL) return import.meta.env.VITE_API_URL;
  return `http://${window.location.hostname}:8000`;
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
