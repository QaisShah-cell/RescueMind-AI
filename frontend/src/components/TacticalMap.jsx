import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Pause,
  Play,
  RotateCcw,
  Maximize2,
  Minimize2,
  CheckCircle2,
  Building2,
  Truck,
  Phone,
  Satellite,
  TrafficCone,
  Crosshair,
  ChevronDown,
  ChevronUp,
  Layers,
  ShieldPlus,
  Compass,
  Check,
  Ambulance,
} from 'lucide-react';
import IncidentIcon from './IncidentIcon';
import TriageBar from './TriageBar';
import { api, esc } from '../utils/api';
import {
  buildPolylineMetrics,
  createMapTileLayers,
  findNearestNodeId,
  getAStarRoadGeometryWithSegments,
  getCachedSegmentRoadGeometry,
  getSegmentRoadGeometry,
  preloadNetworkRoads,
  samplePolylineAtProgress,
} from '../utils/routing';
import {
  blockedRoadMarkerIcon,
  createVehicleDivIcon,
  declutterBlockLabels,
  hospitalMarkerIcon,
  incidentMarkerIcon,
  stationMarkerIcon,
} from '../utils/vehicles';

export default function TacticalMap({
  state,
  selectedId,
  onlyIncidentId = null,
  onSelectIncident,
  onResolveIncident,
  onConfirmTriage = null,
  onToggleTeam,
  onToggleRoad,
  onUpdateRoadTraffic,
  onOpenHospitals,
  compact = false,
  zoomTrigger = 0,
}) {
  const containerRef = useRef(null);
  const mapElRef = useRef(null);
  const mapRef = useRef(null);
  const layersRef = useRef({});
  const tileLayersRef = useRef(null);
  const seqRef = useRef(0);
  const lastRoadSigRef = useRef('');
  const lastRouteSigRef = useRef('');
  const lastZoomTriggerRef = useRef(-1);
  const initialCenteredRef = useRef(false);
  const simRef = useRef({ running: true, speed: 1, lastTs: 0, vehicles: {} });
  const layersPopoverRef = useRef(null);
  const blockLabelsRef = useRef([]); // blocked-road label markers, kept apart by declutterBlockLabels

  // Base map mode: Satellite or Traffic Streets
  const [baseLayer, setBaseLayer] = useState('satellite');

  // Clean by default: only show highlighted incident, its assigned unit(s), and its assigned hospital(s).
  // Users can click the "Layers" button to reveal a clean checkmark menu for full-city overlays.
  const [focusSelectedOnly, setFocusSelectedOnly] = useState(true);
  const [showAllHospitals, setShowAllHospitals] = useState(false);
  const [showAllStations, setShowAllStations] = useState(false);
  const [showRoads, setShowRoads] = useState(false);
  const [showBlockedRoads, setShowBlockedRoads] = useState(true);
  const [showNodes, setShowNodes] = useState(false);
  const [showLabels, setShowLabels] = useState(false);
  const [layersMenuOpen, setLayersMenuOpen] = useState(false);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hudCollapsed, setHudCollapsed] = useState(false);
  const [simRunning, setSimRunning] = useState(true);
  const [simSpeed, setSimSpeed] = useState(1);
  const [autoResolve, setAutoResolve] = useState(!onlyIncidentId);
  const [livePhases, setLivePhases] = useState({});

  const autoResolveRef = useRef(!onlyIncidentId);
  const onResolveRef = useRef(onResolveIncident);
  const resolvingIdsRef = useRef(new Set());
  const waitingIdsRef = useRef(new Set());

  useEffect(() => { autoResolveRef.current = autoResolve; }, [autoResolve]);
  useEffect(() => { onResolveRef.current = onResolveIncident; }, [onResolveIncident]);

  // Close layers popover on click outside or Escape, and handle Escape for fullscreen
  useEffect(() => {
    const onDocDown = (e) => {
      if (layersMenuOpen && layersPopoverRef.current && !layersPopoverRef.current.contains(e.target)) {
        setLayersMenuOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setLayersMenuOpen(false);
        if (isFullscreen && !document.fullscreenElement) setIsFullscreen(false);
      }
    };
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
      setTimeout(() => mapRef.current?.invalidateSize(), 120);
    };
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, [layersMenuOpen, isFullscreen]);

  useEffect(() => {
    const id = setTimeout(() => mapRef.current?.invalidateSize(), 140);
    return () => clearTimeout(id);
  }, [isFullscreen]);

  const toggleFullscreen = async () => {
    const el = containerRef.current;
    if (!el) return;
    if (!isFullscreen) {
      setIsFullscreen(true);
      try {
        if (el.requestFullscreen) await el.requestFullscreen();
      } catch {
        /* fallback CSS fullscreen remains active */
      }
    } else {
      setIsFullscreen(false);
      try {
        if (document.fullscreenElement && document.exitFullscreen) await document.exitFullscreen();
      } catch {
        /* ignore */
      }
    }
    setTimeout(() => mapRef.current?.invalidateSize(), 150);
  };

  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;
    const map = L.map(mapElRef.current, { preferCanvas: true, zoomControl: false }).setView([31.46, 74.29], 12);
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    const tiles = createMapTileLayers();
    tiles.satellite.addTo(map);
    tileLayersRef.current = tiles;

    layersRef.current = {
      road: L.layerGroup().addTo(map),
      route: L.layerGroup().addTo(map),
      station: L.layerGroup().addTo(map),
      marker: L.layerGroup().addTo(map),
      vehicle: L.layerGroup().addTo(map),
    };
    mapRef.current = map;

    let rafId = 0;
    let lastUiSync = 0;
    let lastDeclutter = 0;

    const tick = (ts) => {
      const sim = simRef.current;
      if (!sim.lastTs) sim.lastTs = ts;
      const dt = Math.min(0.1, (ts - sim.lastTs) / 1000);
      sim.lastTs = ts;

      // Blocked-road labels: overlap changes with zoom / resize / redraw and Leaflet positions
      // markers asynchronously, so simply re-space them twice a second (cheap: a few labels).
      if (ts - lastDeclutter > 500) {
        lastDeclutter = ts;
        declutterBlockLabels(blockLabelsRef.current);
      }

      if (sim.running) {
        const stepDt = dt * sim.speed;
        const vehLayer = layersRef.current.vehicle;
        const perIncDone = {};

        // Step 1: Advance Primary Units (Rescue 1122 / Fire / Water / Direct Medical Ambulance) + Support Units
        Object.values(sim.vehicles)
          .filter(v => v.kind === 'rescue' || v.kind === 'support')
          .forEach(v => {
            if (v.rerouting) {
              if (!perIncDone[v.incId]) perIncDone[v.incId] = { readyResolve: false };
              perIncDone[v.incId].readyResolve = false;
              return;
            }
            let pos;
            let label = '';
            let color = v.kind === 'support' ? '#fb923c' : v.isMedicalDirect ? '#10b981' : '#38bdf8';

            if (v.isMedicalDirect) {
              // Single-ambulance end-to-end mission: Station -> Incident Pin -> Triage/Load -> Hospital
              if (v.phase === 'to_incident') {
                const dur = Math.max(4, v.metricsA.totalKm / 0.55);
                v.progress += stepDt / dur;
                if (v.progress >= 1) {
                  v.progress = 1;
                  v.phase = v.metricsB ? 'loading' : 'done';
                  v.timer = 0;
                  v.pastTrailPts = [];
                }
                pos = samplePolylineAtProgress(v.metricsA, v.progress, v.laneOffset);
                v.curPtIdx = pos.ptIdx;
                const remKm = Math.max(0, v.metricsA.totalKm * (1 - v.progress)).toFixed(1);
                if (v.reroutedFlash > 0) {
                  v.reroutedFlash = Math.max(0, v.reroutedFlash - dt);
                  label = `AMB REROUTED · ${remKm}km`;
                  color = '#f59e0b';
                } else {
                  label = `AMB (${esc(v.unitName)}) · ${remKm}km`;
                  color = '#34d399';
                }
                if (v.trail) {
                  const activeSlice = v.metricsA.pts.slice(0, Math.max(2, pos.ptIdx + 2));
                  v.trail.setLatLngs([...(v.pastTrailPts || []), ...activeSlice]);
                }
              } else if (v.phase === 'loading') {
                v.timer += stepDt;
                pos = samplePolylineAtProgress(v.metricsA, 1, v.laneOffset);
                label = `AMB · BOARDING (${v.reservedBeds || 1}b)`;
                color = '#fbbf24';
                if (v.timer >= 1.8) {
                  v.phase = v.metricsB ? 'to_hospital' : 'done';
                  v.progress = 0;
                  v.curPtIdx = 0;
                  v.pastTrailPts = [];
                }
              } else if (v.phase === 'to_hospital' && v.metricsB) {
                const dur = Math.max(4, v.metricsB.totalKm / 0.55);
                v.progress += stepDt / dur;
                if (v.progress >= 1) {
                  v.progress = 1;
                  v.phase = 'arrived';
                  v.timer = 0;
                }
                pos = samplePolylineAtProgress(v.metricsB, v.progress, v.laneOffset);
                v.curPtIdx = pos.ptIdx;
                const remKm = Math.max(0, v.metricsB.totalKm * (1 - v.progress)).toFixed(1);
                if (v.reroutedFlash > 0) {
                  v.reroutedFlash = Math.max(0, v.reroutedFlash - dt);
                  label = `-> ${esc(v.hospShort)} DETOUR · ${remKm}km`;
                  color = '#f59e0b';
                } else {
                  label = `-> ${esc(v.hospShort)} · ${remKm}km`;
                  color = '#10b981';
                }
                if (v.trail) {
                  const activeSlice = v.metricsB.pts.slice(0, Math.max(2, pos.ptIdx + 2));
                  v.trail.setLatLngs([...(v.pastTrailPts || []), ...activeSlice]);
                }
              } else {
                v.timer += stepDt;
                pos = samplePolylineAtProgress(v.metricsB || v.metricsA, 1, v.laneOffset);
                label = v.hospShort ? `Admitted @ ${esc(v.hospShort)}` : `${esc(v.unitName)} · COMPLETE`;
                color = '#10b981';
              }

              if (pos) {
                v.curLat = pos.lat;
                v.curLon = pos.lon;
                if (v.marker && vehLayer) {
                  v.marker.setLatLng([pos.lat, pos.lon]);
                  v.marker.setIcon(createVehicleDivIcon(v.vehicleType, pos.bearingDeg, label, color));
                }
              }

              if (!perIncDone[v.incId]) perIncDone[v.incId] = { readyResolve: true };
              const finished = v.metricsB ? (v.phase === 'arrived' && v.timer >= 1.2) : (v.phase === 'done');
              if (!finished) perIncDone[v.incId].readyResolve = false;
              return;
            }

            // Standard Rescue-First mission (Earthquake / Fire / Collapse / Flood)
            if (v.phase === 'to_incident') {
              const dur = Math.max(4, v.metricsA.totalKm / 0.55);
              v.progress += stepDt / dur;
              if (v.progress >= 1) {
                v.progress = 1;
                v.phase = 'on_scene';
                v.timer = 0;
              }
              pos = samplePolylineAtProgress(v.metricsA, v.progress, v.laneOffset);
              v.curPtIdx = pos.ptIdx;
              const remKm = Math.max(0, v.metricsA.totalKm * (1 - v.progress)).toFixed(1);
              if (v.reroutedFlash > 0) {
                v.reroutedFlash = Math.max(0, v.reroutedFlash - dt);
                label = `REROUTED · ${remKm}km`;
                color = '#f59e0b';
              } else {
                label = `${esc(v.unitName)} · ${remKm}km`;
              }
              if (v.trail) {
                const activeSlice = v.metricsA.pts.slice(0, Math.max(2, pos.ptIdx + 2));
                v.trail.setLatLngs([...(v.pastTrailPts || []), ...activeSlice]);
              }
            } else if (v.phase === 'on_scene') {
              v.timer += stepDt;
              pos = samplePolylineAtProgress(v.metricsA, 1, v.laneOffset);
              label = `${esc(v.unitName)} · RESCUING`;
              color = '#f43f5e';
              if (v.timer >= 2.6) v.phase = 'done';
            } else {
              pos = samplePolylineAtProgress(v.metricsA, 1, v.laneOffset);
              label = `${esc(v.unitName)} · SECURED`;
              color = '#10b981';
            }

            if (pos) {
              v.curLat = pos.lat;
              v.curLon = pos.lon;
              if (v.marker && vehLayer) {
                v.marker.setLatLng([pos.lat, pos.lon]);
                v.marker.setIcon(createVehicleDivIcon(v.vehicleType, pos.bearingDeg, label, color));
              }
            }

            if (!perIncDone[v.incId]) perIncDone[v.incId] = { readyResolve: true };
            if (v.phase !== 'done') perIncDone[v.incId].readyResolve = false;
          });

        // Step 2: Advance Hospital Ambulances (only spawned for non-medical-only disasters OR fallback if no team)
        Object.values(sim.vehicles)
          .filter(v => v.kind === 'ambulance')
          .forEach(v => {
            if (v.rerouting) {
              if (!perIncDone[v.incId]) perIncDone[v.incId] = { readyResolve: false };
              perIncDone[v.incId].readyResolve = false;
              return;
            }
            const rescueUnit = sim.vehicles[`rescue-${v.incId}`];
            const rescueFinished = !rescueUnit || rescueUnit.phase === 'done';

            let pos;
            let label = '';
            let color = '#10b981';
            // Patients carried on this trip: every ambulance seats 2.
            const tripCap = (v.ambCount || 1) * 2;
            const tripLoad = Math.max(1, Math.min(tripCap, (v.reservedBeds || 1) - ((v.trip || 1) - 1) * tripCap));
            const tripTag = (v.trips || 1) > 1 ? ` · TRIP ${v.trip}/${v.trips}` : '';

            if (v.phase === 'to_incident') {
              const dur = Math.max(4, v.metricsA.totalKm / 0.52);
              v.progress += stepDt / dur;
              if (v.progress >= 1) {
                v.progress = 1;
                v.phase = rescueFinished ? 'loading' : 'waiting_rescue';
                v.timer = 0;
                v.pastTrailPts = [];
              }
              pos = samplePolylineAtProgress(v.metricsA, v.progress, v.laneOffset);
              v.curPtIdx = pos.ptIdx;
              const remKm = Math.max(0, v.metricsA.totalKm * (1 - v.progress)).toFixed(1);
              if (v.reroutedFlash > 0) {
                v.reroutedFlash = Math.max(0, v.reroutedFlash - dt);
                label = `AMB REROUTED · ${remKm}km`;
                color = '#f59e0b';
              } else {
                label = `AMB x${v.ambCount || 1} (${esc(v.hospShort)}) · ${remKm}km${tripTag}`;
                color = '#34d399';
              }
              if (v.trail) {
                const activeSlice = v.metricsA.pts.slice(0, Math.max(2, pos.ptIdx + 2));
                v.trail.setLatLngs([...(v.pastTrailPts || []), ...activeSlice]);
              }
            } else if (v.phase === 'waiting_rescue') {
              pos = samplePolylineAtProgress(v.metricsA, 1, v.laneOffset);
              if (rescueFinished) {
                v.phase = 'loading';
                v.timer = 0;
                label = `AMB · LOADING ${tripLoad} PTS${tripTag}`;
                color = '#f59e0b';
              } else if (rescueUnit?.phase === 'on_scene') {
                label = 'AMB · 1122 EXTRACTING';
                color = '#f59e0b';
              } else {
                label = 'AMB · AWAITING 1122';
                color = '#f59e0b';
              }
            } else if (v.phase === 'loading') {
              if (!rescueFinished) {
                v.phase = 'waiting_rescue';
                pos = samplePolylineAtProgress(v.metricsA, 1, v.laneOffset);
                label = 'AMB · AWAITING 1122';
                color = '#f59e0b';
              } else {
                v.timer += stepDt;
                pos = samplePolylineAtProgress(v.metricsA, 1, v.laneOffset);
                label = `AMB · LOADING ${tripLoad} PTS${tripTag}`;
                color = '#fbbf24';
                if (v.timer >= 1.6) {
                  v.phase = 'to_hospital';
                  v.progress = 0;
                  v.curPtIdx = 0;
                  v.pastTrailPts = [];
                }
              }
            } else if (v.phase === 'to_hospital') {
              const dur = Math.max(4, v.metricsB.totalKm / 0.52);
              v.progress += stepDt / dur;
              if (v.progress >= 1) {
                v.progress = 1;
                v.phase = 'arrived';
                v.timer = 0;
              }
              pos = samplePolylineAtProgress(v.metricsB, v.progress, v.laneOffset);
              v.curPtIdx = pos.ptIdx;
              const remKm = Math.max(0, v.metricsB.totalKm * (1 - v.progress)).toFixed(1);
              if (v.reroutedFlash > 0) {
                v.reroutedFlash = Math.max(0, v.reroutedFlash - dt);
                label = `-> ${esc(v.hospShort)} DETOUR · ${remKm}km`;
                color = '#f59e0b';
              } else {
                label = `-> ${esc(v.hospShort)} · ${tripLoad} PTS · ${remKm}km${tripTag}`;
                color = '#10b981';
              }
              if (v.trail) {
                const activeSlice = v.metricsB.pts.slice(0, Math.max(2, pos.ptIdx + 2));
                v.trail.setLatLngs([...(v.pastTrailPts || []), ...activeSlice]);
              }
            } else {
              pos = samplePolylineAtProgress(v.metricsB, 1, v.laneOffset);
              label = `${tripLoad} admitted @ ${esc(v.hospShort)}${tripTag}`;
              color = '#10b981';
              v.timer += stepDt;
              // More patients left on scene: drive back (hospital -> incident route) for the next trip.
              if (v.timer >= 1.2 && (v.trip || 1) < (v.trips || 1)) {
                v.trip = (v.trip || 1) + 1;
                v.phase = 'to_incident';
                v.progress = 0;
                v.curPtIdx = 0;
                v.timer = 0;
                v.pastTrailPts = [];
              }
            }

            if (pos) {
              v.curLat = pos.lat;
              v.curLon = pos.lon;
              if (v.marker && vehLayer) {
                v.marker.setLatLng([pos.lat, pos.lon]);
                v.marker.setIcon(createVehicleDivIcon(v.vehicleType, pos.bearingDeg, label, color));
              }
            }

            if (!perIncDone[v.incId]) perIncDone[v.incId] = { readyResolve: true };
            if (v.phase !== 'arrived' || v.timer < 1.2 || (v.trip || 1) < (v.trips || 1)) {
              perIncDone[v.incId].readyResolve = false;
            }
          });

        if (autoResolveRef.current && onResolveRef.current) {
          Object.entries(perIncDone).forEach(([incIdStr, st]) => {
            const incId = Number(incIdStr);
            if (st.readyResolve && !resolvingIdsRef.current.has(incId) && !waitingIdsRef.current.has(incId)) {
              resolvingIdsRef.current.add(incId);
              onResolveRef.current(incId);
            }
          });
        }

        if (ts - lastUiSync > 120) {
          lastUiSync = ts;
          const snapshot = {};
          Object.values(sim.vehicles).forEach(v => {
            if (v.kind === 'rescue') {
              const cur = snapshot[v.incId] || {};
              if (v.isMedicalDirect) {
                cur.medicalDirect = true;
                if (v.phase === 'to_incident') {
                  cur.rescueText = `${v.unitName} en route (${Math.round(v.progress * 100)}%)`;
                  cur.rescuePct = Math.round(v.progress * 50);
                  cur.ambText = 'Direct single-ambulance dispatch';
                } else if (v.phase === 'loading') {
                  cur.rescueText = `${v.unitName} on scene — stabilizing`;
                  cur.rescuePct = 55;
                  cur.ambText = 'Boarding patient(s) for hospital';
                } else if (v.phase === 'to_hospital') {
                  cur.rescueText = `Transporting to ${v.hospShort} (${Math.round(v.progress * 100)}%)`;
                  cur.rescuePct = 55 + Math.round(v.progress * 45);
                  cur.ambText = `En route to ${v.hospShort}`;
                } else {
                  cur.rescueText = `Admitted @ ${v.hospShort || 'Scene Secured'}`;
                  cur.rescuePct = 100;
                  cur.ambText = 'Patient handed over to ER';
                }
              } else {
                cur.rescueText = v.phase === 'to_incident'
                  ? `${v.unitName} en route (${Math.round(v.progress * 100)}%)`
                  : v.phase === 'on_scene' ? `${v.unitName} extracting casualties` : `${v.unitName} scene secured`;
                cur.rescuePct = v.phase === 'to_incident' ? Math.round(v.progress * 100) : 100;
              }
              snapshot[v.incId] = cur;
            } else if (v.kind === 'ambulance') {
              const cur = snapshot[v.incId] || {};
              cur.ambCount = (cur.ambCount || 0) + 1;
              if (v.phase === 'to_incident') cur.ambText = `Ambulance staging (${Math.round(v.progress * 100)}%)`;
              else if (v.phase === 'waiting_rescue') cur.ambText = 'Standby — waiting for Rescue 1122 extraction';
              else if (v.phase === 'loading') cur.ambText = 'Loading rescued casualties';
              else if (v.phase === 'to_hospital') cur.ambText = `Transporting to hospital (${Math.round(v.progress * 100)}%)`;
              else cur.ambText = cur.ambText || 'Admitted to hospital';
              snapshot[v.incId] = cur;
            }
          });
          setLivePhases(snapshot);
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    const resizeObs = new ResizeObserver(() => map.invalidateSize());
    resizeObs.observe(mapElRef.current);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObs.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  const switchBaseLayer = (key) => {
    const map = mapRef.current;
    const tiles = tileLayersRef.current;
    if (!map || !tiles || baseLayer === key) return;
    map.removeLayer(tiles[baseLayer]);
    tiles[key].addTo(map);
    setBaseLayer(key);
  };

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !state) return;

    const nodes = Object.fromEntries((state.nodes || []).map(n => [n.id, n]));
    const { road: roadLayer, route: routeLayer, station: stationLayer, marker: markerLayer, vehicle: vehicleLayer } = layersRef.current;

    const isEdgeBlocked = (aId, bId) => {
      if (!aId || !bId || aId === bId) return false;
      const matches = (state.roads || []).filter(
        r => (r.node_a === aId && r.node_b === bId) || (r.node_a === bId && r.node_b === aId)
      );
      if (!matches.length) return false;
      return matches.every(r => Boolean(r.blocked));
    };

    const buildExactPositionDetour = async (v, curMetrics, goalNodeId, finalExtraPt = null, fallbackPts = []) => {
      const curPts = curMetrics.pts || [];
      if (!curPts.length) return buildPolylineMetrics(fallbackPts);

      const ptIdx = Math.min(Math.max(0, v.curPtIdx || 0), curPts.length - 1);
      const curPos = [v.curLat, v.curLon];
      const segs = curMetrics.segBoundaries || [];
      const curSeg = segs.find(s => ptIdx >= s.startIdx && ptIdx <= s.endIdx) || null;

      const drivenSlice = curPts.slice(0, ptIdx + 1);
      v.pastTrailPts = [...(v.pastTrailPts || []), ...drivenSlice, curPos];

      let pivotNodeId = null;
      let prefixPts = [];
      let prefixSeg = null;

      if (curSeg && curSeg.toNodeId && curSeg.fromNodeId) {
        if (isEdgeBlocked(curSeg.fromNodeId, curSeg.toNodeId)) {
          prefixPts = curPts.slice(curSeg.startIdx, ptIdx + 1).reverse();
          pivotNodeId = curSeg.fromNodeId;
          prefixSeg = { fromNodeId: curSeg.toNodeId, toNodeId: pivotNodeId };
        } else {
          prefixPts = curPts.slice(ptIdx + 1, curSeg.endIdx + 1);
          pivotNodeId = curSeg.toNodeId;
          prefixSeg = { fromNodeId: curSeg.fromNodeId, toNodeId: pivotNodeId };
        }
      } else if (curSeg && curSeg.toNodeId) {
        prefixPts = curPts.slice(ptIdx + 1, curSeg.endIdx + 1);
        pivotNodeId = curSeg.toNodeId;
        prefixSeg = { fromNodeId: null, toNodeId: pivotNodeId };
      } else {
        pivotNodeId = findNearestNodeId(v.curLat, v.curLon, state.nodes);
        if (pivotNodeId && nodes[pivotNodeId]) {
          prefixPts = await getSegmentRoadGeometry(v.curLat, v.curLon, nodes[pivotNodeId].lat, nodes[pivotNodeId].lon);
          prefixPts = prefixPts.slice(1);
        }
      }

      if (!pivotNodeId) return buildPolylineMetrics([curPos, ...fallbackPts.slice(1)]);

      try {
        let restPts = [];
        let restSegs = [];
        if (pivotNodeId !== goalNodeId) {
          const detour = await api(`/api/route?start_node=${pivotNodeId}&goal_node=${goalNodeId}`, 'GET', null, 'none');
          const restGeo = await getAStarRoadGeometryWithSegments(detour.path, detour.coords, 1);
          restPts = restGeo.pts;
          restSegs = restGeo.segBoundaries;
        }

        const stitchedPts = [curPos, ...prefixPts];
        const stitchedSegs = [];
        if (prefixSeg && stitchedPts.length > 1) {
          stitchedSegs.push({
            fromNodeId: prefixSeg.fromNodeId,
            toNodeId: prefixSeg.toNodeId,
            startIdx: 0,
            endIdx: stitchedPts.length - 1,
          });
        }

        if (restPts.length >= 2) {
          const offset = stitchedPts.length - 1;
          stitchedPts.push(...restPts.slice(1));
          restSegs.forEach(s => {
            stitchedSegs.push({
              fromNodeId: s.fromNodeId,
              toNodeId: s.toNodeId,
              startIdx: s.startIdx + offset,
              endIdx: s.endIdx + offset,
            });
          });
        }

        if (finalExtraPt) {
          const last = stitchedPts[stitchedPts.length - 1];
          if (!last || Math.abs(last[0] - finalExtraPt[0]) > 1e-4 || Math.abs(last[1] - finalExtraPt[1]) > 1e-4) {
            const tail = await getSegmentRoadGeometry(last[0], last[1], finalExtraPt[0], finalExtraPt[1]);
            const tailStart = stitchedPts.length - 1;
            stitchedPts.push(...tail.slice(1));
            stitchedSegs.push({
              fromNodeId: goalNodeId,
              toNodeId: null,
              startIdx: tailStart,
              endIdx: stitchedPts.length - 1,
            });
          }
        }

        return buildPolylineMetrics(stitchedPts, stitchedSegs);
      } catch {
        return buildPolylineMetrics([curPos, ...prefixPts, ...fallbackPts.slice(1)]);
      }
    };

    const draw = async () => {
      const seq = ++seqRef.current;

      // 1. Road Network Layer (renders synchronously from cache & upgrades progressively via OSRM)
      const roadSig = `${showRoads}|${showBlockedRoads}|${baseLayer}|` + (state.roads || []).map(r => `${r.id}:${r.blocked}:${r.traffic}`).join(',');
      if (roadSig !== lastRoadSigRef.current) {
        lastRoadSigRef.current = roadSig;
        roadLayer.clearLayers();
        blockLabelsRef.current = [];

        const roadsToDraw = (state.roads || []).filter(r => showRoads || (showBlockedRoads && r.blocked));
        if (roadsToDraw.length > 0) {
          if (showRoads) {
            preloadNetworkRoads(state.roads, nodes, () => {
              lastRoadSigRef.current = '';
              draw();
            });
          }

          roadsToDraw.forEach(r => {
            const na = nodes[r.node_a];
            const nb = nodes[r.node_b];
            if (!na || !nb) return;
            const pts = getCachedSegmentRoadGeometry(na.lat, na.lon, nb.lat, nb.lon);
            if (pts.length < 2) return;

            const isTrafficView = baseLayer === 'traffic';
            const color = r.blocked
              ? '#f43f5e'
              : r.traffic >= 1.5
              ? (isTrafficView ? '#ef4444' : 'rgba(239,68,68,0.82)')
              : r.traffic >= 1.2
              ? (isTrafficView ? '#f59e0b' : 'rgba(251,191,36,0.75)')
              : (isTrafficView ? '#10b981' : 'rgba(56,189,248,0.58)');

            // Dark casing for crisp contrast on satellite/light maps
            L.polyline(pts, {
              color: '#020617',
              weight: r.blocked ? 7 : isTrafficView ? 5 : 3.8,
              opacity: r.blocked ? 0.65 : 0.45,
            }).addTo(roadLayer);

            const line = L.polyline(pts, {
              color,
              weight: r.blocked ? 4.5 : isTrafficView ? 3 : 2.1,
              opacity: r.blocked ? 0.96 : 0.88,
              dashArray: r.blocked ? '10, 8' : null,
            }).bindTooltip(
              `${r.name} · ${r.distance_km}km · Traffic ×${r.traffic}${r.blocked ? ' [BLOCKED]' : r.traffic >= 1.5 ? ' [HEAVY]' : r.traffic >= 1.2 ? ' [MODERATE]' : ' [CLEAR]'}`,
              { sticky: true }
            );

            if (onToggleRoad || onUpdateRoadTraffic) {
              const pop = document.createElement('div');
              pop.className = 'text-xs p-1 space-y-2 min-w-[185px]';
              pop.innerHTML = `
                <div class="font-semibold ${r.blocked ? 'text-rose-500 dark:text-rose-400' : 'text-slate-900 dark:text-white'}">${esc(r.name)}</div>
                <div class="text-slate-600 dark:text-slate-400 text-[11px]">${esc(r.a_name)} ↔ ${esc(r.b_name)} · ${r.distance_km} km · ×${r.traffic}</div>
              `;
              if (onUpdateRoadTraffic) {
                const tRow = document.createElement('div');
                tRow.className = 'flex items-center gap-1';
                [[1.0, 'Clear'], [1.4, 'Mod'], [2.2, 'Heavy']].forEach(([val, lbl]) => {
                  const tb = document.createElement('button');
                  tb.className = `px-2 py-0.5 rounded text-[10px] font-semibold border ${Math.abs(r.traffic - val) < 0.2 ? 'bg-sky-600 text-white border-sky-500' : 'bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-white/15'}`;
                  tb.textContent = `${lbl}`;
                  tb.onclick = () => { map.closePopup(); onUpdateRoadTraffic(r.id, val); };
                  tRow.appendChild(tb);
                });
                pop.appendChild(tRow);
              }
              if (onToggleRoad) {
                const btn = document.createElement('button');
                btn.className = `w-full px-2.5 py-1.5 text-white rounded-lg text-[11px] font-semibold ${r.blocked ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-rose-600 hover:bg-rose-500'}`;
                btn.textContent = r.blocked ? 'Reopen Road' : 'Block Road';
                btn.onclick = () => { map.closePopup(); onToggleRoad(r.id); };
                pop.appendChild(btn);
              }
              line.bindPopup(pop);
            }
            line.addTo(roadLayer);

            if (r.blocked && showBlockedRoads && pts.length >= 2) {
              const mid = pts[Math.floor(pts.length / 2)];
              const bMarker = L.marker(mid, { icon: blockedRoadMarkerIcon(r.name), zIndexOffset: 500 });
              if (onToggleRoad) bMarker.on('click', () => onToggleRoad(r.id));
              bMarker.addTo(roadLayer);
              blockLabelsRef.current.push(bMarker);
            }
          });
        }
      }

      // 2. Plan / Routes / Markers / Vehicles
      const visiblePlan = onlyIncidentId
        ? (state.plan || []).filter(p => p.incident.id === onlyIncidentId)
        : (state.plan || []);

      // Incidents whose remaining patients have no bed yet: never auto-resolve them.
      waitingIdsRef.current = new Set(
        visiblePlan.filter(p => (p.waiting_for_bed || 0) > 0 && !(p.hospitals || []).length).map(p => p.incident.id)
      );

      const effectiveSel = visiblePlan.find(p => p.incident.id === selectedId)
        ? selectedId
        : (visiblePlan.length ? visiblePlan[0].incident.id : null);

      const routeSig = JSON.stringify({
        sel: effectiveSel,
        onlyIncidentId,
        showLabels,
        showAllStations,
        showAllHospitals,
        showNodes,
        focusSelectedOnly,
        zoomTrigger,
        blocked: (state.roads || []).filter(r => r.blocked).map(r => r.id),
        plan: visiblePlan.map(p => [
          p.incident.id, p.incident.lat, p.incident.lon, p.medical_only,
          p.team?.id, p.team_route?.path,
          p.support_team?.id, p.support_team_route?.path,
          (p.hospitals || []).map(h => [h.id, h.to_incident_route?.path, h.reserved]),
        ]),
        teams: (state.teams || []).map(t => [t.id, t.available, t.station_name, t.assignment_status]),
        hosps: (state.hospitals || []).map(h => [h.id, h.occupied_beds, h.total_beds, h.lat, h.lon]),
      });

      if (routeSig === lastRouteSigRef.current) return;

      const planGeoms = await Promise.all(visiblePlan.map(async p => {
        const tGeo = p.team_route
          ? await getAStarRoadGeometryWithSegments(
              p.team_route.coord_node_ids || p.team_route.path,
              p.team_route.coords,
              1
            )
          : null;
        const supGeo = p.support_team_route
          ? await getAStarRoadGeometryWithSegments(
              p.support_team_route.coord_node_ids || p.support_team_route.path,
              p.support_team_route.coords,
              -1
            )
          : null;
        const hospGeoms = await Promise.all((p.hospitals || []).map(async (h, idx) => {
          return {
            h,
            toIncGeo: h.to_incident_route
              ? await getAStarRoadGeometryWithSegments(
                  h.to_incident_route.coord_node_ids || [null, ...h.to_incident_route.path],
                  h.to_incident_route.coords,
                  -1 - idx * 0.4
                )
              : null,
            toHospGeo: h.to_hospital_route
              ? await getAStarRoadGeometryWithSegments(
                  h.to_hospital_route.coord_node_ids || [...h.to_hospital_route.path, null],
                  h.to_hospital_route.coords,
                  -1 - idx * 0.4
                )
              : null,
          };
        }));
        return { p, tGeo, supGeo, hospGeoms };
      }));
      if (seq !== seqRef.current) return;
      lastRouteSigRef.current = routeSig;

      routeLayer.clearLayers();
      stationLayer.clearLayers();
      markerLayer.clearLayers();

      // Road Intersection Nodes (only shown when user checks Road Intersections)
      if (showNodes) {
        (state.nodes || []).forEach(n => {
          L.circleMarker([n.lat, n.lon], {
            radius: 4, color: '#0ea5e9', fillColor: '#f8fafc', fillOpacity: 0.95, weight: 1.8,
          }).bindTooltip(n.name).addTo(stationLayer);
        });
      }

      // Highlighted incident(s) to render on map
      const renderedPlanGeoms = (focusSelectedOnly && !onlyIncidentId && effectiveSel)
        ? planGeoms.filter(x => x.p.incident.id === effectiveSel)
        : planGeoms;

      const highlightedTeamIds = new Set();
      const highlightedHospitalIds = new Set();
      renderedPlanGeoms.forEach(({ p }) => {
        if (p.team?.id) highlightedTeamIds.add(p.team.id);
        if (p.support_team?.id) highlightedTeamIds.add(p.support_team.id);
        (p.hospitals || []).forEach(h => highlightedHospitalIds.add(h.id));
      });

      let selBounds = [];
      let allBounds = [];

      renderedPlanGeoms.forEach(({ p, tGeo, supGeo, hospGeoms }) => {
        const isSel = p.incident.id === effectiveSel;

        if (tGeo?.pts?.length) {
          const lineCol = p.medical_only ? '#10b981' : '#38bdf8';
          L.polyline(tGeo.pts, { color: '#020617', weight: isSel ? 8 : 4, opacity: isSel ? 0.55 : 0.25 }).addTo(routeLayer);
          L.polyline(tGeo.pts, {
            color: lineCol,
            weight: isSel ? 5 : 2.5,
            opacity: isSel ? 0.96 : 0.45,
          }).addTo(routeLayer);
          allBounds = allBounds.concat(tGeo.pts);
          if (isSel) selBounds = selBounds.concat(tGeo.pts);
        }
        if (supGeo?.pts?.length) {
          L.polyline(supGeo.pts, {
            color: '#fb923c',
            weight: isSel ? 4.5 : 2,
            opacity: isSel ? 0.9 : 0.35,
            dashArray: '6, 5',
          }).addTo(routeLayer);
          allBounds = allBounds.concat(supGeo.pts);
          if (isSel) selBounds = selBounds.concat(supGeo.pts);
        }
        hospGeoms.forEach(({ toIncGeo, toHospGeo }) => {
          // For medical_only with assigned team, only show the incident -> hospital transport leg (no duplicate ambulance incoming leg)
          const ptsList = [];
          if (!(p.medical_only && p.team) && toIncGeo?.pts?.length) {
            ptsList.push(toIncGeo.pts);
          }
          if (toHospGeo?.pts?.length) {
            ptsList.push(toHospGeo.pts);
          }
          ptsList.forEach(pts => {
            L.polyline(pts, { color: '#020617', weight: isSel ? 7 : 3.5, opacity: 0.45 }).addTo(routeLayer);
            L.polyline(pts, {
              color: '#10b981',
              weight: isSel ? 4.2 : 2,
              opacity: isSel ? 0.92 : 0.35,
              dashArray: isSel ? '9, 6' : '6, 6',
            }).addTo(routeLayer);
            allBounds = allBounds.concat(pts);
            if (isSel) selBounds = selBounds.concat(pts);
          });
        });
      });

      // Rescue / Fire / Medical Stations — ONLY show highlighted incident's station(s) unless "All Stations" checked
      const visibleTeams = showAllStations && !onlyIncidentId
        ? (state.teams || [])
        : (state.teams || []).filter(t => highlightedTeamIds.has(t.id));

      const stByNode = {};
      visibleTeams.forEach(t => {
        stByNode[t.node_id] = stByNode[t.node_id] || [];
        stByNode[t.node_id].push(t);
      });
      Object.entries(stByNode).forEach(([nid, list]) => {
        const n = nodes[nid];
        if (!n) return;
        list.forEach((t, idx) => {
          const isHigh = highlightedTeamIds.has(t.id);
          const m = L.marker([n.lat, n.lon], {
            icon: stationMarkerIcon(
              t.station_name || t.name,
              t.skills,
              t.available,
              t.assignment_status === 'dispatched' || isHigh,
              showLabels || (isHigh && !showAllStations),
              idx * 24
            ),
            zIndexOffset: isHigh ? 420 : 200,
          });
          m.bindTooltip(`${t.station_name} · ${t.name} (${t.assignment_status === 'dispatched' ? 'Dispatched' : t.available ? 'Ready' : 'Busy'})`);
          const popHtml = document.createElement('div');
          popHtml.className = 'text-xs p-1 space-y-1.5';
          popHtml.innerHTML = `
            <div class="font-semibold text-sky-600 dark:text-sky-300">${esc(t.station_name)}</div>
            <div class="text-slate-900 dark:text-white font-medium">${esc(t.name)}</div>
            <div class="text-slate-600 dark:text-slate-400">Lead: ${esc(t.lead_name)} (${esc(t.lead_phone)})</div>
            <div class="text-slate-600 dark:text-slate-400">${esc(t.location)} · ${esc(t.skills)}</div>
          `;
          if (onToggleTeam) {
            const btn = document.createElement('button');
            btn.className = 'px-2.5 py-1 bg-sky-600 hover:bg-sky-500 text-white rounded-md text-[11px] font-medium';
            btn.textContent = t.available ? 'Mark Busy' : 'Mark Ready';
            btn.onclick = () => onToggleTeam(t.id);
            popHtml.appendChild(btn);
          }
          m.bindPopup(popHtml).addTo(stationLayer);
        });
      });

      // Hospitals — ONLY show highlighted incident's assigned hospital(s) unless "All Hospitals" checked
      const visibleHospitals = showAllHospitals && !onlyIncidentId
        ? (state.hospitals || [])
        : (state.hospitals || []).filter(h => highlightedHospitalIds.has(h.id));

      visibleHospitals.forEach(h => {
        const free = h.total_beds - h.occupied_beds;
        const isAlloc = highlightedHospitalIds.has(h.id);
        const m = L.marker([h.lat, h.lon], {
          icon: hospitalMarkerIcon(h.name, free, showLabels || isAlloc, isAlloc),
          zIndexOffset: isAlloc ? 480 : 250,
        });
        m.bindTooltip(`${h.name} · ${free}/${h.total_beds} beds free`);
        const popHtml = document.createElement('div');
        popHtml.className = 'text-xs p-1 space-y-1.5';
        popHtml.innerHTML = `
          <div class="font-semibold text-emerald-700 dark:text-emerald-300">${esc(h.name)}</div>
          <div class="text-slate-700 dark:text-slate-300">${esc(h.location)} · ${free}/${h.total_beds} beds free</div>
        `;
        if (onOpenHospitals) {
          const btn = document.createElement('button');
          btn.className = 'px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-md text-[11px] font-medium';
          btn.textContent = 'Manage Beds';
          btn.onclick = () => onOpenHospitals();
          popHtml.appendChild(btn);
        }
        m.bindPopup(popHtml).addTo(markerLayer);
      });

      // Incident Markers (placed at EXACT pinned coordinates!)
      renderedPlanGeoms.forEach(({ p }) => {
        const n = nodes[p.incident.node_id];
        const incLat = p.incident.lat ?? n?.lat;
        const incLon = p.incident.lon ?? n?.lon;
        if (incLat == null || incLon == null) return;
        const isSel = p.incident.id === effectiveSel;
        const m = L.marker([incLat, incLon], {
          icon: incidentMarkerIcon(p.rank, p.incident.incident_type, showLabels, isSel),
          zIndexOffset: 680,
        });
        const popHtml = document.createElement('div');
        popHtml.className = 'text-xs p-1 space-y-1.5';
        popHtml.innerHTML = `
          <div class="font-semibold text-rose-600 dark:text-rose-400">#${p.rank} ${esc(p.incident.incident_type)} ${p.incident.tracking_id ? `(${esc(p.incident.tracking_id)})` : ''}</div>
          <div class="text-slate-700 dark:text-slate-300">${esc(p.incident.location)} · ${p.incident.people} affected · P${p.score}</div>
          <div class="mono text-[10px] text-slate-500">${Number(incLat).toFixed(4)}, ${Number(incLon).toFixed(4)}</div>
        `;
        if (onResolveIncident) {
          const btn = document.createElement('button');
          btn.className = 'px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-white rounded-md text-[11px] font-medium';
          btn.textContent = 'Mark Resolved';
          btn.onclick = () => onResolveIncident(p.incident.id);
          popHtml.appendChild(btn);
        }
        m.bindPopup(popHtml);
        if (onSelectIncident) m.on('click', () => onSelectIncident(p.incident.id));
        m.addTo(markerLayer);
        allBounds.push([incLat, incLon]);
        if (isSel) selBounds.push([incLat, incLon]);
      });

      // 3. Live Moving Vehicle Simulation
      const sim = simRef.current;
      const activeKeys = new Set();

      for (const { p, tGeo, supGeo, hospGeoms } of renderedPlanGeoms) {
        const incId = p.incident.id;
        const n = nodes[p.incident.node_id];
        const incLat = p.incident.lat ?? n?.lat;
        const incLon = p.incident.lon ?? n?.lon;
        const incExtraPt = incLat != null && incLon != null ? [incLat, incLon] : null;
        const primaryHospGeom = hospGeoms[0];
        const isMedicalDirect = Boolean(p.medical_only && p.team);

        // Primary Rescue or Direct Medical Ambulance
        if (p.team && tGeo?.pts && tGeo.pts.length >= 2) {
          const key = `rescue-${incId}`;
          activeKeys.add(key);
          const hospId = primaryHospGeom?.h?.id || null;
          const hospShort = primaryHospGeom?.h?.name?.replace(' Hospital', '').replace(' Teaching', '') || '';
          const rSig = JSON.stringify([
            p.team.id,
            p.team_route.path,
            isMedicalDirect,
            hospId,
            primaryHospGeom?.h?.to_hospital_route?.path,
            incLat,
            incLon,
          ]);
          const existing = sim.vehicles[key];

          const hospMetricsB = isMedicalDirect && primaryHospGeom?.toHospGeo?.pts?.length >= 2
            ? buildPolylineMetrics(primaryHospGeom.toHospGeo.pts, primaryHospGeom.toHospGeo.segBoundaries)
            : null;

          if (!existing) {
            const metricsA = buildPolylineMetrics(tGeo.pts, tGeo.segBoundaries);
            const pos = samplePolylineAtProgress(metricsA, 0, 12);
            const marker = L.marker([pos.lat, pos.lon], {
              icon: createVehicleDivIcon(p.team.vehicle_type, pos.bearingDeg, esc(p.team.name), isMedicalDirect ? '#10b981' : '#38bdf8'),
              zIndexOffset: 1000,
            }).addTo(vehicleLayer);
            const trail = L.polyline([[pos.lat, pos.lon]], {
              color: isMedicalDirect ? '#34d399' : '#facc15',
              weight: 4,
              opacity: 0.9,
            }).addTo(vehicleLayer);

            sim.vehicles[key] = {
              key, kind: 'rescue', incId,
              isMedicalDirect,
              teamId: p.team.id,
              unitName: p.team.name,
              vehicleType: p.team.vehicle_type,
              hospShort,
              reservedBeds: primaryHospGeom?.h?.reserved || p.beds_needed || 1,
              targetHospNodeId: primaryHospGeom?.h?.node_id || null,
              targetHospLat: primaryHospGeom?.h?.lat || null,
              targetHospLon: primaryHospGeom?.h?.lon || null,
              laneOffset: 12,
              phase: 'to_incident', progress: 0, timer: 0, reroutedFlash: 0, rerouting: false,
              curLat: pos.lat, curLon: pos.lon, curPtIdx: 0,
              pastTrailPts: [],
              metricsA,
              metricsB: hospMetricsB,
              rSig, marker, trail,
            };
          } else if (existing.rSig !== rSig) {
            existing.rSig = rSig;
            existing.isMedicalDirect = isMedicalDirect;
            existing.hospShort = hospShort;
            existing.reservedBeds = primaryHospGeom?.h?.reserved || p.beds_needed || 1;
            existing.targetHospNodeId = primaryHospGeom?.h?.node_id || null;
            existing.targetHospLat = primaryHospGeom?.h?.lat || null;
            existing.targetHospLon = primaryHospGeom?.h?.lon || null;

            if (existing.teamId !== p.team.id) {
              existing.teamId = p.team.id;
              existing.unitName = p.team.name;
              existing.vehicleType = p.team.vehicle_type;
              existing.metricsA = buildPolylineMetrics(tGeo.pts, tGeo.segBoundaries);
              existing.metricsB = hospMetricsB;
              existing.phase = 'to_incident';
              existing.progress = 0;
              existing.curPtIdx = 0;
              existing.pastTrailPts = [];
            } else if (existing.phase === 'to_incident' && existing.progress > 0.005) {
              existing.rerouting = true;
              existing.metricsA = await buildExactPositionDetour(existing, existing.metricsA, p.incident.node_id, incExtraPt, tGeo.pts);
              existing.metricsB = hospMetricsB;
              existing.progress = 0;
              existing.curPtIdx = 0;
              existing.reroutedFlash = 3.5;
              existing.rerouting = false;
            } else if (isMedicalDirect && existing.phase === 'to_hospital' && existing.progress > 0.005 && primaryHospGeom?.toHospGeo?.pts) {
              existing.rerouting = true;
              existing.metricsB = await buildExactPositionDetour(
                existing,
                existing.metricsB,
                primaryHospGeom.h.node_id,
                [primaryHospGeom.h.lat, primaryHospGeom.h.lon],
                primaryHospGeom.toHospGeo.pts
              );
              existing.progress = 0;
              existing.curPtIdx = 0;
              existing.reroutedFlash = 3.5;
              existing.rerouting = false;
            } else {
              existing.metricsA = buildPolylineMetrics(tGeo.pts, tGeo.segBoundaries);
              existing.metricsB = hospMetricsB;
            }
          }
        }

        // Secondary Support Vehicle (only for multi-hazard disasters)
        if (!isMedicalDirect && p.support_team && supGeo?.pts && supGeo.pts.length >= 2) {
          const key = `support-${incId}`;
          activeKeys.add(key);
          const rSig = JSON.stringify([p.support_team.id, p.support_team_route.path, incLat, incLon]);
          const existing = sim.vehicles[key];

          if (!existing) {
            const metricsA = buildPolylineMetrics(supGeo.pts, supGeo.segBoundaries);
            const pos = samplePolylineAtProgress(metricsA, 0, 24);
            const marker = L.marker([pos.lat, pos.lon], {
              icon: createVehicleDivIcon(p.support_team.vehicle_type, pos.bearingDeg, esc(p.support_team.name), '#fb923c'),
              zIndexOffset: 990,
            }).addTo(vehicleLayer);
            const trail = L.polyline([[pos.lat, pos.lon]], { color: '#fb923c', weight: 3.5, opacity: 0.85, dashArray: '4, 4' }).addTo(vehicleLayer);

            sim.vehicles[key] = {
              key, kind: 'support', incId,
              teamId: p.support_team.id,
              unitName: p.support_team.name,
              vehicleType: p.support_team.vehicle_type,
              laneOffset: 24,
              phase: 'to_incident', progress: 0, timer: 0, reroutedFlash: 0, rerouting: false,
              curLat: pos.lat, curLon: pos.lon, curPtIdx: 0,
              pastTrailPts: [],
              metricsA, rSig, marker, trail,
            };
          } else if (existing.rSig !== rSig) {
            existing.rSig = rSig;
            if (existing.phase === 'to_incident' && existing.progress > 0.005) {
              existing.rerouting = true;
              existing.metricsA = await buildExactPositionDetour(existing, existing.metricsA, p.incident.node_id, incExtraPt, supGeo.pts);
              existing.progress = 0;
              existing.curPtIdx = 0;
              existing.reroutedFlash = 3.5;
              existing.rerouting = false;
            }
          }
        }

        // Hospital Ambulances — ONLY spawned when NOT medical_only (rescue-first staging) OR fallback if no medical station team
        if (!isMedicalDirect) {
          for (let idx = 0; idx < hospGeoms.length; idx++) {
            const { h, toIncGeo, toHospGeo } = hospGeoms[idx];
            if (!toIncGeo?.pts || toIncGeo.pts.length < 2 || !toHospGeo?.pts || toHospGeo.pts.length < 2) continue;
            const key = `amb-${incId}-${h.id}`;
            activeKeys.add(key);
            const rSig = JSON.stringify([h.id, h.to_incident_route.path, h.to_hospital_route.path, incLat, incLon]);
            const existing = sim.vehicles[key];
            const laneOffset = -14 - idx * 10;
            const hospShort = h.name.replace(' Hospital', '').replace(' Teaching', '');

            // Patient counts can change without the route changing (triage confirmed, beds freed),
            // so keep them in sync on every plan update, not only when the route changes.
            if (existing) {
              existing.reservedBeds = h.reserved;
              existing.ambCount = h.ambulances || 1;
              existing.trips = h.trips || 1;
              existing.trip = Math.min(existing.trip || 1, existing.trips);
            }

            if (!existing) {
              const metricsA = buildPolylineMetrics(toIncGeo.pts, toIncGeo.segBoundaries);
              const metricsB = buildPolylineMetrics(toHospGeo.pts, toHospGeo.segBoundaries);
              const pos = samplePolylineAtProgress(metricsA, 0, laneOffset);
              const marker = L.marker([pos.lat, pos.lon], {
                icon: createVehicleDivIcon('ambulance', pos.bearingDeg, `AMB x${h.ambulances || 1} (${esc(hospShort)})`, '#10b981'),
                zIndexOffset: 980,
              }).addTo(vehicleLayer);
              const trail = L.polyline([[pos.lat, pos.lon]], { color: '#34d399', weight: 3.5, opacity: 0.85, dashArray: '5, 5' }).addTo(vehicleLayer);

              sim.vehicles[key] = {
                key, kind: 'ambulance', incId,
                hospId: h.id,
                hospShort, reservedBeds: h.reserved,
                ambCount: h.ambulances || 1, trips: h.trips || 1, trip: 1,
                vehicleType: 'ambulance',
                laneOffset,
                phase: 'to_incident', progress: 0, timer: 0, reroutedFlash: 0, rerouting: false,
                curLat: pos.lat, curLon: pos.lon, curPtIdx: 0,
                pastTrailPts: [],
                metricsA, metricsB, rSig, marker, trail,
              };
            } else if (existing.rSig !== rSig) {
              existing.rSig = rSig;
              existing.reservedBeds = h.reserved;
              existing.ambCount = h.ambulances || 1;
              existing.trips = h.trips || 1;
              existing.trip = Math.min(existing.trip || 1, existing.trips);
              if (existing.phase === 'to_incident' && existing.progress > 0.005) {
                existing.rerouting = true;
                existing.metricsA = await buildExactPositionDetour(existing, existing.metricsA, p.incident.node_id, incExtraPt, toIncGeo.pts);
                existing.metricsB = buildPolylineMetrics(toHospGeo.pts, toHospGeo.segBoundaries);
                existing.progress = 0;
                existing.curPtIdx = 0;
                existing.reroutedFlash = 3.5;
                existing.rerouting = false;
              } else if (existing.phase === 'to_hospital' && existing.progress > 0.005) {
                existing.rerouting = true;
                existing.metricsB = await buildExactPositionDetour(existing, existing.metricsB, h.node_id, [h.lat, h.lon], toHospGeo.pts);
                existing.progress = 0;
                existing.curPtIdx = 0;
                existing.reroutedFlash = 3.5;
                existing.rerouting = false;
              } else {
                existing.metricsA = buildPolylineMetrics(toIncGeo.pts, toIncGeo.segBoundaries);
                existing.metricsB = buildPolylineMetrics(toHospGeo.pts, toHospGeo.segBoundaries);
              }
            }
          }
        }
      }

      Object.keys(sim.vehicles).forEach(k => {
        if (!activeKeys.has(k)) {
          const v = sim.vehicles[k];
          if (v.marker) vehicleLayer.removeLayer(v.marker);
          if (v.trail) vehicleLayer.removeLayer(v.trail);
          resolvingIdsRef.current.delete(v.incId);
          delete sim.vehicles[k];
        }
      });

      const zoomChanged = zoomTrigger !== lastZoomTriggerRef.current && zoomTrigger > 0;
      const shouldInitialFit = !initialCenteredRef.current && (selBounds.length || allBounds.length);
      if (zoomChanged || shouldInitialFit || (onlyIncidentId && !initialCenteredRef.current && selBounds.length)) {
        lastZoomTriggerRef.current = zoomTrigger;
        const targetBounds = selBounds.length ? selBounds : allBounds;
        if (targetBounds.length) {
          initialCenteredRef.current = true;
          map.fitBounds(targetBounds, { padding: [70, 70], maxZoom: 14 });
        }
      }
    };

    draw();
  }, [
    state,
    selectedId,
    onlyIncidentId,
    showLabels,
    showAllStations,
    showAllHospitals,
    showRoads,
    showBlockedRoads,
    showNodes,
    focusSelectedOnly,
    baseLayer,
    zoomTrigger,
  ]);

  const togglePlay = () => {
    const next = !simRunning;
    simRef.current.running = next;
    setSimRunning(next);
  };

  const restartSim = () => {
    resolvingIdsRef.current.clear();
    Object.values(simRef.current.vehicles).forEach(v => {
      v.phase = 'to_incident';
      if (v.kind === 'ambulance') v.trip = 1;
      v.progress = 0;
      v.curPtIdx = 0;
      v.timer = 0;
      v.reroutedFlash = 0;
      v.rerouting = false;
      v.pastTrailPts = [];
    });
    if (!simRunning) togglePlay();
  };

  const changeSpeed = (spd) => {
    simRef.current.speed = spd;
    setSimSpeed(spd);
  };

  const visiblePlan = onlyIncidentId
    ? (state?.plan || []).filter(p => p.incident.id === onlyIncidentId)
    : (state?.plan || []);
  const selPlan = visiblePlan.find(p => p.incident.id === selectedId) || visiblePlan[0] || null;
  const selLive = selPlan ? livePhases[selPlan.incident.id] : null;

  const focusSelected = () => {
    const map = mapRef.current;
    if (!map || !selPlan) return;
    const coords = [];
    if (selPlan.team_route?.coords) coords.push(...selPlan.team_route.coords);
    (selPlan.hospitals || []).forEach(h => {
      if (h.to_hospital_route?.coords) coords.push(...h.to_hospital_route.coords);
      if (!selPlan.medical_only && h.to_incident_route?.coords) coords.push(...h.to_incident_route.coords);
    });
    if (coords.length) map.fitBounds(coords, { padding: [75, 75], maxZoom: 14 });
  };

  const applyPresetMinimal = () => {
    setFocusSelectedOnly(true);
    setShowAllHospitals(false);
    setShowAllStations(false);
    setShowRoads(false);
    setShowNodes(false);
    setShowBlockedRoads(true);
    setShowLabels(false);
  };

  const applyPresetAll = () => {
    setFocusSelectedOnly(false);
    setShowAllHospitals(true);
    setShowAllStations(true);
    setShowRoads(true);
    setShowNodes(true);
    setShowBlockedRoads(true);
    setShowLabels(false);
  };

  const activeLayerCount = [
    !focusSelectedOnly,
    showAllHospitals,
    showAllStations,
    showRoads,
    showNodes,
    showBlockedRoads,
    showLabels,
  ].filter(Boolean).length;

  const layerToggles = [
    {
      label: 'Highlighted Incident Only',
      desc: 'Show only the selected emergency & its unit',
      checked: focusSelectedOnly,
      toggle: () => setFocusSelectedOnly(v => !v),
      accent: 'bg-rose-500 border-rose-400',
      hidden: Boolean(onlyIncidentId),
    },
    {
      label: `All Lahore Hospitals (${state?.hospitals?.length || 0})`,
      desc: 'Show full city hospital network instead of assigned only',
      checked: showAllHospitals,
      toggle: () => setShowAllHospitals(v => !v),
      accent: 'bg-emerald-500 border-emerald-400',
      hidden: Boolean(onlyIncidentId),
    },
    {
      label: `All Rescue & Fire Stations (${state?.teams?.length || 0})`,
      desc: 'Display every station across Lahore',
      checked: showAllStations,
      toggle: () => setShowAllStations(v => !v),
      accent: 'bg-sky-500 border-sky-400',
      hidden: Boolean(onlyIncidentId),
    },
    {
      label: `Road Network & Traffic (${state?.roads?.length || 0})`,
      desc: 'Show Lahore arterial corridors & live traffic',
      checked: showRoads,
      toggle: () => setShowRoads(v => !v),
      accent: 'bg-cyan-500 border-cyan-400',
    },
    {
      label: `Road Intersections (${state?.nodes?.length || 0})`,
      desc: 'Show graph waypoint markers',
      checked: showNodes,
      toggle: () => setShowNodes(v => !v),
      accent: 'bg-indigo-500 border-indigo-400',
    },
    {
      label: 'Blocked Road Alerts',
      desc: 'Highlight blocked corridors & stop badges',
      checked: showBlockedRoads,
      toggle: () => setShowBlockedRoads(v => !v),
      accent: 'bg-rose-500 border-rose-400',
    },
    {
      label: 'Map Name Labels',
      desc: 'Display text pills next to pins & facilities',
      checked: showLabels,
      toggle: () => setShowLabels(v => !v),
      accent: 'bg-amber-500 border-amber-400',
    },
  ].filter(item => !item.hidden);

  return (
    <div
      ref={containerRef}
      className={isFullscreen ? 'fixed inset-0 z-[4000] bg-[#05070c] w-screen h-screen' : 'relative w-full h-full'}
    >
      <div ref={mapElRef} className="w-full h-full" />

      {/* Top-Left Collapsible Mission Inspector */}
      {!compact && selPlan && (
        <div className="absolute top-3.5 left-3.5 rm-glass rm-specular rounded-2xl z-[999] w-[345px] max-w-[calc(100vw-1.75rem)] rm-anim overflow-hidden text-slate-900 dark:text-slate-100">
          <div className="px-4 py-3 flex items-center justify-between gap-2 bg-slate-900/[0.03] dark:bg-white/[0.03] border-b border-slate-200/80 dark:border-white/[0.08]">
            <div className="flex items-center gap-2.5 min-w-0">
              <IncidentIcon type={selPlan.incident.incident_type} size="sm" />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-xs text-slate-900 dark:text-white truncate">{selPlan.incident.incident_type}</span>
                  {selPlan.incident.tracking_id && (
                    <span className="mono text-[9.5px] px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-white/[0.08] text-slate-700 dark:text-slate-300 border border-slate-300/70 dark:border-white/[0.1]">
                      {selPlan.incident.tracking_id}
                    </span>
                  )}
                </div>
                <div className="text-[10.5px] text-slate-600 dark:text-slate-400 truncate">
                  {selPlan.incident.location} · {selPlan.incident.people} affected
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 flex-shrink-0">
              <button onClick={focusSelected} className="p-1.5 rounded-lg hover:bg-slate-200/60 dark:hover:bg-white/[0.1] text-slate-600 dark:text-slate-300 transition" title="Center on Incident">
                <Crosshair className="w-3.5 h-3.5" />
              </button>
              <span className={`mono text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                selPlan.score >= 75 ? 'bg-rose-500/15 border-rose-500/35 text-rose-700 dark:text-rose-300'
                  : selPlan.score >= 50 ? 'bg-amber-500/15 border-amber-500/35 text-amber-700 dark:text-amber-300'
                  : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
              }`}>
                P{selPlan.score}
              </span>
              <button onClick={() => setHudCollapsed(c => !c)} className="p-1 rounded-lg hover:bg-slate-200/60 dark:hover:bg-white/[0.1] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition">
                {hudCollapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          {!hudCollapsed && (
            <div className="p-4 space-y-3">
              {(() => {
                // The confirm button appears once the rescue team is on scene (or was already used).
                const rt = (selLive?.rescueText || '').toLowerCase();
                const at = (selLive?.ambText || '').toLowerCase();
                const onScene = ['extracting', 'stabiliz', 'secured', 'on scene', 'rescuing', 'boarding', 'transporting', 'handed over'].some(k => rt.includes(k))
                  || ['loading', 'admitted', 'transporting'].some(k => at.includes(k));
                const canConfirm = onConfirmTriage && (onScene || selPlan.triage?.source === 'confirmed');
                return <TriageBar plan={selPlan} compact onConfirm={canConfirm ? onConfirmTriage : null} />;
              })()}
              {/* Telemetry Stepper */}
              {(() => {
                const rt = selLive?.rescueText || '';
                const at = selLive?.ambText || '';
                const step =
                  at.includes('handed over') || at.includes('Admitted') || rt.includes('Transporting') || at.includes('Transporting') ? 4
                    : rt.includes('stabilizing') || at.includes('Loading') || rt.includes('secured') ? 3
                    : rt.includes('extracting') ? 2
                    : 1;
                const labels = selPlan.medical_only
                  ? [[1, 'En Route'], [2, 'On Scene'], [3, 'Boarding'], [4, 'Hospital']]
                  : [[1, 'En Route'], [2, 'Extract'], [3, 'Loading'], [4, 'Hospital']];
                return (
                  <div className="grid grid-cols-4 gap-1 text-[9.5px] mono">
                    {labels.map(([num, lbl]) => {
                      const done = step > num;
                      const active = step === num;
                      return (
                        <div
                          key={num}
                          className={`rounded-lg px-1.5 py-1 text-center border transition ${
                            done
                              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-semibold'
                              : active
                              ? 'bg-sky-500/18 border-sky-500/40 text-sky-700 dark:text-sky-200 font-semibold'
                              : 'bg-slate-900/[0.03] dark:bg-white/[0.02] border-slate-200 dark:border-white/[0.06] text-slate-400'
                          }`}
                        >
                          {lbl}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-sky-700 dark:text-sky-300 font-medium truncate">
                    {selLive?.rescueText || (selPlan.team ? `${selPlan.team.name} deploying` : 'Awaiting unit')}
                  </span>
                  <span className="mono text-slate-500 dark:text-slate-400 flex-shrink-0">{selLive?.rescuePct ?? 0}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden">
                  <div className="h-full rounded-full bg-gradient-to-r from-sky-500 via-cyan-400 to-emerald-500 rm-progress-bar transition-all duration-150" style={{ width: `${selLive?.rescuePct ?? 5}%` }} />
                </div>
                {selLive?.ambText && (
                  <div className="text-[10.5px] text-amber-700 dark:text-amber-300/95 truncate">{selLive.ambText}</div>
                )}
              </div>

              <div className="space-y-2 text-xs border-t border-slate-200 dark:border-white/[0.07] pt-2.5">
                <div className="flex items-start gap-2 text-slate-700 dark:text-slate-300">
                  {selPlan.medical_only
                    ? <Ambulance className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 mt-0.5 flex-shrink-0" />
                    : <Truck className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 mt-0.5 flex-shrink-0" />}
                  <div className="min-w-0">
                    {selPlan.team ? (
                      <>
                        <div className="font-medium text-slate-900 dark:text-white truncate">
                          {selPlan.team.name}{' '}
                          <span className="mono text-sky-600 dark:text-sky-400 text-[11px]">
                            · {selPlan.team_route.eta_min}m ({selPlan.team_route.distance_km}km)
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-400 flex items-center gap-1 mt-0.5">
                          <Phone className="w-3 h-3 text-slate-400" /> {selPlan.team.lead_name} · {selPlan.team.lead_phone}
                        </div>
                        {selPlan.support_team && (
                          <div className="text-[10.5px] text-amber-700 dark:text-amber-300 flex items-center gap-1 mt-0.5">
                            <ShieldPlus className="w-3 h-3 flex-shrink-0" /> + {selPlan.support_team.name} ({selPlan.support_team_route?.eta_min}m)
                          </div>
                        )}
                      </>
                    ) : <span className="text-rose-600 dark:text-rose-400">{selPlan.team_note}</span>}
                  </div>
                </div>

                <div className="flex items-start gap-2 text-slate-700 dark:text-slate-300">
                  <Building2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 mt-0.5 flex-shrink-0" />
                  <div className="min-w-0">
                    {selPlan.hospitals?.length ? (
                      <>
                        <div className="font-medium text-slate-900 dark:text-white">
                          {selPlan.hospitals.length === 1
                            ? `${selPlan.hospitals[0].name} (${selPlan.hospitals[0].reserved} beds)`
                            : `${selPlan.hospitals.length} Hospitals (${selPlan.hospital.reserved} beds total)`}
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-400 space-y-0.5 mt-0.5 max-h-14 overflow-y-auto">
                          {selPlan.hospitals.map(h => (
                            <div key={h.id} className="truncate">
                              • {h.name.replace(' Hospital', '')}: {h.reserved}b ({h.to_hospital_route.eta_min}m transport)
                            </div>
                          ))}
                        </div>
                      </>
                    ) : <span className="text-slate-500">{selPlan.hospital_note}</span>}
                  </div>
                </div>
              </div>

              {onResolveIncident && (
                <button
                  onClick={() => onResolveIncident(selPlan.incident.id)}
                  className="w-full py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-600 text-emerald-800 dark:text-emerald-200 hover:text-white text-[11px] font-semibold border border-emerald-500/30 transition flex items-center justify-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Resolve &amp; Admit Patients</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Top-Right Compact Symbol Key + Fullscreen Button */}
      <div className="absolute top-3.5 right-3.5 z-[999] flex items-center gap-2">
        {!compact && (
          <div className="hidden lg:flex rm-glass rounded-full px-3.5 py-1.5 text-[11px] text-slate-700 dark:text-slate-300 items-center gap-3">
            <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-rose-500 shadow-[0_0_6px_#f43f5e]" /> Incident</span>
            <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded bg-sky-500 shadow-[0_0_6px_#38bdf8]" /> Rescue/Fire</span>
            <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-emerald-500 shadow-[0_0_6px_#10b981]" /> Hospital</span>
            {showRoads && (
              <span className="flex items-center gap-1.5 pl-2 border-l border-slate-300 dark:border-white/10 text-[10px]">
                <span className="w-2 h-2 rounded-full bg-sky-400" />Clear
                <span className="w-2 h-2 rounded-full bg-amber-400 ml-1" />Mod
                <span className="w-2 h-2 rounded-full bg-red-500 ml-1" />Heavy
              </span>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={toggleFullscreen}
          className="rm-glass rounded-full px-3 py-1.5 text-[11px] font-semibold text-slate-800 dark:text-slate-100 hover:border-sky-400/60 transition flex items-center gap-1.5"
          title={isFullscreen ? 'Exit Fullscreen (Esc)' : 'Fullscreen Tactical Map'}
        >
          {isFullscreen ? <Minimize2 className="w-3.5 h-3.5 text-sky-500" /> : <Maximize2 className="w-3.5 h-3.5 text-sky-500" />}
          <span className="hidden sm:inline">{isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</span>
        </button>
      </div>

      {/* Unified Bottom-Center Command Dock with Clickable Layers Popover */}
      <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-[999] max-w-[96%]" ref={layersPopoverRef}>
        {/* Clickable Layers Checklist Popover (Closed by default so map never looks messy) */}
        {layersMenuOpen && (
          <div className="mb-2.5 mx-auto w-[320px] max-w-[92vw] rm-glass rm-specular rounded-2xl p-3.5 space-y-2.5 rm-modal text-slate-900 dark:text-slate-100">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-white/[0.08]">
              <div className="flex items-center gap-2 text-xs font-bold">
                <Layers className="w-3.5 h-3.5 text-sky-500" />
                <span>Map Visibility &amp; Layers</span>
              </div>
              <div className="flex items-center gap-1 text-[10px]">
                <button
                  type="button"
                  onClick={applyPresetMinimal}
                  className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-white/[0.06] hover:bg-sky-500/20 text-slate-700 dark:text-slate-200 font-semibold transition"
                >
                  Focused
                </button>
                {!onlyIncidentId && (
                  <button
                    type="button"
                    onClick={applyPresetAll}
                    className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-white/[0.06] hover:bg-emerald-500/20 text-slate-700 dark:text-slate-200 font-semibold transition"
                  >
                    Show All
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-1.5 max-h-64 overflow-y-auto pr-0.5">
              {layerToggles.map(item => (
                <button
                  key={item.label}
                  type="button"
                  onClick={item.toggle}
                  className={`w-full text-left px-2.5 py-2 rounded-xl border transition flex items-start gap-2.5 ${
                    item.checked
                      ? 'bg-sky-500/10 dark:bg-white/[0.07] border-sky-500/35 dark:border-white/[0.16]'
                      : 'bg-slate-50/70 dark:bg-white/[0.02] border-slate-200/80 dark:border-white/[0.06] hover:border-slate-300 dark:hover:border-white/[0.14]'
                  }`}
                >
                  <span className={`mt-0.5 w-4 h-4 rounded-md border flex items-center justify-center flex-shrink-0 transition ${
                    item.checked ? `${item.accent} text-white` : 'border-slate-300 dark:border-white/25 bg-white dark:bg-black/30'
                  }`}>
                    {item.checked && <Check className="w-3 h-3 stroke-[3]" />}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[11.5px] font-semibold leading-tight text-slate-900 dark:text-white">{item.label}</div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">{item.desc}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="rm-glass rounded-2xl px-3 py-2 flex items-center gap-2 text-[11px] whitespace-nowrap text-slate-800 dark:text-slate-200 overflow-x-auto">
          <button
            onClick={togglePlay}
            className={`px-2.5 py-1 rounded-lg font-semibold transition flex items-center gap-1.5 ${
              simRunning ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border border-emerald-500/35' : 'bg-sky-500/20 text-sky-800 dark:text-sky-300 border border-sky-500/35'
            }`}
          >
            {simRunning ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            <span>{simRunning ? 'Pause' : 'Play'}</span>
          </button>

          <button onClick={restartSim} className="p-1.5 rounded-lg bg-slate-900/5 dark:bg-white/[0.04] hover:bg-slate-900/10 dark:hover:bg-white/[0.09] text-slate-700 dark:text-slate-300 transition" title="Restart Vehicles">
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          {!compact && (
            <>
              <div className="h-4 w-px bg-slate-300 dark:bg-white/10" />
              <div className="flex items-center gap-0.5 mono">
                {[1, 2.5, 5].map(s => (
                  <button
                    key={s}
                    onClick={() => changeSpeed(s)}
                    className={`px-2 py-1 rounded-lg transition ${simSpeed === s ? 'bg-slate-900 dark:bg-white/15 text-white font-semibold' : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'}`}
                  >
                    {s}x
                  </button>
                ))}
              </div>
              <div className="h-4 w-px bg-slate-300 dark:bg-white/10" />
              <button
                onClick={() => setAutoResolve(a => !a)}
                className={`px-2.5 py-1 rounded-lg font-medium border transition ${
                  autoResolve ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-800 dark:text-emerald-300' : 'bg-slate-900/[0.04] dark:bg-white/[0.03] border-slate-300 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                Auto-Resolve: {autoResolve ? 'ON' : 'OFF'}
              </button>
            </>
          )}

          <div className="h-4 w-px bg-slate-300 dark:bg-white/10" />
          <div className="flex items-center gap-1 bg-slate-900/[0.04] dark:bg-white/[0.04] rounded-xl p-0.5 border border-slate-300/70 dark:border-white/[0.07]">
            <button
              onClick={() => switchBaseLayer('satellite')}
              className={`px-2.5 py-1 rounded-lg font-medium transition flex items-center gap-1.5 ${
                baseLayer === 'satellite' ? 'bg-sky-500/20 text-sky-800 dark:text-sky-200 border border-sky-500/35' : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              <Satellite className="w-3 h-3" />
              <span>Satellite</span>
            </button>
            <button
              onClick={() => switchBaseLayer('traffic')}
              className={`px-2.5 py-1 rounded-lg font-medium transition flex items-center gap-1.5 ${
                baseLayer === 'traffic' ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 border border-emerald-500/35' : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              <TrafficCone className="w-3 h-3" />
              <span>Traffic</span>
            </button>
          </div>

          <div className="h-4 w-px bg-slate-300 dark:bg-white/10" />
          <button
            type="button"
            onClick={() => setLayersMenuOpen(o => !o)}
            className={`px-2.5 py-1 rounded-lg font-semibold border transition flex items-center gap-1.5 ${
              layersMenuOpen
                ? 'bg-sky-600 text-white border-sky-500 shadow-sm'
                : 'bg-slate-900/[0.04] dark:bg-white/[0.05] border-slate-300 dark:border-white/[0.12] text-slate-800 dark:text-slate-200 hover:border-sky-500/50'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Layers</span>
            <span className={`mono text-[9.5px] px-1.5 py-0.2 rounded-full ${layersMenuOpen ? 'bg-white/20 text-white' : 'bg-sky-500/15 text-sky-700 dark:text-sky-300'}`}>
              {activeLayerCount}
            </span>
          </button>

          <button
            onClick={() => mapRef.current?.setView([31.46, 74.29], 12, { animate: true })}
            className="p-1.5 rounded-lg bg-slate-900/5 dark:bg-white/[0.04] hover:bg-slate-900/10 dark:hover:bg-white/[0.09] text-slate-700 dark:text-slate-300 transition"
            title="Fit Full Lahore Network"
          >
            <Compass className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
