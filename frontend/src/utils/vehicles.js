import L from 'leaflet';
import { esc, TYPE_META } from './api';

/**
 * High-detail 3D-shaded top-down emergency vehicle SVGs (front facing UP = 0 deg)
 * with volumetric forward headlight cones, metallic chassis gradients, and alternating LED lightbars.
 */
export function vehicleSvg(type = 'rescue_unit', active = true) {
  const beamHtml = active
    ? `<defs>
        <linearGradient id="headBeam-${type}" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stop-color="#fef08a" stop-opacity="0.48"/>
          <stop offset="100%" stop-color="#fef08a" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <polygon points="9,12 1,0 17,0" fill="url(#headBeam-${type})" />
      <polygon points="27,12 19,0 35,0" fill="url(#headBeam-${type})" />`
    : '';

  const strobeA = active ? 'veh-strobe-a' : '';
  const strobeB = active ? 'veh-strobe-b' : '';

  if (type === 'fire_engine') {
    return `<svg width="36" height="58" viewBox="0 0 36 58" fill="none">
      ${beamHtml}
      <defs>
        <linearGradient id="fireBody" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#991b1b"/>
          <stop offset="50%" stop-color="#ef4444"/>
          <stop offset="100%" stop-color="#7f1d1d"/>
        </linearGradient>
      </defs>
      <!-- Side Mirrors & Tires -->
      <rect x="4" y="16" width="3" height="2" rx="0.8" fill="#cbd5e1"/>
      <rect x="29" y="16" width="3" height="2" rx="0.8" fill="#cbd5e1"/>
      <rect x="5" y="16" width="3" height="8" rx="1.2" fill="#090d16"/>
      <rect x="28" y="16" width="3" height="8" rx="1.2" fill="#090d16"/>
      <rect x="5" y="40" width="3" height="9" rx="1.2" fill="#090d16"/>
      <rect x="28" y="40" width="3" height="9" rx="1.2" fill="#090d16"/>
      <!-- Metallic Fire Chassis -->
      <rect x="7" y="11" width="22" height="44" rx="4.5" fill="url(#fireBody)" stroke="#f8fafc" stroke-width="1.3"/>
      <!-- Front Bumper & Headlights -->
      <rect x="8.5" y="10.2" width="19" height="2" rx="1" fill="#e2e8f0"/>
      <rect x="9" y="11.2" width="4.5" height="1.6" rx="0.7" fill="#fef08a"/>
      <rect x="22.5" y="11.2" width="4.5" height="1.6" rx="0.7" fill="#fef08a"/>
      <!-- Panoramic Cab Windshield + Reflection -->
      <path d="M9 15.5 C9 13.5, 27 13.5, 27 15.5 L26 21 L10 21 Z" fill="#090d16"/>
      <path d="M10 15.8 C10 14.4, 26 14.4, 26 15.8 L25.2 20 L10.8 20 Z" fill="#38bdf8" opacity="0.78"/>
      <path d="M11.5 15.2 L16.5 15.2 L13.5 19.6 L11 19.6 Z" fill="#ffffff" opacity="0.32"/>
      <!-- Gold Safety Trim & Pump Compartment -->
      <rect x="8" y="25" width="20" height="2.2" fill="#fbbf24" opacity="0.9"/>
      <rect x="12.5" y="27" width="11" height="24" rx="1.5" fill="#450a0a" stroke="#e2e8f0" stroke-width="0.9"/>
      <!-- Aluminum Turntable Ladder -->
      <line x1="14" y1="26" x2="14" y2="52" stroke="#f8fafc" stroke-width="1.6"/>
      <line x1="22" y1="26" x2="22" y2="52" stroke="#f8fafc" stroke-width="1.6"/>
      <line x1="14" y1="30" x2="22" y2="30" stroke="#cbd5e1" stroke-width="1.2"/>
      <line x1="14" y1="34" x2="22" y2="34" stroke="#cbd5e1" stroke-width="1.2"/>
      <line x1="14" y1="38" x2="22" y2="38" stroke="#cbd5e1" stroke-width="1.2"/>
      <line x1="14" y1="42" x2="22" y2="42" stroke="#cbd5e1" stroke-width="1.2"/>
      <line x1="14" y1="46" x2="22" y2="46" stroke="#cbd5e1" stroke-width="1.2"/>
      <line x1="14" y1="50" x2="22" y2="50" stroke="#cbd5e1" stroke-width="1.2"/>
      <!-- Dual Alternating Roof Strobe -->
      <rect x="10" y="21.6" width="16" height="2.8" rx="1.1" fill="#0f172a"/>
      <rect class="${strobeA}" x="10.4" y="21.9" width="7.2" height="2.2" rx="0.9" fill="#ef4444"/>
      <rect class="${strobeB}" x="18.4" y="21.9" width="7.2" height="2.2" rx="0.9" fill="#38bdf8"/>
    </svg>`;
  }

  if (type === 'ambulance') {
    return `<svg width="36" height="56" viewBox="0 0 36 56" fill="none">
      ${beamHtml}
      <defs>
        <linearGradient id="ambBody" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#cbd5e1"/>
          <stop offset="45%" stop-color="#ffffff"/>
          <stop offset="100%" stop-color="#cbd5e1"/>
        </linearGradient>
      </defs>
      <rect x="4" y="16" width="2.8" height="2" rx="0.8" fill="#f8fafc"/>
      <rect x="29.2" y="16" width="2.8" height="2" rx="0.8" fill="#f8fafc"/>
      <rect x="5" y="16" width="3" height="7.5" rx="1.2" fill="#090d16"/>
      <rect x="28" y="16" width="3" height="7.5" rx="1.2" fill="#090d16"/>
      <rect x="5" y="39" width="3" height="8" rx="1.2" fill="#090d16"/>
      <rect x="28" y="39" width="3" height="8" rx="1.2" fill="#090d16"/>
      <!-- Pearlescent Ambulance Body -->
      <rect x="7" y="11" width="22" height="42" rx="5.5" fill="url(#ambBody)" stroke="#10b981" stroke-width="1.6"/>
      <!-- High-Vis EMS Side Stripes -->
      <rect x="7.8" y="25" width="20.4" height="25.5" rx="3" fill="#ecfdf5" stroke="#10b981" stroke-width="0.6" stroke-opacity="0.4"/>
      <rect x="9.5" y="11.5" width="4" height="1.5" rx="0.7" fill="#fef08a"/>
      <rect x="22.5" y="11.5" width="4" height="1.5" rx="0.7" fill="#fef08a"/>
      <!-- Cab Windshield -->
      <path d="M9.2 15.5 C9.2 13.8, 26.8 13.8, 26.8 15.5 L26 20.6 L10 20.6 Z" fill="#090d16"/>
      <path d="M10.2 15.8 C10.2 14.5, 25.8 14.5, 25.8 15.8 L25 19.8 L11 19.8 Z" fill="#38bdf8" opacity="0.8"/>
      <path d="M11.5 15.2 L16 15.2 L13 19.2 L11 19.2 Z" fill="#ffffff" opacity="0.35"/>
      <!-- Medical AC Unit & Cross -->
      <rect x="13" y="27.5" width="10" height="4.5" rx="1.2" fill="#e2e8f0" stroke="#94a3b8" stroke-width="0.6"/>
      <rect x="16.2" y="34" width="3.6" height="12" rx="0.9" fill="#e11d48"/>
      <rect x="12" y="38.2" width="12" height="3.6" rx="0.9" fill="#e11d48"/>
      <!-- Alternating Dual Strobe Lightbar -->
      <rect x="9.5" y="21.5" width="17" height="2.8" rx="1.1" fill="#0f172a"/>
      <rect class="${strobeA}" x="10" y="21.8" width="7.8" height="2.2" rx="0.9" fill="#ef4444"/>
      <rect class="${strobeB}" x="18.2" y="21.8" width="7.8" height="2.2" rx="0.9" fill="#38bdf8"/>
    </svg>`;
  }

  if (type === 'water_rescue') {
    return `<svg width="36" height="56" viewBox="0 0 36 56" fill="none">
      ${beamHtml}
      <defs>
        <linearGradient id="waterBody" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#0369a1"/>
          <stop offset="50%" stop-color="#0ea5e9"/>
          <stop offset="100%" stop-color="#075985"/>
        </linearGradient>
      </defs>
      <rect x="5" y="16" width="3" height="7.5" rx="1.2" fill="#090d16"/>
      <rect x="28" y="16" width="3" height="7.5" rx="1.2" fill="#090d16"/>
      <rect x="5" y="39" width="3" height="8" rx="1.2" fill="#090d16"/>
      <rect x="28" y="39" width="3" height="8" rx="1.2" fill="#090d16"/>
      <rect x="7" y="11" width="22" height="42" rx="5.5" fill="url(#waterBody)" stroke="#f8fafc" stroke-width="1.4"/>
      <rect x="9.5" y="11.5" width="4" height="1.5" rx="0.7" fill="#fef08a"/>
      <rect x="22.5" y="11.5" width="4" height="1.5" rx="0.7" fill="#fef08a"/>
      <path d="M9.5 15.5 C9.5 13.8, 26.5 13.8, 26.5 15.5 L25.8 20.5 L10.2 20.5 Z" fill="#090d16"/>
      <path d="M10.5 15.8 C10.5 14.5, 25.5 14.5, 25.5 15.8 L24.8 19.6 L11.2 19.6 Z" fill="#bae6fd" opacity="0.85"/>
      <!-- Inflatable RIB Rescue Boat on Roof -->
      <path d="M18 26.5 C23 30.5, 23.8 42, 22 48.5 L14 48.5 C12.2 42, 13 30.5, 18 26.5 Z" fill="#fbbf24" stroke="#78350f" stroke-width="1.2"/>
      <path d="M18 29.5 C20.5 32.5, 20.8 41, 19.8 46 L16.2 46 C15.2 41, 15.5 32.5, 18 29.5 Z" fill="#475569"/>
      <rect x="10" y="21.5" width="16" height="2.6" rx="1" fill="#0f172a"/>
      <rect class="${strobeB}" x="10.5" y="21.8" width="15" height="2" rx="0.8" fill="#fbbf24"/>
    </svg>`;
  }

  // Rescue 1122 Tactical SUV
  return `<svg width="36" height="56" viewBox="0 0 36 56" fill="none">
    ${beamHtml}
    <defs>
      <linearGradient id="rescueBody" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#1d4ed8"/>
        <stop offset="50%" stop-color="#3b82f6"/>
        <stop offset="100%" stop-color="#1e40af"/>
      </linearGradient>
    </defs>
    <rect x="4" y="16" width="2.8" height="2" rx="0.8" fill="#cbd5e1"/>
    <rect x="29.2" y="16" width="2.8" height="2" rx="0.8" fill="#cbd5e1"/>
    <rect x="5" y="16" width="3" height="7.5" rx="1.2" fill="#090d16"/>
    <rect x="28" y="16" width="3" height="7.5" rx="1.2" fill="#090d16"/>
    <rect x="5" y="39" width="3" height="8" rx="1.2" fill="#090d16"/>
    <rect x="28" y="39" width="3" height="8" rx="1.2" fill="#090d16"/>
    <rect x="7" y="11" width="22" height="42" rx="5.5" fill="url(#rescueBody)" stroke="#f8fafc" stroke-width="1.4"/>
    <!-- Racing Safety Stripe -->
    <rect x="15.5" y="11.5" width="5" height="41" fill="#ffffff" opacity="0.22"/>
    <rect x="9.5" y="11.5" width="4" height="1.5" rx="0.7" fill="#fef08a"/>
    <rect x="22.5" y="11.5" width="4" height="1.5" rx="0.7" fill="#fef08a"/>
    <path d="M9.5 16 C9.5 14, 26.5 14, 26.5 16 L25.8 21.2 L10.2 21.2 Z" fill="#090d16"/>
    <path d="M10.5 16.4 C10.5 15, 25.5 15, 25.5 16.4 L24.8 20.4 L11.2 20.4 Z" fill="#7dd3fc" opacity="0.85"/>
    <path d="M11.8 15.8 L16.2 15.8 L13.4 20 L11.2 20 Z" fill="#ffffff" opacity="0.35"/>
    <!-- Rear Window & Roof Gear Rack -->
    <rect x="11" y="43.5" width="14" height="5" rx="1.5" fill="#090d16" opacity="0.82"/>
    <rect x="11" y="27" width="14" height="13" rx="2" fill="#0f172a" stroke="#93c5fd" stroke-width="1"/>
    <line x1="12" y1="30.5" x2="24" y2="30.5" stroke="#60a5fa" stroke-width="1" opacity="0.7"/>
    <line x1="12" y1="34" x2="24" y2="34" stroke="#60a5fa" stroke-width="1" opacity="0.7"/>
    <line x1="12" y1="37.5" x2="24" y2="37.5" stroke="#60a5fa" stroke-width="1" opacity="0.7"/>
    <!-- Dual Strobe Lightbar -->
    <rect x="9.8" y="22.2" width="16.4" height="2.8" rx="1.1" fill="#0f172a"/>
    <rect class="${strobeA}" x="10.2" y="22.5" width="7.4" height="2.2" rx="0.9" fill="#ef4444"/>
    <rect class="${strobeB}" x="18.4" y="22.5" width="7.4" height="2.2" rx="0.9" fill="#38bdf8"/>
  </svg>`;
}

