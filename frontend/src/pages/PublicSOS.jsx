import React, { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  PhoneCall,
  CheckCircle2,
  MapPin,
  Send,
  Phone,
  UserCheck,
  ShieldCheck,
  Copy,
  LogOut,
  UserPlus,
  LogIn,
  Search,
  Building2,
  Hash,
  Check,
  ShieldPlus,
  LocateFixed,
  Maximize2,
  Minimize2,
  Navigation,
  Zap,
  AlertCircle,
  Loader2,
  Ambulance,
} from 'lucide-react';
import TopNav from '../components/TopNav';
import TopoBackground from '../components/TopoBackground';
import IncidentIcon from '../components/IncidentIcon';
import TacticalMap from '../components/TacticalMap';
import { api, getToken, setToken } from '../utils/api';
import {
  approxDistKm,
  createMapTileLayers,
  findNearestNodeId,
  getCachedSegmentRoadGeometry,
  isWithinLahore,
} from '../utils/routing';
import { gpsPinMarkerIcon } from '../utils/vehicles';

const QUICK_AREAS = [
  { label: 'COMSATS Lahore', match: 'comsats' },
  { label: 'UOL / Bhobatian', match: 'bhobatian' },
  { label: 'Johar Town', match: 'johar town' },
  { label: 'Kalma Chowk', match: 'kalma' },
  { label: 'Liberty / Gulberg', match: 'liberty' },
  { label: 'Model Town', match: 'model town' },
  { label: 'DHA Ghazi', match: 'dha ghazi' },
  { label: 'Data Darbar', match: 'data darbar' },
];

