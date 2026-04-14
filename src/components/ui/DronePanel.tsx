import { useState } from 'react';
import type { DroneState, DroneFleet, Waypoint, WaypointAction } from '../../hooks/useDrone';
import MobileModal from './MobileModal';

interface DronePanelProps {
  fleet: DroneFleet;
  /** When true the panel renders as a mobile modal */
  isMobile?: boolean;
  /** Called when the user activates/deactivates "click-to-fly" mode */
  onGotoModeChange?: (active: boolean, droneId: number) => void;
  /** Active state of click-to-fly mode */
  gotoModeActive?: boolean;
  /** Which drone is the target of click-to-fly */
  gotoTargetDroneId?: number;
  /** Waypoint mission planner */
  waypointModeActive?: boolean;
  waypoints?: Waypoint[];
  selectedWaypointIdx?: number;
  onWaypointModeChange?: (active: boolean) => void;
  onWaypointsChange?: (wps: Waypoint[]) => void;
  onSelectedWaypointChange?: (idx: number | undefined) => void;
}

/* ── Helpers ─────────────────────────────────────────────────── */

function StatusDot({ ok, pulse }: { ok: boolean; pulse?: boolean }) {
  return (
    <span
      className={`inline-block w-2 h-2 rounded-full ${ok ? 'bg-wv-green' : 'bg-wv-muted/30'} ${pulse && ok ? 'animate-pulse' : ''}`}
    />
  );
}

function StatRow({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div className="flex justify-between items-baseline">
      <span className="text-[9px] text-wv-muted tracking-widest uppercase">{label}</span>
      <span className={`text-[11px] font-mono ${accent ?? 'text-wv-text'}`}>{value}</span>
    </div>
  );
}

function CmdButton({
  label,
  colour,
  onClick,
  disabled,
}: {
  label: string;
  colour: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`
        flex-1 px-2 py-2 rounded text-[10px] font-bold tracking-wider
        transition-all duration-200
        ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer active:scale-95'}
        ${colour}
      `}
    >
      {label}
    </button>
  );
}

/* ── GPS fix label ───────────────────────────────────────────── */
const GPS_LABELS: Record<number, string> = { 0: 'NO FIX', 1: 'NO FIX', 2: '2D', 3: '3D' };

/* ── Mode colour ─────────────────────────────────────────────── */
function modeColour(mode: string): string {
  switch (mode) {
    case 'GUIDED': return 'text-wv-cyan';
    case 'AUTO':   return 'text-wv-green';
    case 'RTL':    return 'text-wv-amber';
    case 'LAND':   return 'text-wv-amber';
    case 'LOITER': return 'text-wv-green';
    case 'STABILIZE': return 'text-wv-muted';
    case 'OFFLINE': return 'text-wv-muted/50';
    default: return 'text-wv-text';
  }
}

/* ── Battery colour ──────────────────────────────────────────── */
function battColour(pct: number): string {
  if (pct > 50) return 'text-wv-green';
  if (pct > 20) return 'text-wv-amber';
  return 'text-[#FF4444]';
}

/* ── Main component ──────────────────────────────────────────── */