export function createVehicleDivIcon(vType, bearing, label, phaseColor) {
  return L.divIcon({
    className: '',
    iconSize: [48, 62],
    iconAnchor: [24, 34],
    html: `<div style="position:relative;width:48px;height:62px;display:flex;align-items:center;justify-content:center;">
      <div style="position:absolute;inset:7px;border-radius:999px;background:${phaseColor}3a;filter:blur(8px);pointer-events:none;"></div>
      <div style="position:absolute;width:36px;height:36px;border-radius:999px;border:1.5px solid ${phaseColor}66;top:15px;pointer-events:none;"></div>
      <div class="map-pill-label" style="position:absolute;bottom:56px;left:50%;transform:translateX(-50%);border-color:${phaseColor}dd;border-radius:999px;padding:2px 9px;font:700 9.5px 'Inter',sans-serif;color:#f8fafc;">
        ${label}
      </div>
      <div style="transform:rotate(${Math.round(bearing)}deg);transform-origin:center 34px;filter:drop-shadow(0 8px 16px rgba(0,0,0,0.88));transition:transform 0.18s linear;">
        ${vehicleSvg(vType, true)}
      </div>
    </div>`
  });
}

export function hospitalMarkerIcon(name, free, showLabel, isAllocated = false) {
  const accent = free > 10 ? '#10b981' : free > 0 ? '#f59e0b' : '#ef4444';
  const ring = isAllocated ? '#ffffff' : accent;
  const shortName = name.replace(' Hospital', '').replace(' Teaching', '');
  const pulseRing = isAllocated
    ? `<span style="position:absolute;inset:-5px;border-radius:12px;border:2px solid #10b981;animation:radarPing 2.1s cubic-bezier(0,0,0.2,1) infinite;pointer-events:none;"></span>`
    : '';
  const logoSvg = `<svg width="30" height="30" viewBox="0 0 32 32" fill="none" style="flex-shrink:0;filter:drop-shadow(0 6px 12px rgba(0,0,0,0.75));">
    <rect x="2.5" y="2.5" width="27" height="27" rx="9" fill="#061412" stroke="${ring}" stroke-width="${isAllocated ? 2.4 : 1.8}"/>
    <rect x="5" y="5" width="22" height="22" rx="6.5" fill="${accent}" opacity="0.18"/>
    <rect x="13.8" y="8" width="4.4" height="16" rx="1.2" fill="${accent}"/>
    <rect x="8" y="13.8" width="16" height="4.4" rx="1.2" fill="${accent}"/>
    <circle cx="25.5" cy="6.5" r="2.5" fill="${isAllocated ? '#34d399' : accent}"/>
  </svg>`;

  if (!showLabel) {
    return L.divIcon({
      className: '',
      iconSize: [30, 30],
      iconAnchor: [15, 15],
      html: `<div style="position:relative;display:flex;align-items:center;justify-content:center;">
        ${pulseRing}
        ${logoSvg}
        <span style="position:absolute;top:-6px;right:-9px;background:${accent};color:#03120e;font:800 9px 'JetBrains Mono',monospace;padding:1px 5px;border-radius:999px;border:1.5px solid #061412;box-shadow:0 2px 6px rgba(0,0,0,0.5);">${free}</span>
      </div>`,
    });
  }

  return L.divIcon({
    className: '',
    iconSize: [0, 0],
    iconAnchor: [-8, 15],
    html: `<div class="map-pill-label" style="display:inline-flex;align-items:center;gap:6px;border-color:${isAllocated ? '#34d399' : accent}cc;border-radius:999px;padding:2px 9px 2px 2px;">
      <div style="position:relative;display:flex;">${pulseRing}${logoSvg}</div>
      <span style="color:#f8fafc;font:600 10px 'Inter',sans-serif;">${esc(shortName)}</span>
      <span style="color:${accent};font:700 10px 'JetBrains Mono',monospace;">${free}b</span>
    </div>`,
  });
}

