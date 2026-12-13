import L from 'leaflet';

const OSRM_BASE = 'https://router.project-osrm.org/route/v1/driving';
const CACHE_STORAGE_KEY = 'rescuemind_osrm_edges_v5';

let _edgeCache = {};
const _inFlight = {};

try {
  _edgeCache = JSON.parse(localStorage.getItem(CACHE_STORAGE_KEY) || localStorage.getItem('rescuemind_osrm_edges_v4') || '{}');
} catch {
  _edgeCache = {};
}

function _saveCache() {
  try {
    localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(_edgeCache));
  } catch { /* ignore quota */ }
}

function _edgeKey(lat1, lon1, lat2, lon2) {
  return `${lat1.toFixed(4)},${lon1.toFixed(4)}->${lat2.toFixed(4)},${lon2.toFixed(4)}`;
}

// Concurrency-limited queue so public OSRM server responds quickly without hitting 429 rate limits
const _queue = [];
let _activeRequests = 0;
const MAX_CONCURRENT = 4;

function _enqueueOsrm(fn) {
  return new Promise((resolve, reject) => {
    _queue.push({ fn, resolve, reject });
    _drainQueue();
  });
}

function _drainQueue() {
  while (_activeRequests < MAX_CONCURRENT && _queue.length > 0) {
    const job = _queue.shift();
    _activeRequests++;
    Promise.resolve()
      .then(job.fn)
      .then(job.resolve, job.reject)
      .finally(() => {
        setTimeout(() => {
          _activeRequests--;
          _drainQueue();
        }, 35);
      });
  }
}

async function _fetchOsrmWithRetry(lat1, lon1, lat2, lon2, retries = 1) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const url = `${OSRM_BASE}/${lon1},${lat1};${lon2},${lat2}?overview=full&geometries=geojson`;
      const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
      if (!res.ok) throw new Error('OSRM HTTP ' + res.status);
      const data = await res.json();
      if (data.code !== 'Ok' || !data.routes?.length) throw new Error('No OSRM route');
      const pts = data.routes[0].geometry.coordinates.map(([lon, lat]) => [lat, lon]);
      if (pts.length >= 2) return pts;
    } catch {
      if (attempt < retries) {
        await new Promise(r => setTimeout(r, 250 * (attempt + 1)));
      }
    }
  }
  return null;
}

/**
 * Immediate synchronous lookup for cached street geometry (falls back to clean straight segment).
 * Allows drawing vast road networks instantaneously while OSRM progressively upgrades uncached roads.
 */
export function getCachedSegmentRoadGeometry(lat1, lon1, lat2, lon2) {
  const key = _edgeKey(lat1, lon1, lat2, lon2);
  if (_edgeCache[key]) return _edgeCache[key];
  const revKey = _edgeKey(lat2, lon2, lat1, lon1);
  if (_edgeCache[revKey]) {
    const rev = [..._edgeCache[revKey]].reverse();
    _edgeCache[key] = rev;
    return rev;
  }
  return [[lat1, lon1], [lat2, lon2]];
}

export async function getSegmentRoadGeometry(lat1, lon1, lat2, lon2) {
  const key = _edgeKey(lat1, lon1, lat2, lon2);
  if (_edgeCache[key]) return _edgeCache[key];

  const revKey = _edgeKey(lat2, lon2, lat1, lon1);
  if (_edgeCache[revKey]) {
    const rev = [..._edgeCache[revKey]].reverse();
    _edgeCache[key] = rev;
    return rev;
  }

  if (_inFlight[key]) return _inFlight[key];

  _inFlight[key] = _enqueueOsrm(async () => {
    try {
      const pts = await _fetchOsrmWithRetry(lat1, lon1, lat2, lon2, 1);
      if (pts && pts.length >= 2) {
        _edgeCache[key] = pts;
        _saveCache();
        return pts;
      }
      return [[lat1, lon1], [lat2, lon2]];
    } finally {
      delete _inFlight[key];
    }
  });

  return _inFlight[key];
}

/**
 * Stitch real street-following geometry for an A* route AND return exact node segment boundaries
 * so mid-route rerouting can slice the exact unblocked road curve from the vehicle's live position!
 */
export async function getAStarRoadGeometryWithSegments(nodeIds, nodeCoords, sameNodeOffsetDir = 1) {
  if (!nodeCoords || nodeCoords.length === 0) return { pts: [], segBoundaries: [] };
  if (nodeCoords.length === 1) {
    const [lat, lon] = nodeCoords[0];
    const dLat = 0.0014 * sameNodeOffsetDir;
    const dLon = -0.0018 * sameNodeOffsetDir;
    const pts = await getSegmentRoadGeometry(lat + dLat, lon + dLon, lat, lon);
    const nid = nodeIds?.[0] ?? null;
    return {
      pts,
      segBoundaries: [{ fromNodeId: nid, toNodeId: nid, startIdx: 0, endIdx: pts.length - 1 }],
    };
  }

  const resolved = await Promise.all(
    nodeCoords.slice(0, -1).map(([lat1, lon1], i) => {
      const [lat2, lon2] = nodeCoords[i + 1];
      return getSegmentRoadGeometry(lat1, lon1, lat2, lon2);
    })
  );

  const pts = [];
  const segBoundaries = [];
  resolved.forEach((seg, idx) => {
    const startIdx = idx === 0 ? 0 : pts.length - 1;
    if (idx === 0) pts.push(...seg);
    else pts.push(...seg.slice(1));
    const endIdx = pts.length - 1;
    segBoundaries.push({
      fromNodeId: nodeIds?.[idx] ?? null,
      toNodeId: nodeIds?.[idx + 1] ?? null,
      startIdx,
      endIdx,
    });
  });

  return { pts, segBoundaries };
}