export default function DronePanel({
  fleet,
  isMobile = false,
  onGotoModeChange,
  gotoModeActive = false,
  gotoTargetDroneId = 1,
  waypointModeActive = false,
  waypoints = [],
  selectedWaypointIdx,
  onWaypointModeChange,
  onWaypointsChange,
  onSelectedWaypointChange,
}: DronePanelProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [selectedDroneId, setSelectedDroneId] = useState(1);
  const [takeoffAlt, setTakeoffAlt] = useState(30);
  const [gotoLat, setGotoLat] = useState('');
  const [gotoLon, setGotoLon] = useState('');
  const [gotoAlt, setGotoAlt] = useState('');
  const [guideOpen, setGuideOpen] = useState(false);

  const drone: DroneState = fleet.drones.find((d) => d.id === selectedDroneId) ?? fleet.drones[0] ?? {
    id: selectedDroneId, connected: false, simReady: false, armed: false,
    mode: 'OFFLINE', latitude: 0, longitude: 0, altitude: 0,
    heading: 0, airspeed: 0, groundspeed: 0, batteryVoltage: 0,
    batteryLevel: 0, gpsFix: 0, satellites: 0, statusText: 'No data',
  };
  const canCommand = drone.connected && drone.simReady;
  const canFly = canCommand && drone.armed;

  /* ── Mission steps — drives the step indicator ──────────────── */
  const missionStep =
    !drone.connected ? 0 :
    !drone.simReady  ? 1 :
    !drone.armed     ? 2 :
    drone.altitude < 3 ? 3 :
    drone.mode === 'GUIDED' ? 4 :
    (drone.mode === 'LAND' || drone.mode === 'RTL') ? 5 : 4;

  const STEPS = [
    { n: 1, label: 'Start drone server',     done: drone.connected },
    { n: 2, label: 'Wait for SITL ready',    done: drone.simReady },
    { n: 3, label: 'ARM the vehicle',        done: drone.armed },
    { n: 4, label: 'TAKEOFF to altitude',    done: drone.altitude >= 3 },
    { n: 5, label: 'FLY TO coords / click',  done: missionStep >= 4 && drone.altitude >= 3 },
    { n: 6, label: 'LAND or RTL when done',  done: drone.mode === 'LAND' || drone.mode === 'RTL' },
  ];

  /* ── Panel inner content ────────────────────────────────────── */
  const panelContent = (
    <div className="flex flex-col gap-0">

      {/* ── Drone selector tabs ─────────────────────────────── */}
      <div className="flex border-b border-wv-border">
        {fleet.drones.map((d) => {
          const isActive = d.id === selectedDroneId;
          const dotColour = !d.connected ? 'bg-wv-muted/30' : d.armed ? 'bg-[#FF6B35]' : 'bg-wv-green';
          return (
            <button
              key={d.id}
              onClick={() => setSelectedDroneId(d.id)}
              className={`flex-1 py-1.5 text-[9px] font-bold tracking-widest uppercase transition-colors
                flex items-center justify-center gap-1
                ${isActive ? 'text-wv-cyan border-b-2 border-wv-cyan -mb-px bg-wv-cyan/5' : 'text-wv-muted hover:text-wv-text hover:bg-white/5'}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${dotColour} ${d.armed ? 'animate-pulse' : ''}`} />
              UAV {d.id}
            </button>
          );
        })}
      </div>

      {/* ── Mission Guide (collapsible) ─────────────────────── */}
      <div className="border-b border-wv-border">
        <button
          onClick={() => setGuideOpen((o) => !o)}
          className="w-full flex items-center justify-between px-3 py-2 text-[9px] tracking-widest uppercase text-wv-cyan hover:bg-white/5 transition-colors"
        >
          <span className="flex items-center gap-1.5">
            <span>📋</span>
            <span>Mission Guide</span>
          </span>
          <span className="text-wv-muted">{guideOpen ? '▲' : '▼'}</span>
        </button>

        {guideOpen && (
          <div className="px-3 pb-3 flex flex-col gap-1.5">
            {/* Step list */}
            {STEPS.map(({ n, label, done }) => (
              <div key={n} className="flex items-start gap-2">
                <span className={`mt-0.5 w-4 h-4 rounded-full flex-shrink-0 flex items-center justify-center text-[8px] font-bold
                  ${done ? 'bg-wv-green text-wv-black' : missionStep + 1 === n ? 'bg-wv-cyan/20 text-wv-cyan ring-1 ring-wv-cyan animate-pulse' : 'bg-wv-muted/10 text-wv-muted/40'}`}>
                  {done ? '✓' : n}
                </span>
                <span className={`text-[9px] leading-relaxed ${done ? 'text-wv-green' : missionStep + 1 === n ? 'text-wv-cyan' : 'text-wv-muted/50'}`}>
                  {label}
                </span>
              </div>
            ))}

            {/* Inline instructions */}
            <div className="mt-2 pt-2 border-t border-wv-border/50 flex flex-col gap-1">
              <p className="text-[8px] text-wv-muted/60 leading-relaxed">
                <span className="text-wv-amber">①</span> Enable <span className="text-wv-text">DRONE CTRL</span> layer then run:
              </p>
              <code className="text-[8px] bg-black/40 rounded px-1.5 py-0.5 text-wv-green font-mono break-all">
                python server/drone_server.py
              </code>
              <p className="text-[8px] text-wv-muted/60 leading-relaxed mt-1">
                <span className="text-wv-amber">②</span> Wait ~30 s for <span className="text-wv-green">SITL READY</span>.
              </p>
              <p className="text-[8px] text-wv-muted/60 leading-relaxed">
                <span className="text-wv-amber">③</span> Click <span className="text-[#FF6B35]">ARM</span> then <span className="text-wv-cyan">⬆ TAKEOFF</span>.
              </p>
              <p className="text-[8px] text-wv-muted/60 leading-relaxed">
                <span className="text-wv-amber">④</span> Use <span className="text-wv-green">CLICK-TO-FLY</span> to send the drone to any point on the globe.
              </p>
              <p className="text-[8px] text-wv-muted/60 leading-relaxed">
                <span className="text-wv-amber">⑤</span> Hit <span className="text-[#FF4444]">⟲ RTL</span> to return home or <span className="text-wv-amber">⬇ LAND</span> in place.
              </p>
              <p className="text-[8px] text-wv-muted/40 leading-relaxed mt-1">
                Drone appears over Canberra, AU by default (SITL home).
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Status header */}
      <div className="p-3 border-b border-wv-border">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[9px] text-wv-muted tracking-widest uppercase">Status</span>
          <span className={`text-[9px] font-bold tracking-widest uppercase ${modeColour(drone.mode)}`}>
            {drone.mode}
          </span>
        </div>
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <span className="text-[9px] text-wv-muted tracking-wider uppercase">Server</span>
            <div className="flex items-center gap-1.5">
              <span className={`text-[9px] ${drone.connected ? 'text-wv-green' : 'text-wv-muted/50'}`}>
                {drone.connected ? 'ONLINE' : 'OFFLINE'}
              </span>
              <StatusDot ok={drone.connected} />
            </div>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[9px] text-wv-muted tracking-wider uppercase">SITL SIM</span>
            <div className="flex items-center gap-1.5">
              <span className={`text-[9px] ${drone.simReady ? 'text-wv-green' : 'text-wv-amber'}`}>
                {drone.simReady ? 'READY' : 'INIT'}
              </span>
              <StatusDot ok={drone.simReady} pulse />
            </div>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[9px] text-wv-muted tracking-wider uppercase">Armed</span>
            <div className="flex items-center gap-1.5">
              <span className={`text-[9px] font-bold ${drone.armed ? 'text-[#FF6B35]' : 'text-wv-muted/50'}`}>
                {drone.armed ? 'ARMED' : 'SAFE'}
              </span>
              <StatusDot ok={drone.armed} pulse={drone.armed} />
            </div>
          </div>
        </div>
        {/* Status text */}
        <p className="mt-2 text-[8px] text-wv-muted/70 font-mono truncate" title={drone.statusText}>
          {drone.statusText}
        </p>
      </div>

      {/* Telemetry */}
      <div className="p-3 border-b border-wv-border">
        <div className="text-[9px] text-wv-muted tracking-widest uppercase mb-2">Telemetry</div>
        <div className="flex flex-col gap-1">
          <StatRow
            label="Altitude"
            value={`${drone.altitude.toFixed(1)} m`}
            accent={drone.altitude > 5 ? 'text-wv-cyan' : 'text-wv-text'}
          />
          <StatRow label="Heading" value={`${drone.heading.toFixed(0)}°`} />
          <StatRow label="Airspeed" value={`${drone.airspeed.toFixed(1)} m/s`} />
          <StatRow label="Gnd Speed" value={`${drone.groundspeed.toFixed(1)} m/s`} />
          <StatRow
            label="Battery"
            value={`${drone.batteryLevel.toFixed(0)} %  ${drone.batteryVoltage.toFixed(1)} V`}
            accent={battColour(drone.batteryLevel)}
          />
          <StatRow
            label="GPS"
            value={`${GPS_LABELS[drone.gpsFix] ?? '3D'}  (${drone.satellites} sat)`}
            accent={drone.gpsFix >= 3 ? 'text-wv-green' : 'text-wv-amber'}
          />
          <StatRow
            label="Position"
            value={drone.connected ? `${drone.latitude.toFixed(4)}, ${drone.longitude.toFixed(4)}` : '—'}
            accent="text-wv-text/60"
          />
        </div>
      </div>

      {/* ARM / DISARM */}
      <div className="p-3 border-b border-wv-border">
        <div className="text-[9px] text-wv-muted tracking-widest uppercase mb-2">Control</div>
        <div className="flex gap-1">
          <CmdButton
            label="ARM"
            colour="text-[#FF6B35] bg-[#FF6B35]/10 hover:bg-[#FF6B35]/20"
            disabled={!canCommand || drone.armed}
            onClick={() => fleet.arm(drone.id)}
          />
          <CmdButton
            label="DISARM"
            colour="text-wv-muted bg-white/5 hover:bg-white/10"
            disabled={!canCommand || !drone.armed}
            onClick={() => fleet.disarm(drone.id)}
          />
        </div>
      </div>

      {/* TAKEOFF */}
      <div className="p-3 border-b border-wv-border">
        <div className="text-[9px] text-wv-muted tracking-widest uppercase mb-2">
          Takeoff  <span className="text-wv-cyan">{takeoffAlt} m</span>
        </div>
        <input
          type="range"
          min={5}
          max={120}
          step={5}
          value={takeoffAlt}
          onChange={(e) => setTakeoffAlt(Number(e.target.value))}
          className="w-full accent-wv-cyan mb-2"
        />
        <CmdButton
          label="⬆ TAKEOFF"
          colour="text-wv-cyan bg-wv-cyan/10 hover:bg-wv-cyan/20 w-full"
          disabled={!canFly || drone.altitude > 3}
          onClick={() => fleet.takeoff(drone.id, takeoffAlt)}
        />
      </div>

      {/* GOTO */}
      <div className="p-3 border-b border-wv-border">
        <div className="text-[9px] text-wv-muted tracking-widest uppercase mb-2">Fly To</div>

        {/* Click-to-fly toggle */}
        <button
          onClick={() => onGotoModeChange?.(!gotoModeActive, drone.id)}
          disabled={!canFly}
          className={`
            w-full mb-2 px-2 py-1.5 rounded text-[10px] font-bold tracking-wider
            transition-all duration-200 flex items-center justify-center gap-2
            ${!canFly ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}
            ${gotoModeActive
              ? 'text-wv-green bg-wv-green/15 ring-1 ring-wv-green/30 animate-pulse'
              : 'text-wv-muted bg-white/5 hover:bg-white/10'
            }
          `}
        >
          <span>⊕</span>
          <span>{gotoModeActive ? `CLICK GLOBE → UAV-${gotoTargetDroneId}` : 'CLICK-TO-FLY MODE'}</span>
          <span className={`ml-auto w-1.5 h-1.5 rounded-full ${gotoModeActive ? 'bg-wv-green' : 'bg-wv-muted/30'}`} />
        </button>

        {/* Manual lat/lon input */}
        <div className="flex flex-col gap-1">
          <input
            type="text"
            placeholder="Latitude"
            value={gotoLat}
            onChange={(e) => setGotoLat(e.target.value)}
            className="w-full bg-black/40 border border-wv-border rounded px-2 py-1 text-[10px] font-mono text-wv-text placeholder-wv-muted/40 outline-none focus:border-wv-cyan"
          />
          <input
            type="text"
            placeholder="Longitude"
            value={gotoLon}
            onChange={(e) => setGotoLon(e.target.value)}
            className="w-full bg-black/40 border border-wv-border rounded px-2 py-1 text-[10px] font-mono text-wv-text placeholder-wv-muted/40 outline-none focus:border-wv-cyan"
          />
          <input
            type="text"
            placeholder="Altitude (m, optional)"
            value={gotoAlt}
            onChange={(e) => setGotoAlt(e.target.value)}
            className="w-full bg-black/40 border border-wv-border rounded px-2 py-1 text-[10px] font-mono text-wv-text placeholder-wv-muted/40 outline-none focus:border-wv-cyan"
          />
          <CmdButton
            label="→ FLY TO COORDS"
            colour="text-wv-green bg-wv-green/10 hover:bg-wv-green/20 w-full"
            disabled={!canFly || !gotoLat || !gotoLon}
            onClick={() => {
              const lat = parseFloat(gotoLat);
              const lon = parseFloat(gotoLon);
              const alt = gotoAlt ? parseFloat(gotoAlt) : undefined;
              if (!isNaN(lat) && !isNaN(lon)) fleet.goto(drone.id, lat, lon, alt);
            }}
          />
        </div>
      </div>

      {/* MISSION PLANNER */}
      <div className="p-3 border-b border-wv-border">
        <div className="text-[9px] text-wv-muted tracking-widest uppercase mb-2">Mission Planner</div>

        {/* Click-to-add-waypoint toggle */}
        <button
          onClick={() => onWaypointModeChange?.(!waypointModeActive)}
          disabled={!canCommand}
          className={`
            w-full mb-2 px-2 py-1.5 rounded text-[10px] font-bold tracking-wider
            transition-all duration-200 flex items-center justify-center gap-2
            ${!canCommand ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}
            ${waypointModeActive
              ? 'text-wv-green bg-wv-green/15 ring-1 ring-wv-green/30 animate-pulse'
              : 'text-wv-muted bg-white/5 hover:bg-white/10'
            }
          `}
        >
          <span>📍</span>
          <span>{waypointModeActive ? 'CLICK GLOBE TO ADD WP' : 'ADD WAYPOINTS'}</span>
          <span className={`ml-auto w-1.5 h-1.5 rounded-full ${waypointModeActive ? 'bg-wv-green' : 'bg-wv-muted/30'}`} />
        </button>

        {/* Geometric presets */}
        <div className="flex gap-1 mb-1">
          {(['circle', 'square', 'polygon'] as const).map(preset => (
            <button
              key={preset}
              disabled={!canCommand}
              onClick={() => {
                const center = { lat: drone.latitude, lon: drone.longitude };
                const alt = drone.altitude > 5 ? drone.altitude : 30;
                const radius = 0.0005; // ~55 m
                let pts: { lat: number; lon: number }[] = [];
                if (preset === 'circle') {
                  for (let i = 0; i < 12; i++) {
                    const a = (i * 2 * Math.PI) / 12;
                    pts.push({ lat: center.lat + radius * Math.cos(a), lon: center.lon + radius * Math.sin(a) });
                  }
                  pts.push(pts[0]); // close the loop
                } else if (preset === 'square') {
                  pts = [
                    { lat: center.lat + radius, lon: center.lon - radius },
                    { lat: center.lat + radius, lon: center.lon + radius },
                    { lat: center.lat - radius, lon: center.lon + radius },
                    { lat: center.lat - radius, lon: center.lon - radius },
                    { lat: center.lat + radius, lon: center.lon - radius }, // close
                  ];
                } else {
                  // Pentagon
                  for (let i = 0; i < 5; i++) {
                    const a = (i * 2 * Math.PI) / 5 - Math.PI / 2;
                    pts.push({ lat: center.lat + radius * Math.cos(a), lon: center.lon + radius * Math.sin(a) });
                  }
                  pts.push(pts[0]);
                }
                const newWps: Waypoint[] = pts.map((p, i) => ({ id: Date.now() + i, latitude: p.lat, longitude: p.lon, altitude: alt, action: 'goto' as WaypointAction }));
                onWaypointsChange?.(newWps);
                onSelectedWaypointChange?.(undefined);
              }}
              className={`flex-1 px-1 py-1.5 rounded text-[9px] font-bold tracking-wider
                transition-all duration-200
                ${!canCommand ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer active:scale-95'}
                text-wv-cyan bg-wv-cyan/10 hover:bg-wv-cyan/20`}
            >
              {preset === 'circle' ? '◯ Circle' : preset === 'square' ? '◻ Square' : '⬠ Polygon'}
            </button>
          ))}
        </div>

        {/* Objective presets */}
        <div className="flex gap-1 mb-2">
          <button
            disabled={!canCommand}
            onClick={() => {
              const alt = drone.altitude > 5 ? drone.altitude : 30;
              const newWps: Waypoint[] = [{
                id: Date.now(), latitude: drone.latitude, longitude: drone.longitude,
                altitude: alt, action: 'orbit', radius: 30, laps: 2,
              }];
              onWaypointsChange?.(newWps);
              onSelectedWaypointChange?.(0);
            }}
            className={`flex-1 px-1 py-1.5 rounded text-[9px] font-bold tracking-wider transition-all duration-200
              ${!canCommand ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer active:scale-95'}
              text-wv-amber bg-wv-amber/10 hover:bg-wv-amber/20`}
          >
            ↻ Orbit
          </button>
          <button
            disabled={!canCommand}
            onClick={() => {
              const alt = drone.altitude > 5 ? drone.altitude : 30;
              const newWps: Waypoint[] = [{
                id: Date.now(), latitude: drone.latitude, longitude: drone.longitude,
                altitude: alt, action: 'loiter', duration: 30,
              }];
              onWaypointsChange?.(newWps);
              onSelectedWaypointChange?.(0);
            }}
            className={`flex-1 px-1 py-1.5 rounded text-[9px] font-bold tracking-wider transition-all duration-200
              ${!canCommand ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer active:scale-95'}
              text-wv-green bg-wv-green/10 hover:bg-wv-green/20`}
          >
            ◎ Loiter
          </button>
          <button
            disabled={!canCommand}
            onClick={() => {
              const alt = drone.altitude > 5 ? drone.altitude : 30;
              const newWps: Waypoint[] = [{
                id: Date.now(), latitude: drone.latitude, longitude: drone.longitude,
                altitude: alt, action: 'survey', surveyWidth: 50, surveyLength: 50, surveySpacing: 10,
              }];
              onWaypointsChange?.(newWps);
              onSelectedWaypointChange?.(0);
            }}
            className={`flex-1 px-1 py-1.5 rounded text-[9px] font-bold tracking-wider transition-all duration-200
              ${!canCommand ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer active:scale-95'}
              text-[#FF6B35] bg-[#FF6B35]/10 hover:bg-[#FF6B35]/20`}
          >
            ▦ Survey
          </button>
        </div>

        {/* Waypoint list */}
        {waypoints.length > 0 && (
          <div className="flex flex-col gap-1 mb-2 max-h-52 overflow-y-auto">
            {waypoints.map((wp, i) => {
              const isSel = i === selectedWaypointIdx;
              const actionIcons: Record<string, string> = { goto: '→', loiter: '◎', orbit: '↻', survey: '▦' };
              return (
                <div key={wp.id}>
                  <div
                    onClick={() => onSelectedWaypointChange?.(isSel ? undefined : i)}
                    className={`flex items-center gap-1 px-1.5 py-1 rounded cursor-pointer text-[9px] font-mono transition-colors
                      ${isSel ? 'bg-[#FF6B35]/15 ring-1 ring-[#FF6B35]/40 text-[#FF6B35]' : 'bg-white/5 hover:bg-white/10 text-wv-text'}`}
                  >
                    <span className="text-[8px] text-wv-muted w-5 flex-shrink-0">WP{i + 1}</span>
                    <span className="text-[8px] w-3 flex-shrink-0">{actionIcons[wp.action] ?? '→'}</span>
                    {isSel ? (
                      <div className="flex gap-0.5 flex-1 items-center" onClick={e => e.stopPropagation()}>
                        <input type="text" value={wp.latitude.toFixed(5)}
                          onChange={e => { const v = parseFloat(e.target.value); if (!isNaN(v)) { const u = [...waypoints]; u[i] = { ...wp, latitude: v }; onWaypointsChange?.(u); } }}
                          className="w-[65px] bg-black/60 border border-wv-border rounded px-1 py-0.5 text-[8px] text-wv-text outline-none focus:border-[#FF6B35]" />
                        <input type="text" value={wp.longitude.toFixed(5)}
                          onChange={e => { const v = parseFloat(e.target.value); if (!isNaN(v)) { const u = [...waypoints]; u[i] = { ...wp, longitude: v }; onWaypointsChange?.(u); } }}
                          className="w-[65px] bg-black/60 border border-wv-border rounded px-1 py-0.5 text-[8px] text-wv-text outline-none focus:border-[#FF6B35]" />
                        <input type="text" value={wp.altitude.toFixed(0)}
                          onChange={e => { const v = parseFloat(e.target.value); if (!isNaN(v)) { const u = [...waypoints]; u[i] = { ...wp, altitude: Math.max(5, v) }; onWaypointsChange?.(u); } }}
                          className="w-[30px] bg-black/60 border border-wv-border rounded px-1 py-0.5 text-[8px] text-wv-cyan outline-none focus:border-[#FF6B35]" />
                        <button onClick={() => { onWaypointsChange?.(waypoints.filter((_, j) => j !== i)); onSelectedWaypointChange?.(undefined); }}
                          className="px-1 text-[#FF4444] hover:bg-[#FF4444]/20 rounded text-[10px]" title="Remove">✕</button>
                      </div>
                    ) : (
                      <span className="flex-1 truncate">
                        {wp.latitude.toFixed(4)}, {wp.longitude.toFixed(4)}
                        <span className="text-wv-cyan ml-1">{wp.altitude.toFixed(0)}m</span>
                        <span className="text-wv-muted ml-1 text-[7px] uppercase">{wp.action}</span>
                      </span>
                    )}
                  </div>
                  {/* Action config (shown when selected) */}
                  {isSel && (
                    <div className="ml-6 mt-0.5 p-1.5 rounded bg-black/30 border border-wv-border/50 space-y-1" onClick={e => e.stopPropagation()}>
                      <div className="flex items-center gap-1">
                        <span className="text-[7px] text-wv-muted tracking-widest w-10">ACTION</span>
                        <select
                          value={wp.action}
                          onChange={e => { const u = [...waypoints]; u[i] = { ...wp, action: e.target.value as WaypointAction }; onWaypointsChange?.(u); }}
                          className="flex-1 bg-black/60 border border-wv-border rounded px-1 py-0.5 text-[8px] text-wv-text outline-none focus:border-wv-cyan"
                        >
                          <option value="goto">→ Goto</option>
                          <option value="loiter">◎ Loiter</option>
                          <option value="orbit">↻ Orbit</option>
                          <option value="survey">▦ Survey</option>
                        </select>
                      </div>
                      {wp.action === 'loiter' && (
                        <div className="flex items-center gap-1">
                          <span className="text-[7px] text-wv-muted tracking-widest w-10">TIME</span>
                          <input type="number" min={1} max={600} value={wp.duration ?? 10}
                            onChange={e => { const u = [...waypoints]; u[i] = { ...wp, duration: Number(e.target.value) }; onWaypointsChange?.(u); }}
                            className="w-14 bg-black/60 border border-wv-border rounded px-1 py-0.5 text-[8px] text-wv-text outline-none focus:border-wv-cyan" />
                          <span className="text-[7px] text-wv-muted">sec</span>
                        </div>
                      )}
                      {wp.action === 'orbit' && (
                        <>
                          <div className="flex items-center gap-1">
                            <span className="text-[7px] text-wv-muted tracking-widest w-10">RADIUS</span>
                            <input type="number" min={5} max={500} value={wp.radius ?? 20}
                              onChange={e => { const u = [...waypoints]; u[i] = { ...wp, radius: Number(e.target.value) }; onWaypointsChange?.(u); }}
                              className="w-14 bg-black/60 border border-wv-border rounded px-1 py-0.5 text-[8px] text-wv-text outline-none focus:border-wv-cyan" />
                            <span className="text-[7px] text-wv-muted">m</span>
                          </div>
                          <div className="flex items-center gap-1">
                            <span className="text-[7px] text-wv-muted tracking-widest w-10">LAPS</span>
                            <input type="number" min={0.5} max={20} step={0.5} value={wp.laps ?? 1}
                              onChange={e => { const u = [...waypoints]; u[i] = { ...wp, laps: Number(e.target.value) }; onWaypointsChange?.(u); }}
                              className="w-14 bg-black/60 border border-wv-border rounded px-1 py-0.5 text-[8px] text-wv-text outline-none focus:border-wv-cyan" />
                          </div>
                        </>
                      )}
                      {wp.action === 'survey' && (
                        <>
                          <div className="flex items-center gap-1">
                            <span className="text-[7px] text-wv-muted tracking-widest w-10">W×L</span>
                            <input type="number" min={10} max={500} value={wp.surveyWidth ?? 40}
                              onChange={e => { const u = [...waypoints]; u[i] = { ...wp, surveyWidth: Number(e.target.value) }; onWaypointsChange?.(u); }}
                              className="w-12 bg-black/60 border border-wv-border rounded px-1 py-0.5 text-[8px] text-wv-text outline-none focus:border-wv-cyan" />
                            <span className="text-[7px] text-wv-muted">×</span>
                            <input type="number" min={10} max={500} value={wp.surveyLength ?? 40}
                              onChange={e => { const u = [...waypoints]; u[i] = { ...wp, surveyLength: Number(e.target.value) }; onWaypointsChange?.(u); }}
                              className="w-12 bg-black/60 border border-wv-border rounded px-1 py-0.5 text-[8px] text-wv-text outline-none focus:border-wv-cyan" />
                            <span className="text-[7px] text-wv-muted">m</span>
                          </div>
                          <div className="flex items-center gap-1">
                            <span className="text-[7px] text-wv-muted tracking-widest w-10">SPACE</span>
                            <input type="number" min={2} max={50} value={wp.surveySpacing ?? 10}
                              onChange={e => { const u = [...waypoints]; u[i] = { ...wp, surveySpacing: Number(e.target.value) }; onWaypointsChange?.(u); }}
                              className="w-14 bg-black/60 border border-wv-border rounded px-1 py-0.5 text-[8px] text-wv-text outline-none focus:border-wv-cyan" />
                            <span className="text-[7px] text-wv-muted">m between legs</span>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Execute / Clear / Swarm */}
        <div className="flex flex-col gap-1">
          <div className="flex gap-1">
            <CmdButton
              label={`▶ FLY MISSION (${waypoints.length} WP)`}
              colour="text-wv-green bg-wv-green/10 hover:bg-wv-green/20"
              disabled={!canFly || waypoints.length === 0}
              onClick={() => fleet.runMission(drone.id, waypoints)}
            />
            <button
              onClick={() => { onWaypointsChange?.([]); onSelectedWaypointChange?.(undefined); }}
              disabled={waypoints.length === 0}
              className={`px-2 py-2 rounded text-[10px] font-bold tracking-wider transition-all duration-200
                ${waypoints.length === 0 ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer active:scale-95'}
                text-wv-muted bg-white/5 hover:bg-white/10`}
            >
              ✕
            </button>
          </div>
          {/* Swarm mission — send to all armed drones */}
          {fleet.drones.filter(d => d.armed).length > 1 && waypoints.length > 0 && (
            <CmdButton
              label={`⬡ SWARM MISSION (${fleet.drones.filter(d => d.armed).length} drones)`}
              colour="text-wv-amber bg-wv-amber/10 hover:bg-wv-amber/20"
              disabled={waypoints.length === 0}
              onClick={() => {
                const armedIds = fleet.drones.filter(d => d.armed).map(d => d.id);
                fleet.runSwarmMission(armedIds, waypoints);
              }}
            />
          )}
        </div>
      </div>

      {/* LAND / RTL */}
      <div className="p-3">
        <div className="text-[9px] text-wv-muted tracking-widest uppercase mb-2">Navigate</div>
        <div className="flex gap-1">
          <CmdButton
            label="⬇ LAND"
            colour="text-wv-amber bg-wv-amber/10 hover:bg-wv-amber/20"
            disabled={!canFly}
            onClick={() => fleet.land(drone.id)}
          />
          <CmdButton
            label="⟲ RTL"
            colour="text-[#FF4444] bg-[#FF4444]/10 hover:bg-[#FF4444]/20"
            disabled={!canFly}
            onClick={() => fleet.rtl(drone.id)}
          />
        </div>
      </div>
    </div>
  );

  /* ── Mobile render ───────────────────────────────────────────── */
  if (isMobile) {
    return (
      <>
        <button
          onClick={() => setMobileOpen(true)}
          className="fixed top-16 left-3 z-40 w-11 h-11 rounded-lg panel-glass
                     flex items-center justify-center
                     text-wv-cyan hover:bg-white/10 transition-colors
                     select-none active:scale-95"
          aria-label="Open drone panel"
        >
          <span className="text-lg">🚁</span>
          {fleet.drones.some((d) => d.armed) && (
            <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-[#FF6B35] animate-pulse" />
          )}
        </button>
        <MobileModal
          open={mobileOpen}
          onClose={() => setMobileOpen(false)}
          title="Drone Control"
          icon="🚁"
          accent="bg-wv-cyan"
        >
          {panelContent}
        </MobileModal>
      </>
    );
  }

  /* ── Desktop render ─────────────────────────────────────────── */
  return (
    <div className="fixed top-4 right-64 w-52 panel-glass rounded-lg overflow-hidden z-40 select-none max-h-[calc(100vh-2rem)] overflow-y-auto">
      {/* Header */}
      <div className="px-3 py-2 border-b border-wv-border flex items-center gap-2">
        <span className="text-sm">🚁</span>
        <span className="text-[10px] font-bold tracking-widest text-wv-cyan uppercase">
          Drone CTRL
        </span>
        {fleet.drones.some((d) => d.armed) && (
          <span className="ml-auto text-[8px] text-[#FF6B35] font-bold tracking-wider animate-pulse">
            ARMED
          </span>
        )}
      </div>
      {panelContent}
    </div>
  );
}