export function stationMarkerIcon(stationName, skills, anyAvail, isDispatched, showLabel, offsetY = 0) {
  const sk = (skills || '').toLowerCase();
  const isFire = sk.includes('fire') && !sk.includes('medical');
  const isFireCombo = sk.includes('fire');
  const isWater = sk.includes('water');
  const isMedOnly = sk.includes('medical') && !sk.includes('rescue') && !sk.includes('fire');

  const baseCol = !anyAvail
    ? '#64748b'
    : isDispatched
    ? '#f59e0b'
    : isFire
    ? '#f97316'
    : isWater
    ? '#06b6d4'
    : isMedOnly
    ? '#10b981'
    : '#38bdf8';

  const emblem = isFireCombo
    ? `<path d="M15 7.2C15 7.2 20 11.4 20 15.2C20 18 17.8 20.2 15 20.2C12.2 20.2 10 18 10 15.2C10 12.6 11.8 10.6 12.7 9.8C12.7 11.4 13.8 12.3 14.4 12.3C14.4 10.6 15 7.2 15 7.2Z" fill="#fb923c" stroke="#fed7aa" stroke-width="0.9"/>`
    : isWater
    ? `<path d="M9 15C10.8 13.2 12.2 16.6 14 15C15.8 13.2 17.2 16.6 19 15C20 14 21 15 21 15" stroke="#22d3ee" stroke-width="2.1" stroke-linecap="round"/><path d="M10 18.4C11.6 16.8 13 19.8 14.6 18.4C16.2 16.8 17.6 19.8 19.2 18.4" stroke="#7dd3fc" stroke-width="1.7" stroke-linecap="round"/>`
    : isMedOnly
    ? `<circle cx="15" cy="14.5" r="6.8" fill="#10b981" opacity="0.22"/><path d="M15 10.5V18.5M11 14.5H19" stroke="#34d399" stroke-width="2.4" stroke-linecap="round"/>`
    : `<path d="M15 7.5L20.5 10.2V14.8C20.5 18.4 18 21.5 15 22.8C12 21.5 9.5 18.4 9.5 14.8V10.2L15 7.5Z" fill="${baseCol}" opacity="0.24"/><path d="M15 10.6V18.2M11.2 14.4H18.8" stroke="#7dd3fc" stroke-width="2.2" stroke-linecap="round"/>`;

  const badgeShape = isFire
    ? `<polygon points="15,2 25.5,7.5 27.5,18.5 15,28 2.5,18.5 4.5,7.5" fill="#130b08" stroke="${baseCol}" stroke-width="2.1"/>`
    : `<path d="M15 2.2L4.2 6.8V14.4C4.2 20.8 8.8 26.2 15 28C21.2 26.2 25.8 20.8 25.8 14.4V6.8L15 2.2Z" fill="#07101d" stroke="${baseCol}" stroke-width="2.1"/>`;

  const dispDot = isDispatched
    ? `<circle cx="25" cy="5.5" r="3.4" fill="#fbbf24" stroke="#07101d" stroke-width="1.4"/>`
    : '';

  const shieldSvg = `<svg width="30" height="30" viewBox="0 0 30 30" fill="none" style="flex-shrink:0;filter:drop-shadow(0 6px 12px rgba(0,0,0,0.8));">
    ${badgeShape}
    ${emblem}
    ${dispDot}
  </svg>`;

  if (!showLabel) {
    return L.divIcon({
      className: '',
      iconSize: [30, 30],
      iconAnchor: [15, 15 - offsetY],
      html: `<div style="position:relative;">${shieldSvg}</div>`,
    });
  }

  return L.divIcon({
    className: '',
    iconSize: [0, 0],
    iconAnchor: [130, -offsetY],
    html: `<div class="map-pill-label" style="display:inline-flex;align-items:center;gap:5px;border-color:${baseCol}bb;border-radius:11px;padding:2px 9px 2px 2px;">
      ${shieldSvg}
      <span style="color:#e2e8f0;font:600 10px 'Inter',sans-serif;">${esc(stationName.replace(' Station', '').replace(' Rescue', ''))}</span>
    </div>`,
  });
}