export async function getAStarRoadGeometry(nodeCoords, sameNodeOffsetDir = 1) {
  const { pts } = await getAStarRoadGeometryWithSegments(null, nodeCoords, sameNodeOffsetDir);
  return pts;
}

let _preloading = false;
export async function preloadNetworkRoads(roads, nodesMap, onBatchDone) {
  if (_preloading) return;
  const missing = roads.filter(r => {
    const a = nodesMap[r.node_a], b = nodesMap[r.node_b];
    if (!a || !b) return false;
    const k1 = _edgeKey(a.lat, a.lon, b.lat, b.lon);
    const k2 = _edgeKey(b.lat, b.lon, a.lat, a.lon);
    return !_edgeCache[k1] && !_edgeCache[k2];
  });
  if (!missing.length) return;

  _preloading = true;
  try {
    for (let i = 0; i < missing.length; i += 6) {
      const batch = missing.slice(i, i + 6);
      let anyReal = false;
      await Promise.all(batch.map(async r => {
        const a = nodesMap[r.node_a], b = nodesMap[r.node_b];
        const k = _edgeKey(a.lat, a.lon, b.lat, b.lon);
        await getSegmentRoadGeometry(a.lat, a.lon, b.lat, b.lon);
        if (_edgeCache[k]) anyReal = true;
      }));
      if (anyReal && onBatchDone) onBatchDone();
    }
  } finally {
    _preloading = false;
  }
}

export function approxDistKm(a, b) {
  const dLat = (b[0] - a[0]) * 111.32;
  const dLon = (b[1] - a[1]) * 111.32 * Math.cos(((a[0] + b[0]) * 0.5) * Math.PI / 180);
  return Math.hypot(dLat, dLon);
}

function _bearingDeg(a, b) {
  const lat1 = a[0] * Math.PI / 180;
  const lat2 = b[0] * Math.PI / 180;
  const dLon = (b[1] - a[1]) * Math.PI / 180;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180 / Math.PI) + 360) % 360;
}

export function buildPolylineMetrics(pts, segBoundaries = []) {
  if (!pts || pts.length === 0) return { pts: [], cum: [0], totalKm: 0, segBoundaries: [] };
  if (pts.length === 1) return { pts, cum: [0], totalKm: 0, segBoundaries };
  const cum = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += approxDistKm(pts[i - 1], pts[i]);
    cum.push(total);
  }
  return { pts, cum, totalKm: total, segBoundaries };
}

/**
 * Sample { lat, lon, bearingDeg, ptIdx } at progress t in [0, 1], with optional lateral lane offset in meters
 * so rescue trucks and ambulances driving on the same road never overlap!
 */
export function samplePolylineAtProgress(metrics, t, lateralMeters = 0) {
  const { pts, cum, totalKm } = metrics;
  if (!pts.length) return { lat: 31.48, lon: 74.29, bearingDeg: 0, ptIdx: 0 };
  if (pts.length === 1 || totalKm <= 1e-6) {
    return { lat: pts[0][0], lon: pts[0][1], bearingDeg: 0, ptIdx: 0 };
  }
  const clamped = Math.max(0, Math.min(1, t));
  const target = clamped * totalKm;

  let idx = 1;
  while (idx < cum.length - 1 && cum[idx] < target) idx++;

  const prevDist = cum[idx - 1];
  const segLen = Math.max(1e-9, cum[idx] - prevDist);
  const localT = (target - prevDist) / segLen;

  const p0 = pts[idx - 1];
  const p1 = pts[idx];
  const bearingDeg = _bearingDeg(p0, p1);

  let lat = p0[0] + (p1[0] - p0[0]) * localT;
  let lon = p0[1] + (p1[1] - p0[1]) * localT;

  if (lateralMeters !== 0) {
    const perpRad = ((bearingDeg + 90) * Math.PI) / 180;
    const dLat = (Math.cos(perpRad) * lateralMeters) / 111320;
    const dLon = (Math.sin(perpRad) * lateralMeters) / (111320 * Math.cos((lat * Math.PI) / 180));
    lat += dLat;
    lon += dLon;
  }

  return { lat, lon, bearingDeg, ptIdx: idx - 1 };
}

export function findNearestNodeId(lat, lon, nodesList) {
  let bestId = null;
  let bestDist = Infinity;
  for (const n of nodesList) {
    const d = approxDistKm([lat, lon], [n.lat, n.lon]);
    if (d < bestDist) {
      bestDist = d;
      bestId = n.id;
    }
  }
  return bestId;
}

export const LAHORE_BOUNDS = {
  minLat: 31.22,
  maxLat: 31.72,
  minLon: 74.02,
  maxLon: 74.60,
};

export function isWithinLahore(lat, lon) {
  return (
    lat >= LAHORE_BOUNDS.minLat &&
    lat <= LAHORE_BOUNDS.maxLat &&
    lon >= LAHORE_BOUNDS.minLon &&
    lon <= LAHORE_BOUNDS.maxLon
  );
}

/**
 * Satellite, OSM Streets / Traffic, and Tactical Dark Ops layers (zero API keys needed).
 */
export function createMapTileLayers() {
  return {
    satellite: L.layerGroup([
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
        attribution: '&copy; Esri World Imagery', maxZoom: 19,
      }),
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', {
        maxZoom: 19, opacity: 0.85,
      }),
    ]),
    traffic: L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap · Street & Traffic Layer',
      maxZoom: 19,
    }),
    dark: L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      subdomains: 'abcd',
      maxZoom: 19,
    }),
  };
}
