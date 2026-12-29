import { api } from '../services/api';

const blobUrlCache = new Map<string, string>();

/** Fetch a protected recording/chat attachment with Authorization header (never puts JWT in URL). */
export async function fetchAuthBlobUrl(apiPath: string): Promise<string> {
  const cached = blobUrlCache.get(apiPath);
  if (cached) return cached;
  const res = await api.get(apiPath, { responseType: 'blob' });
  const url = URL.createObjectURL(res.data);
  blobUrlCache.set(apiPath, url);
  return url;
}

/** Trigger an authenticated browser file download without putting JWT in the URL. */
export async function downloadAuthFile(apiPath: string, filename: string): Promise<void> {
  const res = await api.get(apiPath, { responseType: 'blob' });
  const url = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
