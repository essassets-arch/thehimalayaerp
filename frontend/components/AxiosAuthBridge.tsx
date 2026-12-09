'use client';

import { useEffect } from 'react';
import axios from 'axios';
import { useAuthStore } from '@/store/authStore';

const AXIOS_GET_CACHE_TTL_MS = 20_000;
const AXIOS_GET_CACHE_MAX = 200;
const axiosReadCache = new Map<string, { response: any; expiresAt: number }>();

const NON_CACHEABLE_URL_PARTS = [
  '/auth',
  '/notifications',
  '/location',
  '/live-map',
  '/download',
  '/export',
  '/pdf',
  '/media/',
  '/files',
  '/health',
];

function isCacheableAxiosGet(config: any): boolean {
  const method = String(config?.method || 'get').toLowerCase();
  if (method !== 'get') return false;
  if (config?.responseType && config.responseType !== 'json' && config.responseType !== 'text') return false;
  if (config?.headers?.['x-no-cache'] === '1' || config?.headers?.['x-no-cache'] === 'true') return false;
  const url = String(config?.url || '').toLowerCase();
  if (!url) return false;
  for (const part of NON_CACHEABLE_URL_PARTS) {
    if (url.includes(part)) return false;
  }
  return true;
}

function buildAxiosCacheKey(config: any): string {
  const url = String(config?.url || '');
  const params = config?.params ? JSON.stringify(config.params) : '';
  return `${url}::${params}`;
}

export function AxiosAuthBridge() {
  const accessToken = useAuthStore((state) => state.accessToken);

  useEffect(() => {
    // Clear axios read cache whenever auth token changes (user switch / logout)
    axiosReadCache.clear();

    const reqInterceptor = axios.interceptors.request.use((config) => {
      const url = String(config.url || '');
      if (accessToken && (url.startsWith('/api/') || url.startsWith('/api/backend/') || url.startsWith('http'))) {
        config.headers.Authorization = `Bearer ${accessToken}`;
      }

      const method = String(config.method || 'get').toLowerCase();
      if (method !== 'get' && method !== 'head' && method !== 'options') {
        axiosReadCache.clear();
        return config;
      }

      if (isCacheableAxiosGet(config)) {
        const key = buildAxiosCacheKey(config);
        const cached = axiosReadCache.get(key);
        if (cached && cached.expiresAt > Date.now()) {
          config.adapter = () => Promise.resolve({ ...cached.response, config });
        } else if (cached) {
          axiosReadCache.delete(key);
        }
      }

      return config;
    });

    const resInterceptor = axios.interceptors.response.use((response) => {
      const config = response?.config;
      if (config && response.status >= 200 && response.status < 300 && isCacheableAxiosGet(config)) {
        const key = buildAxiosCacheKey(config);
        if (axiosReadCache.size >= AXIOS_GET_CACHE_MAX) {
          const oldestKey = axiosReadCache.keys().next().value;
          if (oldestKey) axiosReadCache.delete(oldestKey);
        }
        axiosReadCache.set(key, {
          response: {
            data: response.data,
            status: response.status,
            statusText: response.statusText,
            headers: response.headers,
          },
          expiresAt: Date.now() + AXIOS_GET_CACHE_TTL_MS,
        });
      }
      return response;
    });

    return () => {
      axios.interceptors.request.eject(reqInterceptor);
      axios.interceptors.response.eject(resInterceptor);
    };
  }, [accessToken]);

  return null;
}


