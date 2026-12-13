export const TYPE_META = {
  'Earthquake': { icon: '🌍', color: 'orange', badge: 'bg-orange-500/15 text-orange-300 border-orange-500/30' },
  'Building Collapse': { icon: '🏚️', color: 'amber', badge: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  'Fire': { icon: '🔥', color: 'rose', badge: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
  'Flood': { icon: '🌊', color: 'sky', badge: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  'Landslide': { icon: '⛰️', color: 'yellow', badge: 'bg-yellow-500/15 text-yellow-300 border-yellow-500/30' },
  'Road Accident': { icon: '🚗', color: 'indigo', badge: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30' },
  'Medical Emergency': { icon: '🩺', color: 'emerald', badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
};

export const VEHICLE_META = {
  fire_engine: { label: 'Fire Brigade', accent: '#f97316', bg: '#dc2626', short: 'FIRE' },
  ambulance: { label: 'Ambulance', accent: '#10b981', bg: '#f8fafc', short: 'AMB' },
  water_rescue: { label: 'Water Rescue', accent: '#06b6d4', bg: '#0284c7', short: 'BOAT' },
  rescue_unit: { label: 'Rescue 1122', accent: '#38bdf8', bg: '#2563eb', short: '1122' },
};

export const SKILLS = ['fire', 'rescue', 'water', 'medical'];

export const TOKEN_KEYS = {
  staff: 'rm_staff_token_v1',
  hospital: 'rm_hospital_token_v1',
  public: 'rm_public_token_v1',
};

export function getToken(kind) {
  try {
    return localStorage.getItem(TOKEN_KEYS[kind]) || '';
  } catch {
    return '';
  }
}

export function setToken(kind, token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEYS[kind], token);
    else localStorage.removeItem(TOKEN_KEYS[kind]);
    window.dispatchEvent(new Event('rm-auth-changed'));
  } catch { /* ignore */ }
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function resolveAuthToken(url, authMode) {
  if (authMode === 'none') return '';
  if (authMode === 'staff' || authMode === 'hospital' || authMode === 'public') {
    return getToken(authMode);
  }
  if (url.startsWith('/api/public')) return getToken('public');
  if (url.startsWith('/api/hospital')) return getToken('hospital') || getToken('staff');
  if (url.startsWith('/api/hospitals/') && !url.includes('/directory')) {
    return getToken('staff') || getToken('hospital');
  }
  if (url.startsWith('/api/reports') && !url.includes('/approve') && !url.includes('/reject') && !url.includes('/resolve')) {
    return getToken('public') || getToken('staff');
  }
  return getToken('staff');
}

export async function api(url, method = 'GET', body = null, authMode = 'auto') {
  const headers = { 'Content-Type': 'application/json' };
  const tok = resolveAuthToken(url, authMode);
  if (tok) headers['Authorization'] = `Bearer ${tok}`;
  const opt = { method, headers };
  if (body !== null) opt.body = JSON.stringify(body);
  const res = await fetch(url, opt);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    let msg = 'Request failed';
    if (typeof data.detail === 'string') msg = data.detail;
    else if (Array.isArray(data.detail)) msg = 'Please verify your form values.';
    throw new Error(msg);
  }
  return data;
}