export default function PublicSOS({ state, staffSession, refresh, toast, theme = 'dark', toggleTheme = null }) {
  const [authTab, setAuthTab] = useState('signup');
  const [authName, setAuthName] = useState('');
  const [authPhone, setAuthPhone] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const [citizen, setCitizen] = useState(null);
  const [myReports, setMyReports] = useState([]);
  const [selectedTrk, setSelectedTrk] = useState('');
  const [trackData, setTrackData] = useState(null);
  const [lookupId, setLookupId] = useState('');
  const [lastCreatedTrk, setLastCreatedTrk] = useState('');

  // Multi-select emergency types (e.g., Earthquake + Fire together!)
  const [selectedTypes, setSelectedTypes] = useState(['Earthquake']);
  const [nodeId, setNodeId] = useState('');
  const [pinnedCoords, setPinnedCoords] = useState(null); // { lat, lon }
  const [pinMapMode, setPinMapMode] = useState('traffic'); // traffic street map or satellite
  const [pinMapFullscreen, setPinMapFullscreen] = useState(false);
  const [gpsStatus, setGpsStatus] = useState({
    state: 'idle', // idle | locating | verified | outside | error
    lat: null,
    lon: null,
    accuracy: null,
    message: '',
  });
  const [severity, setSeverity] = useState(4);
  const [people, setPeople] = useState(5);
  // optional caller answers; '' = not answered (sent as undefined so the AI falls back to its estimate)
  const [callerInfo, setCallerInfo] = useState({ unconscious: '', bleeding: '', trapped: '' });
  const answer = v => (v === '' || v == null ? undefined : Math.max(0, parseInt(v, 10) || 0));
  const [desc, setDesc] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const mapElRef = useRef(null);
  const mapRef = useRef(null);
  const tileRef = useRef(null);
  const baseLayerKeyRef = useRef('traffic');
  const roadLayerRef = useRef(null);
  const pinLayerRef = useRef(null);
  const stateNodesRef = useRef([]);

  useEffect(() => {
    stateNodesRef.current = state?.nodes || [];
  }, [state?.nodes]);

  useEffect(() => {
    if (state?.nodes?.length && !nodeId) {
      const comsats = state.nodes.find(n => n.name.toLowerCase().includes('comsats')) || state.nodes[0];
      setNodeId(String(comsats.id));
      setPinnedCoords({ lat: comsats.lat, lon: comsats.lon });
    }
  }, [state, nodeId]);

  const toggleType = (t) => {
    setSelectedTypes(prev => {
      if (prev.includes(t)) {
        if (prev.length === 1) {
          toast('At least one emergency category must stay selected', 'info');
          return prev;
        }
        return prev.filter(x => x !== t);
      }
      return [...prev, t];
    });
  };

  const applyExactPin = useCallback((lat, lon, panZoom = null) => {
    const nodesList = stateNodesRef.current;
    setPinnedCoords({ lat, lon });
    if (nodesList.length) {
      const nearestId = findNearestNodeId(lat, lon, nodesList);
      if (nearestId) setNodeId(String(nearestId));
    }
    if (panZoom && mapRef.current) {
      mapRef.current.flyTo([lat, lon], panZoom, { animate: true, duration: 0.7 });
    }
  }, []);

  const handleSelectArea = (newNodeId) => {
    setNodeId(newNodeId);
    const target = (state?.nodes || []).find(n => n.id === Number(newNodeId));
    if (target) {
      setPinnedCoords({ lat: target.lat, lon: target.lon });
      if (mapRef.current) {
        mapRef.current.flyTo([target.lat, target.lon], 14, { animate: true, duration: 0.6 });
      }
    }
  };

  const handleUseMyGPS = () => {
    if (!navigator.geolocation) {
      setGpsStatus({
        state: 'error',
        lat: null,
        lon: null,
        accuracy: null,
        message: 'GPS geolocation is not supported by this browser. Click anywhere on the map to pin your location.',
      });
      toast('Browser GPS unavailable — pin location directly on map', 'warn');
      return;
    }

    setGpsStatus({ state: 'locating', lat: null, lon: null, accuracy: null, message: 'Requesting device GPS coordinates...' });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lon = Number(pos.coords.longitude.toFixed(6));
        const accuracy = Math.round(pos.coords.accuracy || 0);
        const insideLahore = isWithinLahore(lat, lon);

        if (insideLahore) {
          applyExactPin(lat, lon, 16);
          const nearestId = findNearestNodeId(lat, lon, stateNodesRef.current);
          const nearestNode = stateNodesRef.current.find(n => n.id === nearestId);
          const distKm = nearestNode ? approxDistKm([lat, lon], [nearestNode.lat, nearestNode.lon]).toFixed(2) : '0.00';
          setGpsStatus({
            state: 'verified',
            lat,
            lon,
            accuracy,
            message: `GPS Verified inside Lahore (±${accuracy}m) · Nearest corridor: ${nearestNode?.name || 'Lahore Network'} (${distKm} km)`,
          });
          toast(`GPS verified & pinned (±${accuracy}m)`, 'ok');
        } else {
          setGpsStatus({
            state: 'outside',
            lat,
            lon,
            accuracy,
            message: `GPS detected at ${lat.toFixed(4)}, ${lon.toFixed(4)} (±${accuracy}m) — outside Lahore dispatch zone. Click anywhere on the Lahore map or jump to COMSATS to pin.`,
          });
          toast('GPS checked — outside Lahore service boundary. Pin on Lahore map.', 'warn');
        }
      },
      (err) => {
        const reason =
          err.code === 1
            ? 'GPS permission denied. Allow location access or click anywhere on the Lahore map to pin.'
            : err.code === 3
            ? 'GPS request timed out. Try again or pin directly on the map.'
            : 'Unable to determine device GPS location. Pin directly on the Lahore map.';
        setGpsStatus({ state: 'error', lat: null, lon: null, accuracy: null, message: reason });
        toast(reason, 'warn');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const loadCitizenProfile = useCallback(async () => {
    const tok = getToken('public');
    if (!tok) {
      setCitizen(null);
      setMyReports([]);
      return;
    }
    try {
      const data = await api('/api/public/me', 'GET', null, 'public');
      setCitizen(data.user);
      setMyReports(data.reports || []);
      if (data.reports?.length && !selectedTrk) {
        setSelectedTrk(data.reports[0].tracking_id);
      }
    } catch {
      setToken('public', '');
      setCitizen(null);
      setMyReports([]);
    }
  }, [selectedTrk]);

  const loadTrackedDetails = useCallback(async (trk) => {
    if (!trk) {
      setTrackData(null);
      return;
    }
    try {
      const data = await api(`/api/public/track/${encodeURIComponent(trk)}`, 'GET', null, 'none');
      setTrackData(data);
    } catch {
      /* ignore polling error */
    }
  }, []);

  useEffect(() => {
    loadCitizenProfile();
  }, [loadCitizenProfile]);

  useEffect(() => {
    loadTrackedDetails(selectedTrk);
    if (!selectedTrk && !citizen) return;
    const id = setInterval(() => {
      if (citizen) loadCitizenProfile();
      if (selectedTrk) loadTrackedDetails(selectedTrk);
    }, 3500);
    return () => clearInterval(id);
  }, [selectedTrk, citizen, loadCitizenProfile, loadTrackedDetails]);

  // Initialize Pin Location Map once Citizen logs in
  useEffect(() => {
    if (!citizen || !mapElRef.current || mapRef.current) return;
    const startLat = pinnedCoords?.lat ?? 31.4021;
    const startLon = pinnedCoords?.lon ?? 74.2127;
    const map = L.map(mapElRef.current, { zoomControl: true }).setView([startLat, startLon], 14);
    const tiles = createMapTileLayers();
    tiles[pinMapMode].addTo(map);
    tileRef.current = tiles;
    baseLayerKeyRef.current = pinMapMode;

    roadLayerRef.current = L.layerGroup().addTo(map);
    pinLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    map.on('click', (ev) => {
      const { lat, lng } = ev.latlng;
      applyExactPin(Number(lat.toFixed(6)), Number(lng.toFixed(6)), null);
    });

    const resizeObs = new ResizeObserver(() => map.invalidateSize());
    resizeObs.observe(mapElRef.current);

    return () => {
      resizeObs.disconnect();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [citizen]);

  // Switch Pin Map tile mode cleanly
  useEffect(() => {
    const map = mapRef.current;
    const tiles = tileRef.current;
    if (!map || !tiles || baseLayerKeyRef.current === pinMapMode) return;
    map.removeLayer(tiles[baseLayerKeyRef.current]);
    tiles[pinMapMode].addTo(map);
    baseLayerKeyRef.current = pinMapMode;
  }, [pinMapMode]);

  useEffect(() => {
    const id = setTimeout(() => mapRef.current?.invalidateSize(), 150);
    return () => clearTimeout(id);
  }, [pinMapFullscreen]);

  // Draw road network & nodes on Pin Location Map
  useEffect(() => {
    const map = mapRef.current;
    const roadLayer = roadLayerRef.current;
    if (!map || !roadLayer || !state?.nodes?.length) return;
    const nodeMap = Object.fromEntries(state.nodes.map(n => [n.id, n]));
    roadLayer.clearLayers();

    (state.roads || []).forEach(r => {
      const na = nodeMap[r.node_a];
      const nb = nodeMap[r.node_b];
      if (!na || !nb) return;
      const pts = getCachedSegmentRoadGeometry(na.lat, na.lon, nb.lat, nb.lon);
      L.polyline(pts, {
        color: r.blocked ? '#f43f5e' : '#0ea5e9',
        weight: r.blocked ? 3 : 2,
        opacity: r.blocked ? 0.85 : 0.45,
        dashArray: r.blocked ? '6, 5' : null,
      }).addTo(roadLayer);
    });

    state.nodes.forEach(n => {
      const isNearest = n.id === Number(nodeId);
      const m = L.circleMarker([n.lat, n.lon], {
        radius: isNearest ? 6.5 : 4,
        color: isNearest ? '#ffffff' : '#0284c7',
        fillColor: isNearest ? '#0ea5e9' : '#e0f2fe',
        fillOpacity: 0.95,
        weight: isNearest ? 2 : 1.2,
      }).bindTooltip(`${n.name} (Road Entry)`);
      m.on('click', (ev) => {
        L.DomEvent.stopPropagation(ev);
        applyExactPin(n.lat, n.lon, null);
      });
      m.addTo(roadLayer);
    });
  }, [state, nodeId, citizen, applyExactPin]);

  // Draw Exact Draggable Red Pin + GPS Accuracy Ring + Snap Line to Nearest Road Node
  useEffect(() => {
    const map = mapRef.current;
    const pinLayer = pinLayerRef.current;
    if (!map || !pinLayer || !pinnedCoords) return;

    pinLayer.clearLayers();

    if (gpsStatus.state === 'verified' && gpsStatus.lat != null && gpsStatus.lon != null) {
      L.circle([gpsStatus.lat, gpsStatus.lon], {
        radius: Math.max(25, Math.min(400, gpsStatus.accuracy || 40)),
        color: '#0ea5e9',
        fillColor: '#38bdf8',
        fillOpacity: 0.16,
        weight: 1.5,
      }).addTo(pinLayer);
    }

    const nearestNode = (state?.nodes || []).find(n => n.id === Number(nodeId));
    if (nearestNode && approxDistKm([pinnedCoords.lat, pinnedCoords.lon], [nearestNode.lat, nearestNode.lon]) > 0.03) {
      L.polyline(
        [[pinnedCoords.lat, pinnedCoords.lon], [nearestNode.lat, nearestNode.lon]],
        { color: '#fb7185', weight: 2, dashArray: '5, 5', opacity: 0.85 }
      ).addTo(pinLayer);
    }

    const pinMarker = L.marker([pinnedCoords.lat, pinnedCoords.lon], {
      icon: gpsPinMarkerIcon('Exact SOS Pin'),
      draggable: true,
      zIndexOffset: 900,
    }).addTo(pinLayer);

    pinMarker.on('dragend', () => {
      const pos = pinMarker.getLatLng();
      applyExactPin(Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6)), null);
    });
  }, [pinnedCoords, gpsStatus, nodeId, state?.nodes, applyExactPin, citizen]);

  const handleSignup = async (e) => {
    e.preventDefault();
    setAuthBusy(true);
    try {
      const res = await api('/api/public/signup', 'POST', { name: authName, phone: authPhone }, 'none');
      setToken('public', res.token);
      toast(`Welcome, ${res.user.name}! Citizen account created.`, 'ok');
      setAuthName('');
      setAuthPhone('');
      await loadCitizenProfile();
    } catch (ex) {
      toast(ex.message, 'err');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthBusy(true);
    try {
      const res = await api('/api/public/login', 'POST', { phone: authPhone, name: authName.trim() || undefined }, 'none');
      setToken('public', res.token);
      toast(`Welcome back, ${res.user.name}!`, 'ok');
      setAuthName('');
      setAuthPhone('');
      await loadCitizenProfile();
    } catch (ex) {
      toast(ex.message, 'err');
    } finally {
      setAuthBusy(false);
    }
  };

  const logoutCitizen = async () => {
    try { await api('/api/auth/logout', 'POST', null, 'public'); } catch { /* ignore */ }
    setToken('public', '');
    setCitizen(null);
    setMyReports([]);
    setSelectedTrk('');
    setTrackData(null);
    setLastCreatedTrk('');
    toast('Signed out of Citizen Portal', 'info');
  };

  const submitReport = async () => {
    if (!selectedTypes.length) return toast('Select at least one emergency type', 'err');
    setSubmitting(true);
    try {
      const d = await api('/api/reports', 'POST', {
        incident_type: selectedTypes.join(' + '),
        incident_types: selectedTypes,
        node_id: Number(nodeId) || undefined,
        lat: pinnedCoords?.lat,
        lon: pinnedCoords?.lon,
        severity,
        people: Math.max(0, Number(people) || 0),
        description: desc,
        reporter_name: citizen?.name || 'Anonymous',
        reporter_phone: citizen?.phone_display || '',
        reporter_role: 'Public',
        caller_unconscious: answer(callerInfo.unconscious),
        caller_bleeding: answer(callerInfo.bleeding),
        caller_trapped: answer(callerInfo.trapped),
      }, 'public');
      setDesc('');
      setCallerInfo({ unconscious: '', bleeding: '', trapped: '' });
      setLastCreatedTrk(d.tracking_id);
      setSelectedTrk(d.tracking_id);
      toast(`SOS Auto-Dispatched! Tracking ID: ${d.tracking_id}`, 'ok');
      await loadCitizenProfile();
      await loadTrackedDetails(d.tracking_id);
      await refresh();
    } catch (e) {
      toast(e.message, 'err');
    } finally {
      setSubmitting(false);
    }
  };

  const trackByInput = async (e) => {
    e?.preventDefault();
    const q = lookupId.trim();
    if (!q) return;
    try {
      const res = await api(`/api/public/track/${encodeURIComponent(q)}`, 'GET', null, 'none');
      setSelectedTrk(res.report.tracking_id || q.toUpperCase());
      setTrackData(res);
      setLookupId('');
      toast(`Loaded incident ${res.report.tracking_id || '#' + res.report.id}`, 'ok');
    } catch (ex) {
      toast(ex.message, 'err');
    }
  };

  const copyTrackingId = (trk) => {
    navigator.clipboard?.writeText(trk);
    toast(`Tracking ID ${trk} copied`, 'info');
  };

  const selectedNode = state?.nodes?.find(n => n.id === Number(nodeId));
  const pinSnapDistKm = selectedNode && pinnedCoords
    ? approxDistKm([pinnedCoords.lat, pinnedCoords.lon], [selectedNode.lat, selectedNode.lon])
    : 0;

  const trackedReport = trackData?.report || null;
  const trackedPlan = trackData?.plan_item || null;

  const singleIncidentMapState = trackData ? {
    nodes: trackData.nodes || [],
    roads: trackData.roads || [],
    hospitals: trackData.hospitals || [],
    teams: trackData.teams || [],
    plan: trackedPlan ? [trackedPlan] : [],
  } : null;

  const sevBtns = [
    [1, '1 · Minor', 'border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:text-emerald-200'],
    [2, '2 · Low', 'border-teal-500/60 bg-teal-500/15 text-teal-700 dark:text-teal-200'],
    [3, '3 · Med', 'border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-200'],
    [4, '4 · High', 'border-orange-500/60 bg-orange-500/15 text-orange-700 dark:text-orange-200'],
    [5, '5 · Crit', 'border-rose-500/65 bg-rose-500/20 text-rose-700 dark:text-rose-200'],
  ];

  const stepIndex = !trackedReport ? 0
    : trackedReport.status === 'resolved' ? 4
    : trackedReport.status === 'approved' ? 3 : 1;

  const renderTrackerPanel = () => {
    if (!trackedReport) {
      return (
        <div className="rm-surface rm-card-glow rounded-3xl p-12 text-center space-y-3 rm-anim">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] flex items-center justify-center mx-auto text-slate-500 dark:text-slate-400">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div className="text-sm font-semibold text-slate-900 dark:text-white">Select an Incident or Enter a Tracking ID</div>
          <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            Click any incident in your list (or search a Tracking ID like <span className="mono text-sky-600 dark:text-sky-300">RM-CM261</span>) to watch instant auto-dispatch, 1122 rescue team lead details, hospitals, and exact-pin live routing.
          </p>
        </div>
      );
    }

    return (
      <div className="space-y-5 rm-anim">
        <div className="rm-surface rm-specular rm-card-glow rounded-3xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <IncidentIcon type={trackedReport.incident_type} size="md" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold text-slate-900 dark:text-white">{trackedReport.incident_type}</span>
                  {trackedReport.tracking_id && (
                    <button
                      onClick={() => copyTrackingId(trackedReport.tracking_id)}
                      className="mono text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/35 text-sky-700 dark:text-sky-300 hover:bg-sky-500/25 transition inline-flex items-center gap-1"
                      title="Copy Tracking ID"
                    >
                      <Hash className="w-3 h-3" /> {trackedReport.tracking_id} <Copy className="w-2.5 h-2.5 ml-0.5 opacity-70" />
                    </button>
                  )}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-2 mt-1">
                  <span className="inline-flex items-center gap-1"><MapPin className="w-3 h-3 text-rose-500 dark:text-rose-400" /> {trackedReport.location}</span>
                  {trackedReport.lat != null && trackedReport.lon != null && (
                    <>
                      <span>·</span>
                      <span className="mono text-[10.5px] text-slate-500 dark:text-slate-400">
                        {Number(trackedReport.lat).toFixed(4)}, {Number(trackedReport.lon).toFixed(4)}
                      </span>
                    </>
                  )}
                  <span>·</span>
                  <span>{trackedReport.people} affected</span>
                  <span>·</span>
                  <span>Severity {trackedReport.severity}/5</span>
                </div>
              </div>
            </div>
            <span className={`mono text-[11px] uppercase px-3 py-1 rounded-full border inline-flex items-center gap-1.5 ${
              trackedReport.status === 'approved'
                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                : trackedReport.status === 'resolved'
                ? 'bg-sky-500/15 border-sky-500/30 text-sky-700 dark:text-sky-300'
                : 'bg-rose-500/15 border-rose-500/30 text-rose-700 dark:text-rose-300'
            }`}>
              {trackedReport.status === 'approved' && <Zap className="w-3 h-3" />}
              {trackedReport.status === 'approved' ? 'Auto-Dispatched' : trackedReport.status}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
            {[
              [1, '1. SOS Logged', stepIndex >= 1],
              [2, '2. Auto-Dispatched', stepIndex >= 2],
              [3, '3. Unit En Route', stepIndex >= 3],
              [4, '4. Hospital Care', stepIndex >= 4],
            ].map(([idx, lbl, active]) => (
              <div key={idx} className={`rounded-xl px-3 py-2 border text-center font-medium transition flex items-center justify-center gap-1.5 ${
                active ? 'bg-sky-500/15 border-sky-500/35 text-sky-800 dark:text-sky-200' : 'bg-slate-50 dark:bg-white/[0.02] border-slate-200 dark:border-white/[0.06] text-slate-500'
              }`}>
                {active && <span className="w-1.5 h-1.5 rounded-full bg-sky-500 flex-shrink-0" />}
                <span>{lbl}</span>
              </div>
            ))}
          </div>

          {trackedReport.description && (
            <div className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-white/[0.025] border border-slate-200 dark:border-white/[0.07] rounded-xl px-3.5 py-2.5">
              {trackedReport.description}
            </div>
          )}

          {trackedReport.status === 'resolved' && (
            <div className="bg-emerald-500/10 border border-emerald-500/25 rounded-xl p-4 flex items-center gap-3 text-xs text-emerald-800 dark:text-emerald-200">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0" />
              <span>This emergency has been resolved and casualties have been admitted to the assigned hospital(s).</span>
            </div>
          )}

          {trackedPlan && (
            <div className="grid sm:grid-cols-2 gap-3.5 text-xs pt-1">
              <div className="bg-sky-500/[0.07] border border-sky-500/30 rounded-2xl p-4 space-y-2">
                <div className="text-sky-700 dark:text-sky-300 font-semibold flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    {trackedPlan.medical_only && <Ambulance className="w-3.5 h-3.5 text-emerald-500" />}
                    {trackedPlan.medical_only ? 'Assigned Ambulance Unit' : 'Assigned Rescue Unit'}
                  </span>
                  {trackedPlan.team_route && (
                    <span className="mono text-sky-900 dark:text-white bg-sky-500/20 border border-sky-400/35 px-2.5 py-0.5 rounded-full">
                      ETA {trackedPlan.team_route.eta_min} min
                    </span>
                  )}
                </div>
                {trackedPlan.team ? (
                  <>
                    <div className="text-slate-900 dark:text-white font-semibold text-sm">{trackedPlan.team.name}</div>
                    <div className="text-slate-600 dark:text-slate-400">{trackedPlan.team.station_name} · {trackedPlan.team_route.distance_km} km</div>
                    {trackedPlan.support_team && (
                      <div className="text-[11px] text-amber-800 dark:text-amber-300 flex items-center gap-1.5 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-1">
                        <ShieldPlus className="w-3.5 h-3.5 flex-shrink-0" />
                        <span>+ Support Unit: <b>{trackedPlan.support_team.name}</b> ({trackedPlan.support_team_route?.eta_min}m)</span>
                      </div>
                    )}
                    <div className="pt-2 border-t border-sky-500/20 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[10.5px] text-slate-600 dark:text-slate-400 flex items-center gap-1"><UserCheck className="w-3 h-3 text-sky-600 dark:text-sky-400" /> Team Lead</div>
                        <div className="text-slate-900 dark:text-white font-semibold">{trackedPlan.team.lead_name}</div>
                      </div>
                      <a href={`tel:${trackedPlan.team.lead_phone}`} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600 dark:bg-sky-500 hover:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 font-bold mono transition">
                        <Phone className="w-3.5 h-3.5" /> {trackedPlan.team.lead_phone}
                      </a>
                    </div>
                  </>
                ) : (
                  <div className="text-rose-600 dark:text-rose-300">{trackedPlan.team_note}</div>
                )}
              </div>

              <div className="bg-emerald-500/[0.07] border border-emerald-500/30 rounded-2xl p-4 space-y-2">
                <div className="text-emerald-700 dark:text-emerald-300 font-semibold flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5" /> Medical &amp; Hospital Care
                </div>
                {trackedPlan.hospitals?.length ? (
                  <div className="space-y-2">
                    {trackedPlan.hospitals.map(h => (
                      <div key={h.id} className="text-slate-800 dark:text-slate-200 bg-white/75 dark:bg-black/25 rounded-xl p-2.5 border border-emerald-500/25">
                        <div className="font-semibold text-slate-900 dark:text-white">{h.name}</div>
                        <div className="text-[11px] text-emerald-700 dark:text-emerald-300 mt-0.5">
                          {trackedPlan.medical_only
                            ? `${h.reserved} bed(s) reserved · 1 direct ambulance (${h.to_hospital_route.eta_min}m to hospital)`
                            : `${h.reserved} bed(s) reserved · Ambulance ETA ${h.to_incident_route.eta_min} min (Rescue-First)`}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-slate-600 dark:text-slate-400">{trackedPlan.hospital_note}</div>
                )}
              </div>
            </div>
          )}
        </div>

        {trackedReport.status === 'approved' && trackedPlan && singleIncidentMapState && (
          <div className="rm-surface rounded-3xl overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 dark:border-white/[0.07] flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900 dark:text-white">
                Live Rescue &amp; Exact Pin Route Tracker ({trackedReport.tracking_id || `#${trackedReport.id}`})
              </span>
              <span className="mono text-[11px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" /> LIVE GPS TRACKING
              </span>
            </div>
            <div className="h-[420px]">
              <TacticalMap
                state={singleIncidentMapState}
                selectedId={trackedReport.id}
                onlyIncidentId={trackedReport.id}
                compact
              />
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen flex flex-col grid-bg relative">
      <TopoBackground />
      <TopNav subtitle="Citizen Emergency SOS & Instant Dispatch" staffSession={staffSession} onStaffLogout={refresh} theme={theme} toggleTheme={toggleTheme} />

      <main className="relative z-10 flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-7 space-y-6">
        <div className="rm-surface rm-card-glow rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4 border-rose-500/30 rm-anim">
          <div className="flex items-center gap-3.5">
            <div className="relative w-11 h-11 rounded-2xl bg-rose-500/15 border border-rose-500/35 flex items-center justify-center text-rose-600 dark:text-rose-400">
              <PhoneCall className="w-5 h-5" />
              <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-rose-500 animate-ping" />
            </div>
            <div>
              <div className="font-semibold text-slate-900 dark:text-white text-sm flex items-center gap-2">
                <span>Emergency Helpline 1122 · Citizen Portal</span>
                <span className="mono text-[9.5px] uppercase px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
                  Instant Auto-Dispatch
                </span>
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                Pin your exact GPS spot anywhere in Lahore, auto-dispatch Rescue 1122 &amp; ambulances immediately, and track arrival live.
              </div>
            </div>
          </div>

          <form onSubmit={trackByInput} className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={lookupId}
                onChange={e => setLookupId(e.target.value)}
                placeholder="Tracking ID (e.g. RM-CM261)"
                className="rm-input pl-8 pr-3 py-1.5 text-xs w-52 mono uppercase"
              />
            </div>
            <button type="submit" className="px-3.5 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-xs font-semibold text-sky-700 dark:text-sky-200 transition">
              Track
            </button>
          </form>
        </div>

        {!citizen ? (
          <div className="grid lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 rm-surface rm-card-glow rounded-3xl p-6 sm:p-7 space-y-5 rm-anim">
              <div className="flex items-center gap-1 bg-slate-100 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] rounded-xl p-1">
                <button
                  type="button"
                  onClick={() => setAuthTab('signup')}
                  className={`flex-1 py-2 rounded-lg text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
                    authTab === 'signup' ? 'bg-rose-600 text-white shadow' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" /> Citizen Sign Up
                </button>
                <button
                  type="button"
                  onClick={() => setAuthTab('login')}
                  className={`flex-1 py-2 rounded-lg text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
                    authTab === 'login' ? 'bg-sky-600 text-white shadow' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <LogIn className="w-3.5 h-3.5" /> Citizen Log In
                </button>
              </div>

              {authTab === 'signup' ? (
                <form onSubmit={handleSignup} className="space-y-4 text-xs">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">Create Citizen Account</h2>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">Only your Name and Phone Number are required. One account per phone number.</p>
                  </div>
                  <div>
                    <label className="text-slate-700 dark:text-slate-300 font-medium block mb-1.5">Full Name</label>
                    <input
                      required
                      value={authName}
                      onChange={e => setAuthName(e.target.value)}
                      placeholder="e.g. Hamza Shahzad"
                      className="w-full rm-input px-3.5 py-2.5"
                    />
                  </div>
                  <div>
                    <label className="text-slate-700 dark:text-slate-300 font-medium block mb-1.5">Phone Number</label>
                    <input
                      required
                      value={authPhone}
                      onChange={e => setAuthPhone(e.target.value)}
                      placeholder="e.g. 0300-1234567"
                      className="w-full rm-input px-3.5 py-2.5 mono"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="w-full py-3 rounded-xl bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-500 hover:to-rose-400 text-white font-semibold transition shadow-lg shadow-rose-600/25"
                  >
                    {authBusy ? 'Creating Account...' : 'Sign Up & Access SOS Portal'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleLogin} className="space-y-4 text-xs">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">Citizen Sign In</h2>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">Enter your registered phone number to view your reported incidents &amp; Tracking IDs.</p>
                  </div>
                  <div>
                    <label className="text-slate-700 dark:text-slate-300 font-medium block mb-1.5">Registered Phone Number</label>
                    <input
                      required
                      value={authPhone}
                      onChange={e => setAuthPhone(e.target.value)}
                      placeholder="e.g. 0300-4112201"
                      className="w-full rm-input px-3.5 py-2.5 mono"
                    />
                  </div>
                  <div>
                    <label className="text-slate-600 dark:text-slate-400 font-medium block mb-1.5">Name (Optional verification)</label>
                    <input
                      value={authName}
                      onChange={e => setAuthName(e.target.value)}
                      placeholder="Your full name"
                      className="w-full rm-input px-3.5 py-2.5"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="w-full py-3 rounded-xl bg-gradient-to-r from-sky-600 to-sky-500 hover:from-sky-500 hover:to-sky-400 text-white font-semibold transition shadow-lg shadow-sky-600/25"
                  >
                    {authBusy ? 'Signing In...' : 'Log In to My Incidents'}
                  </button>
                </form>
              )}
            </div>

            <div className="lg:col-span-7 space-y-4">
              {renderTrackerPanel()}

              <div className="rm-surface rm-specular rounded-3xl p-5 sm:p-6 grid sm:grid-cols-3 gap-4 text-xs">
                {[
                  ['01', 'GPS & Exact Pin', 'Access live GPS or drop an exact street pin anywhere in Lahore.'],
                  ['02', 'Instant Auto-Dispatch', 'No waiting for manual approval — nearest 1122 & hospital deploy right away.'],
                  ['03', 'Live Route Tracking', 'Track exact ambulance arrival, ETA, and Team Lead phone live.'],
                ].map(([num, ttl, sub]) => (
                  <div key={num} className="space-y-1">
                    <div className="mono text-[10.5px] font-bold text-rose-600 dark:text-rose-400">{num}</div>
                    <div className="font-semibold text-slate-900 dark:text-white">{ttl}</div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">{sub}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="rm-surface rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 rm-anim">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-700 dark:text-sky-300 font-bold text-sm">
                  {citizen.name.charAt(0).toUpperCase()}
                </div>
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">{citizen.name}</div>
                  <div className="text-xs text-slate-600 dark:text-slate-400 mono">{citizen.phone_display} · {myReports.length} incident(s) reported</div>
                </div>
              </div>
              <button
                onClick={logoutCitizen}
                className="px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-white/[0.05] hover:bg-rose-500/15 border border-slate-200 dark:border-white/[0.08] text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-200 transition flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" /> Sign Out
              </button>
            </div>

            {lastCreatedTrk && (
              <div className="rm-surface border-emerald-500/40 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 rm-anim rm-glow-emerald">
                <div className="flex items-center gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
                  <div className="text-xs">
                    <div className="font-semibold text-slate-900 dark:text-white">SOS Auto-Dispatched — Rescue Units En Route</div>
                    <div className="text-slate-600 dark:text-slate-400 mt-0.5">Live Tracking ID generated &amp; active dispatch started immediately:</div>
                  </div>
                </div>
                <button
                  onClick={() => copyTrackingId(lastCreatedTrk)}
                  className="mono text-sm font-bold px-4 py-2 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-500/30 transition flex items-center gap-2"
                >
                  <span>{lastCreatedTrk}</span>
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="grid lg:grid-cols-12 gap-6 items-start">
              {/* Left: SOS Composer + Exact GPS & Pin Location */}
              <div className="lg:col-span-5 rm-surface rm-card-glow rounded-3xl p-6 space-y-4 rm-anim">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h1 className="text-lg font-semibold text-slate-900 dark:text-white">Report an Emergency</h1>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                      Caller <strong className="text-slate-900 dark:text-slate-200">{citizen.name}</strong> ({citizen.phone_display})
                    </p>
                  </div>
                  <span className="mono text-[9.5px] uppercase px-2 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 flex-shrink-0">
                    Auto-Approved
                  </span>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">Emergency Type(s) · Multi-Select</label>
                    <span className="mono text-[10px] text-amber-700 dark:text-amber-300">{selectedTypes.length} selected</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {(state?.incident_types || []).map(t => {
                      const active = selectedTypes.includes(t);
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => toggleType(t)}
                          className={`p-2.5 rounded-xl border text-left flex items-center justify-between gap-1.5 transition-all ${
                            active
                              ? 'border-rose-500/65 bg-rose-500/15 text-slate-900 dark:text-white shadow-sm shadow-rose-500/15'
                              : 'border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.02] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-white/[0.18]'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <IncidentIcon type={t} size="sm" />
                            <span className="text-[11px] font-medium leading-tight truncate">{t}</span>
                          </span>
                          {active && <Check className="w-3.5 h-3.5 text-rose-500 dark:text-rose-400 flex-shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Exact Pin Location & GPS Checker */}
                <div className="rounded-2xl bg-slate-50/90 dark:bg-white/[0.025] border border-slate-200 dark:border-white/[0.08] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-rose-500" />
                      <span>Exact Emergency Pin &amp; GPS</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleUseMyGPS}
                      disabled={gpsStatus.state === 'locating'}
                      className="px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-semibold transition flex items-center gap-1.5 shadow-sm disabled:opacity-60"
                    >
                      {gpsStatus.state === 'locating'
                        ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        : <LocateFixed className="w-3.5 h-3.5" />}
                      <span>{gpsStatus.state === 'locating' ? 'Checking GPS...' : 'Use My GPS'}</span>
                    </button>
                  </div>

                  {gpsStatus.state !== 'idle' && (
                    <div className={`rounded-xl px-3 py-2 text-[11px] border flex items-start justify-between gap-2 ${
                      gpsStatus.state === 'verified'
                        ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                        : gpsStatus.state === 'outside'
                        ? 'bg-amber-500/12 border-amber-500/30 text-amber-800 dark:text-amber-200'
                        : gpsStatus.state === 'locating'
                        ? 'bg-sky-500/12 border-sky-500/30 text-sky-800 dark:text-sky-200'
                        : 'bg-rose-500/12 border-rose-500/30 text-rose-800 dark:text-rose-200'
                    }`}>
                      <span className="flex items-start gap-1.5 leading-snug">
                        <AlertCircle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                        <span>{gpsStatus.message}</span>
                      </span>
                      {gpsStatus.state === 'outside' && (
                        <button
                          type="button"
                          onClick={() => {
                            const comsats = (state?.nodes || []).find(n => n.name.toLowerCase().includes('comsats'));
                            if (comsats) applyExactPin(comsats.lat, comsats.lon, 15);
                          }}
                          className="px-2 py-1 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-950 font-semibold text-[10px] flex-shrink-0"
                        >
                          Pin COMSATS
                        </button>
                      )}
                    </div>
                  )}

                  {/* Quick Lahore Area Jump Pills */}
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    {QUICK_AREAS.map(area => {
                      const target = (state?.nodes || []).find(n => n.name.toLowerCase().includes(area.match));
                      if (!target) return null;
                      const isNear = Number(nodeId) === target.id;
                      return (
                        <button
                          key={area.label}
                          type="button"
                          onClick={() => applyExactPin(target.lat, target.lon, 15)}
                          className={`px-2.5 py-1 rounded-lg text-[10.5px] font-medium whitespace-nowrap border transition ${
                            isNear
                              ? 'bg-rose-500/15 border-rose-500/45 text-rose-700 dark:text-rose-200'
                              : 'bg-white dark:bg-white/[0.04] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300 hover:border-sky-400'
                          }`}
                        >
                          {area.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Pin Map Container (Expandable to Fullscreen) */}
                  <div className={pinMapFullscreen ? 'fixed inset-0 z-[4000] bg-slate-950 p-4 flex flex-col gap-3' : 'space-y-2'}>
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-slate-600 dark:text-slate-300 flex items-center gap-1.5 truncate">
                        <Navigation className="w-3 h-3 text-rose-500 flex-shrink-0" />
                        <span className="truncate">
                          Click or drag red pin anywhere in Lahore
                        </span>
                      </span>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <button
                          type="button"
                          onClick={() => setPinMapMode(m => (m === 'traffic' ? 'satellite' : 'traffic'))}
                          className="px-2 py-1 rounded-lg bg-white dark:bg-white/[0.08] border border-slate-200 dark:border-white/[0.12] text-slate-700 dark:text-slate-200 font-medium text-[10px]"
                        >
                          {pinMapMode === 'traffic' ? 'Satellite' : 'Streets'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPinMapFullscreen(f => !f)}
                          className="px-2 py-1 rounded-lg bg-white dark:bg-white/[0.08] border border-slate-200 dark:border-white/[0.12] text-slate-700 dark:text-slate-200 font-medium text-[10px] inline-flex items-center gap-1"
                        >
                          {pinMapFullscreen ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
                          <span>{pinMapFullscreen ? 'Done' : 'Expand'}</span>
                        </button>
                      </div>
                    </div>

                    <div
                      ref={mapElRef}
                      className={pinMapFullscreen
                        ? 'flex-1 w-full rounded-2xl overflow-hidden border border-white/15'
                        : 'h-[235px] w-full rounded-xl overflow-hidden border border-slate-200 dark:border-white/[0.1]'}
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] mono text-slate-600 dark:text-slate-300">
                      <span>
                        Pin: <strong className="text-rose-600 dark:text-rose-300">{pinnedCoords ? `${pinnedCoords.lat.toFixed(5)}, ${pinnedCoords.lon.toFixed(5)}` : '—'}</strong>
                      </span>
                      <span>
                        Road Entry: <strong className="text-sky-700 dark:text-sky-300">{selectedNode?.name || '—'}</strong> ({pinSnapDistKm.toFixed(2)} km)
                      </span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">Nearest Lahore Area</label>
                    <select value={nodeId} onChange={e => handleSelectArea(e.target.value)} className="w-full rm-input px-3 py-2 text-xs">
                      {(state?.nodes || []).map(n => <option key={n.id} value={n.id}>{n.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">People Affected</label>
                    <input type="number" min="0" value={people} onChange={e => setPeople(e.target.value)} className="w-full rm-input px-3 py-2 text-xs mono" />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1.5">Severity Level</label>
                  <div className="grid grid-cols-5 gap-1.5">
                    {sevBtns.map(([val, lbl, actCls]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setSeverity(val)}
                        className={`py-1.5 rounded-xl text-[11px] font-medium border transition ${severity === val ? actCls : 'border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.02] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'}`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] p-3 space-y-2">
                  <div>
                    <div className="text-xs font-medium text-slate-700 dark:text-slate-300">Injured people <span className="text-slate-500 font-normal">(optional — helps send the right help)</span></div>
                    <div className="text-[10.5px] text-slate-500">Leave blank if you don't know.</div>
                  </div>
                  {[
                    ['unconscious', 'How many are unconscious or not breathing?'],
                    ['bleeding', "How many are bleeding badly or can't walk?"],
                    ['trapped', 'How many are trapped (under debris, in a vehicle, ...)?'],
                  ].map(([key, q]) => (
                    <label key={key} className="flex items-center justify-between gap-3">
                      <span className="text-[11px] text-slate-600 dark:text-slate-400">{q}</span>
                      <input
                        type="number" min="0" placeholder="?"
                        value={callerInfo[key]}
                        onChange={e => setCallerInfo(c => ({ ...c, [key]: e.target.value }))}
                        className="w-16 rm-input px-2 py-1.5 text-xs mono text-right"
                      />
                    </label>
                  ))}
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">Situation Details</label>
                  <textarea rows={2} value={desc} onChange={e => setDesc(e.target.value)} className="w-full rm-input px-3 py-2 text-xs" placeholder="Describe landmark, floor/block, building name, or hazards..." />
                </div>

                <button
                  onClick={submitReport}
                  disabled={submitting}
                  className="w-full bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-500 hover:to-rose-400 text-white font-semibold rounded-xl py-3 text-xs shadow-lg shadow-rose-600/25 transition flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{submitting ? 'Auto-Dispatching Units...' : 'Send Emergency SOS (Instant Dispatch)'}</span>
                </button>
              </div>

              {/* Right: Citizen's Incidents List + Live Tracker */}
              <div className="lg:col-span-7 space-y-5">
                <div className="rm-surface rounded-3xl p-5 space-y-3 rm-anim">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Your Reported Incidents &amp; Tracking IDs</h2>
                    <span className="mono text-[11px] text-slate-500 dark:text-slate-400">Click any Tracking ID to inspect</span>
                  </div>

                  {!myReports.length ? (
                    <div className="text-xs text-slate-500 py-4 text-center">
                      You have not submitted any incidents yet. Pin a location and submit an SOS on the left for instant dispatch.
                    </div>
                  ) : (
                    <div className="grid sm:grid-cols-2 gap-2.5 max-h-56 overflow-y-auto pr-1">
                      {myReports.map(r => {
                        const isActive = trackedReport?.id === r.id;
                        const statusCls = r.status === 'approved'
                          ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 border-emerald-500/30'
                          : r.status === 'resolved'
                          ? 'text-sky-700 dark:text-sky-300 bg-sky-500/15 border-sky-500/30'
                          : 'text-rose-700 dark:text-rose-300 bg-rose-500/15 border-rose-500/30';
                        return (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => setSelectedTrk(r.tracking_id || String(r.id))}
                            className={`text-left rounded-2xl p-3 border transition-all flex items-center justify-between gap-2.5 ${
                              isActive
                                ? 'bg-sky-500/15 border-sky-400/55 shadow-md'
                                : 'bg-slate-50 dark:bg-white/[0.025] border-slate-200 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/[0.18]'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <IncidentIcon type={r.incident_type} size="sm" />
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">{r.incident_type}</div>
                                <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate">{r.location}</div>
                              </div>
                            </div>
                            <div className="flex flex-col items-end gap-1 flex-shrink-0">
                              <span className="mono text-[10.5px] font-bold text-sky-700 dark:text-sky-300 bg-sky-500/10 border border-sky-500/25 px-2 py-0.5 rounded-md">
                                {r.tracking_id || `#${r.id}`}
                              </span>
                              <span className={`mono text-[9.5px] uppercase px-1.5 py-0.5 rounded border ${statusCls}`}>
                                {r.status === 'approved' ? 'Dispatched' : r.status}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {renderTrackerPanel()}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
