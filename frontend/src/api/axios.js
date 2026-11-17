import axios from 'axios';

// Call the backend directly on port 4000 (same host the UI was opened from)
// instead of relying on Vite's dev proxy. Works for localhost and for other
// devices on the LAN, since the backend binds 0.0.0.0 with CORS enabled.
// Override with VITE_API_URL (e.g. VITE_API_URL=http://10.0.0.5:4000/api).
const baseURL =
  import.meta.env.VITE_API_URL || `${window.location.protocol}//${window.location.hostname}:4000/api`;

const API = axios.create({
  baseURL,
  headers: { 'Content-Type': 'application/json' },
});

export default API;
