import axios from 'axios';

// Call the backend directly on port 4000 (same host the UI was opened from).
// Override with VITE_API_URL (e.g. VITE_API_URL=http://10.0.0.5:4000/api).
const baseURL =
  import.meta.env.VITE_API_URL || `${window.location.protocol}//${window.location.hostname}:4000/api`;

const API = axios.create({
  baseURL,
  headers: { 'Content-Type': 'application/json' },
});

// Attach the E2 login token to every request
API.interceptors.request.use((config) => {
  try {
    const user = JSON.parse(localStorage.getItem('wms_user') || 'null');
    if (user?.token && !config.headers.Authorization) config.headers.Authorization = `Bearer ${user.token}`;
  } catch {
    /* no stored session */
  }
  return config;
});

// An expired or invalid token logs the user out (except on the login call itself)
API.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401 && !err.config?.url?.includes('/auth/login')) {
      window.dispatchEvent(new Event('wms:session-expired'));
    }
    return Promise.reject(err);
  }
);

// Unique key per stock request, so a retry or double-click is applied once (E2 idempotency)
export const newIdempotencyKey = () =>
  (window.crypto?.randomUUID ? window.crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(16).slice(2)}`);

export default API;