export function blockedRoadMarkerIcon(roadName) {
  const stopSvg = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;">
    <polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2" fill="#e11d48" stroke="#fecdd3" stroke-width="2"/>
    <line x1="7" y1="12" x2="17" y2="12" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round"/>
  </svg>`;
  return L.divIcon({
    className: '',
    iconSize: [0, 0],
    iconAnchor: [48, 12],
    // .block-leader stays hidden unless declutterBlockLabels() pushes this label down to avoid
    // another one; it then draws a thin line back up to the road.
    html: `<div class="map-pill-label block-label" style="position:relative;display:inline-flex;align-items:center;gap:5px;background:rgba(127,29,29,0.95);border-color:#fb7185;border-radius:999px;padding:2.5px 9px;">
      <span class="block-leader" style="display:none;position:absolute;left:47px;width:2px;background:#fb7185;pointer-events:none;"></span>
      ${stopSvg}
      <span style="color:#fecdd3;font:700 9.5px 'JetBrains Mono',monospace;">BLOCKED · ${esc(roadName)}</span>
    </div>`
  });
}

/**
 * Stop blocked-road labels covering each other. Labels sit at their road's midpoint; when two
 * overlap on screen, the lower one is pushed down just below the other (top to bottom), with a
 * thin line back to its road. Pass the label markers; call again after every zoom.
 */
export function declutterBlockLabels(markers) {
  const GAP = 3;
  const items = markers
    .map(m => m.getElement()?.querySelector('.block-label'))
    .filter(Boolean);
  items.forEach(el => {               // reset, so we measure each label at its true spot
    el.style.marginTop = '0px';
    el.querySelector('.block-leader').style.display = 'none';
  });
  const boxes = items
    .map(el => ({ el, r: el.getBoundingClientRect() }))
    .sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left);
  const placed = [];
  for (const { el, r } of boxes) {
    let dy = 0;
    for (let tries = 0; tries < 20; tries++) {
      const hit = placed.find(p =>
        r.left < p.right && r.right > p.left && r.top + dy < p.bottom && r.bottom + dy > p.top);
      if (!hit) break;
      dy = hit.bottom - r.top + GAP;
    }
    if (dy > 0) {
      el.style.marginTop = `${dy}px`;
      const leader = el.querySelector('.block-leader');
      // the road point is 12px below the label's original top (iconAnchor y)
      const len = Math.max(0, dy - 12);
      leader.style.top = `-${len}px`;
      leader.style.height = `${len}px`;
      leader.style.display = len > 0 ? 'block' : 'none';
    }
    placed.push({ left: r.left, right: r.right, top: r.top + dy, bottom: r.bottom + dy });
  }
}

export function incidentMarkerIcon(rank, type, showLabel, isSelected = false) {
  const primaryType = String(type || '').split('+')[0].trim();
  const m = TYPE_META[primaryType] || { icon: '!' };
  const tag = showLabel || isSelected
    ? `<div class="map-pill-label" style="position:absolute;left:50%;bottom:44px;transform:translateX(-50%);border-color:#f43f5e;border-radius:10px;padding:3px 9px;font:600 10.5px 'Inter',sans-serif;color:#ffe4e6;">${m.icon} #${rank} ${esc(type)}</div>`
    : '';
  const ringExtra = isSelected
    ? `<div style="position:absolute;inset:-14px;border-radius:999px;border:1.5px dashed rgba(251,113,133,0.65);pointer-events:none;"></div>`
    : '';
  return L.divIcon({
    className: '',
    iconSize: [40, 40],
    iconAnchor: [20, 20],
    html: `<div style="position:relative;width:40px;height:40px;display:flex;align-items:center;justify-content:center">
      ${tag}
      ${ringExtra}
      <div class="radar-ring"></div>
      <div style="width:32px;height:32px;border-radius:99px;background:linear-gradient(135deg,#be123c,#fb7185);border:2.5px solid #fff;color:#fff;font:800 11.5px 'JetBrains Mono',monospace;display:flex;align-items:center;justify-content:center;box-shadow:0 6px 20px rgba(225,29,72,0.95)">#${rank}</div>
    </div>`
  });
}

export function gpsPinMarkerIcon(label = 'Pinned SOS') {
  return L.divIcon({
    className: '',
    iconSize: [34, 44],
    iconAnchor: [17, 42],
    html: `<div style="position:relative;width:34px;height:44px;display:flex;flex-direction:column;align-items:center;">
      <div class="map-pill-label" style="position:absolute;bottom:46px;left:50%;transform:translateX(-50%);border-color:#fb7185;border-radius:999px;padding:2px 8px;font:700 9.5px 'Inter',sans-serif;color:#ffe4e6;">${esc(label)}</div>
      <svg width="34" height="44" viewBox="0 0 34 44" fill="none" style="filter:drop-shadow(0 6px 12px rgba(0,0,0,0.7));">
        <path d="M17 2C9.27 2 3 8.27 3 16C3 26.5 17 42 17 42C17 42 31 26.5 31 16C31 8.27 24.73 2 17 2Z" fill="#e11d48" stroke="#ffffff" stroke-width="2.2"/>
        <circle cx="17" cy="16" r="5.5" fill="#ffffff"/>
        <circle cx="17" cy="16" r="2.5" fill="#e11d48"/>
      </svg>
    </div>`,
  });
}
