import { useState } from 'react';
import type { AgentsState, VehicleState, VehicleType, PersonnelAgent, EventItem, AssetItem, Waypoint, WaypointAction } from '../../hooks/useAgents';
import MobileModal from './MobileModal';

// ─── Prop types ───────────────────────────────────────────────────────────────

export interface AgentPlaceMode {
  agentType: 'personnel' | 'event' | 'asset';
  data: Record<string, string>;
}

interface AgentPanelProps {
  agents: AgentsState;
  isMobile?: boolean;
  onPlaceModeChange?: (mode: AgentPlaceMode | null) => void;
  placeModeActive?: boolean;
  // Vehicle interaction callbacks
  onGotoModeChange?: (active: boolean, vehicleType: VehicleType, vehicleId: number) => void;
  gotoModeActive?: boolean;
  gotoTargetVehicleType?: VehicleType;
  gotoTargetVehicleId?: number;
  // Waypoint mission planner
  waypointModeActive?: boolean;
  waypoints?: Waypoint[];
  selectedWaypointIdx?: number;
  onWaypointModeChange?: (active: boolean) => void;
  onWaypointsChange?: (wps: Waypoint[]) => void;
  onSelectedWaypointChange?: (idx: number | undefined) => void;
}

type Tab = 'vehicles' | 'personnel' | 'events' | 'assets';

// ─── Shared helpers ───────────────────────────────────────────────────────────

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <div className="text-[9px] text-wv-muted tracking-widest uppercase mb-2">{children}</div>;
}

function EmptyState({ label }: { label: string }) {
  return <p className="text-[10px] text-wv-muted/50 italic text-center py-3">{label}</p>;
}

function StatRow({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div className="flex justify-between items-baseline">
      <span className="text-[9px] text-wv-muted tracking-widest uppercase">{label}</span>
      <span className={`text-[11px] font-mono ${accent ?? 'text-wv-text'}`}>{value}</span>
    </div>
  );
}

function CmdButton({ label, colour, onClick, disabled }: {
  label: string; colour: string; onClick: () => void; disabled?: boolean;
}) {
  return (
    <button onClick={onClick} disabled={disabled}
      className={`flex-1 px-2 py-1.5 rounded text-[10px] font-bold tracking-wider transition-all duration-200
        ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer active:scale-95'} ${colour}`}
    >{label}</button>
  );
}

const GPS_LABELS: Record<number, string> = { 0: 'NO FIX', 1: 'NO FIX', 2: '2D', 3: '3D' };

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

function battColour(pct: number): string {
  if (pct > 50) return 'text-wv-green';
  if (pct > 20) return 'text-wv-amber';
  return 'text-wv-red';
}

// ─── Fleet Config section ─────────────────────────────────────────────────────

function FleetConfig({ agents }: { agents: AgentsState }) {
  const [droneCount, setDroneCount] = useState(agents.fleetConfig.drones);
  const [roverCount, setRoverCount] = useState(agents.fleetConfig.rovers);
  const [shipCount, setShipCount] = useState(agents.fleetConfig.ships);
  const [dogCount, setDogCount] = useState(agents.fleetConfig.dogs);
  const [applying, setApplying] = useState(false);

  const changed = droneCount !== agents.fleetConfig.drones
    || roverCount !== agents.fleetConfig.rovers
    || shipCount !== agents.fleetConfig.ships
    || dogCount !== agents.fleetConfig.dogs;

  const handleApply = async () => {
    setApplying(true);
    await agents.configureFleet(droneCount, roverCount, shipCount, dogCount);
    setApplying(false);
  };

  return (
    <div className="p-3 border-b border-wv-border">
      <SectionLabel>Fleet Size</SectionLabel>
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[9px] text-wv-muted w-14">Drones</span>
          <input type="range" min={0} max={agents.fleetConfig.maxDrones} value={droneCount}
            onChange={e => setDroneCount(Number(e.target.value))}
            className="flex-1 accent-wv-cyan" />
          <span className="text-[11px] font-mono text-wv-cyan w-6 text-right">{droneCount}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[9px] text-wv-muted w-14">Rovers</span>
          <input type="range" min={0} max={agents.fleetConfig.maxRovers} value={roverCount}
            onChange={e => setRoverCount(Number(e.target.value))}
            className="flex-1 accent-wv-amber" />
          <span className="text-[11px] font-mono text-wv-amber w-6 text-right">{roverCount}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[9px] text-wv-muted w-14">Ships</span>
          <input type="range" min={0} max={agents.fleetConfig.maxShips} value={shipCount}
            onChange={e => setShipCount(Number(e.target.value))}
            className="flex-1 accent-[#38BDF8]" />
          <span className="text-[11px] font-mono text-[#38BDF8] w-6 text-right">{shipCount}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[9px] text-wv-muted w-14">Dogs</span>
          <input type="range" min={0} max={agents.fleetConfig.maxDogs} value={dogCount}
            onChange={e => setDogCount(Number(e.target.value))}
            className="flex-1 accent-[#C084FC]" />
          <span className="text-[11px] font-mono text-[#C084FC] w-6 text-right">{dogCount}</span>
        </div>
        {changed && (
          <button onClick={handleApply} disabled={applying}
            className={`w-full py-1.5 rounded text-[10px] font-medium transition-colors
              ${applying ? 'text-wv-muted bg-white/5' : 'text-wv-cyan bg-wv-cyan/10 hover:bg-wv-cyan/20'}`}
          >{applying ? 'Applying…' : 'Apply Fleet Changes'}</button>
        )}
      </div>
    </div>
  );
}

// ─── Vehicle card (shared for drone & rover) ──────────────────────────────────

function VehicleCard({
  vehicle, vehicleType, agents, isExpanded, onToggle,
  // Goto + waypoint props (only when expanded)
  onGotoModeChange, gotoModeActive, gotoTargetMatch,
  waypointModeActive, waypoints, selectedWaypointIdx,
  onWaypointModeChange, onWaypointsChange, onSelectedWaypointChange,
}: {
  vehicle: VehicleState;
  vehicleType: VehicleType;
  agents: AgentsState;
  isExpanded: boolean;
  onToggle: () => void;
  onGotoModeChange?: (active: boolean, vehicleType: VehicleType, vehicleId: number) => void;
  gotoModeActive?: boolean;
  gotoTargetMatch?: boolean;
  waypointModeActive?: boolean;
  waypoints?: Waypoint[];
  selectedWaypointIdx?: number;
  onWaypointModeChange?: (active: boolean) => void;
  onWaypointsChange?: (wps: Waypoint[]) => void;
  onSelectedWaypointChange?: (idx: number | undefined) => void;
}) {
  const [takeoffAlt, setTakeoffAlt] = useState(30);
  const [gotoLat, setGotoLat] = useState('');
  const [gotoLon, setGotoLon] = useState('');
  const [gotoAlt, setGotoAlt] = useState('');

  const isDrone = vehicleType === 'drone';
  const isGroundOnly = vehicleType === 'rover' || vehicleType === 'ship' || vehicleType === 'dog';
  const VEHICLE_META: Record<string, { icon: string; labelPrefix: string; armedColor: string; unarmedColor: string; dotArmed: string }> = {
    drone: { icon: '🚁', labelPrefix: 'Drone', armedColor: 'text-[#FF6B35]', unarmedColor: 'text-wv-cyan', dotArmed: 'bg-[#FF6B35]' },
    rover: { icon: '🚗', labelPrefix: 'Rover', armedColor: 'text-wv-amber', unarmedColor: 'text-wv-muted', dotArmed: 'bg-wv-amber' },
    ship:  { icon: '🚢', labelPrefix: 'Ship',  armedColor: 'text-[#38BDF8]', unarmedColor: 'text-wv-muted', dotArmed: 'bg-[#38BDF8]' },
    dog:   { icon: '🐕', labelPrefix: 'Dog',   armedColor: 'text-[#C084FC]', unarmedColor: 'text-wv-muted', dotArmed: 'bg-[#C084FC]' },
  };
  const meta = VEHICLE_META[vehicleType] ?? VEHICLE_META.drone;
  const icon = meta.icon;
  const label = `${meta.labelPrefix} ${vehicle.id}`;
  const accentColor = vehicle.armed ? meta.armedColor : meta.unarmedColor;
  const dotColor = !vehicle.connected ? 'bg-wv-muted/30' : vehicle.armed ? meta.dotArmed : 'bg-wv-green';

  const canCommand = vehicle.connected && vehicle.simReady;
  const canFly = canCommand && vehicle.armed;

  return (
    <div className="border border-wv-border rounded overflow-hidden">
      {/* Collapsed header */}
      <button onClick={onToggle}
        className="w-full flex items-center gap-2 px-2 py-1.5 hover:bg-white/5 transition-colors text-left"
      >
        <span className={`w-1.5 h-1.5 rounded-full ${dotColor} ${vehicle.armed ? 'animate-pulse' : ''}`} />
        <span className="text-sm">{icon}</span>
        <span className={`text-[10px] font-bold flex-1 ${accentColor}`}>{label}</span>
        <span className={`text-[8px] font-mono ${modeColour(vehicle.mode)}`}>{vehicle.mode}</span>
        <span className="text-[8px] text-wv-muted">{isExpanded ? '▲' : '▼'}</span>
      </button>

      {!isExpanded && (
        <div className="px-2 pb-1.5 text-[8px] text-wv-muted/70 font-mono truncate">
          {vehicle.statusText}
        </div>
      )}

      {isExpanded && (
        <div className="border-t border-wv-border">
          {/* Status */}
          <div className="p-2 border-b border-wv-border">
            <div className="flex flex-col gap-0.5">
              <div className="flex justify-between">
                <span className="text-[8px] text-wv-muted">Server</span>
                <span className={`text-[8px] ${vehicle.connected ? 'text-wv-green' : 'text-wv-muted/50'}`}>
                  {vehicle.connected ? 'Online' : 'Offline'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[8px] text-wv-muted">SITL</span>
                <span className={`text-[8px] ${vehicle.simReady ? 'text-wv-green' : 'text-wv-amber'}`}>
                  {vehicle.simReady ? 'Ready' : 'Init'}
                </span>
              </div>
            </div>
            <p className="mt-1 text-[8px] text-wv-muted/70 font-mono truncate">{vehicle.statusText}</p>
          </div>

          {/* Telemetry */}
          <div className="p-2 border-b border-wv-border">
            <div className="flex flex-col gap-0.5">
              {isDrone && <StatRow label="Alt" value={`${vehicle.altitude.toFixed(1)} m`} accent={vehicle.altitude > 5 ? 'text-wv-cyan' : 'text-wv-text'} />}
              <StatRow label="Hdg" value={`${vehicle.heading.toFixed(0)}°`} />
              <StatRow label="Speed" value={`${vehicle.groundspeed.toFixed(1)} m/s`} />
              <StatRow label="Batt" value={`${vehicle.batteryLevel.toFixed(0)}%`} accent={battColour(vehicle.batteryLevel)} />
              {vehicle.connected && (
                <StatRow label="Pos" value={`${vehicle.latitude.toFixed(4)}, ${vehicle.longitude.toFixed(4)}`} accent="text-wv-text/60" />
              )}
            </div>
          </div>

          {/* Arm / Disarm */}
          <div className="p-2 border-b border-wv-border">
            <div className="flex gap-1">
              <CmdButton label="Arm" colour="text-[#FF6B35] bg-[#FF6B35]/10 hover:bg-[#FF6B35]/20"
                disabled={!canCommand || vehicle.armed}
                onClick={() => agents.arm(vehicleType, vehicle.id)} />
              <CmdButton label="Disarm" colour="text-wv-muted bg-white/5 hover:bg-white/10"
                disabled={!canCommand || !vehicle.armed}
                onClick={() => agents.disarm(vehicleType, vehicle.id)} />
            </div>
          </div>

          {/* Takeoff (drones only) */}
          {isDrone && (
            <div className="p-2 border-b border-wv-border">
              <div className="text-[8px] text-wv-muted tracking-widest uppercase mb-1">
                Takeoff <span className="text-wv-cyan">{takeoffAlt}m</span>
              </div>
              <input type="range" min={5} max={120} step={5} value={takeoffAlt}
                onChange={e => setTakeoffAlt(Number(e.target.value))}
                className="w-full accent-wv-cyan mb-1" />
              <CmdButton label="⬆ Takeoff" colour="text-wv-cyan bg-wv-cyan/10 hover:bg-wv-cyan/20 w-full"
                disabled={!canFly || vehicle.altitude > 3}
                onClick={() => agents.takeoff(vehicle.id, takeoffAlt)} />
            </div>
          )}

          {/* Click-to-fly */}
          <div className="p-2 border-b border-wv-border">
            <button
              onClick={() => onGotoModeChange?.(!gotoModeActive || !gotoTargetMatch, vehicleType, vehicle.id)}
              disabled={!canFly}
              className={`w-full mb-1.5 px-2 py-1.5 rounded text-[9px] font-bold tracking-wider transition-all duration-200 flex items-center justify-center gap-2
                ${!canFly ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}
                ${gotoModeActive && gotoTargetMatch
                  ? 'text-wv-green bg-wv-green/15 ring-1 ring-wv-green/30 animate-pulse'
                  : 'text-wv-muted bg-white/5 hover:bg-white/10'}`}
            >
              <span>⊕</span>
              <span>{gotoModeActive && gotoTargetMatch ? `Click Globe → ${label}` : 'Click-to-go'}</span>
            </button>

            {/* Manual coords */}
            <div className="flex flex-col gap-0.5">
              <div className="flex gap-0.5">
                <input type="text" placeholder="Lat" value={gotoLat} onChange={e => setGotoLat(e.target.value)}
                  className="flex-1 bg-black/40 border border-wv-border rounded px-1.5 py-1 text-[9px] font-mono text-wv-text placeholder-wv-muted/40 outline-none focus:border-wv-cyan" />
                <input type="text" placeholder="Lon" value={gotoLon} onChange={e => setGotoLon(e.target.value)}
                  className="flex-1 bg-black/40 border border-wv-border rounded px-1.5 py-1 text-[9px] font-mono text-wv-text placeholder-wv-muted/40 outline-none focus:border-wv-cyan" />
              </div>
              {!isGroundOnly && (
                <input type="text" placeholder="Alt (m)" value={gotoAlt} onChange={e => setGotoAlt(e.target.value)}
                  className="w-full bg-black/40 border border-wv-border rounded px-1.5 py-1 text-[9px] font-mono text-wv-text placeholder-wv-muted/40 outline-none focus:border-wv-cyan" />
              )}
              <CmdButton label="→ Fly to coords" colour="text-wv-green bg-wv-green/10 hover:bg-wv-green/20 w-full"
                disabled={!canFly || !gotoLat || !gotoLon}
                onClick={() => {
                  const lat = parseFloat(gotoLat);
                  const lon = parseFloat(gotoLon);
                  const alt = gotoAlt ? parseFloat(gotoAlt) : undefined;
                  if (!isNaN(lat) && !isNaN(lon)) agents.gotoVehicle(vehicleType, vehicle.id, lat, lon, alt);
                }} />
            </div>
          </div>

          {/* Mission planner (drones only for now) */}
          {isDrone && (
            <div className="p-2 border-b border-wv-border">
              <SectionLabel>Mission Planner</SectionLabel>
              <button
                onClick={() => onWaypointModeChange?.(!waypointModeActive)}
                disabled={!canCommand}
                className={`w-full mb-1.5 px-2 py-1.5 rounded text-[9px] font-bold tracking-wider transition-all duration-200 flex items-center justify-center gap-2
                  ${!canCommand ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}
                  ${waypointModeActive
                    ? 'text-wv-green bg-wv-green/15 ring-1 ring-wv-green/30 animate-pulse'
                    : 'text-wv-muted bg-white/5 hover:bg-white/10'}`}
              >
                <span>📍</span>
                <span>{waypointModeActive ? 'Click Globe to Add WP' : 'Add Waypoints'}</span>
              </button>

              {/* Preset buttons */}
              <div className="flex gap-1 mb-1">
                {(['circle', 'square', 'polygon'] as const).map(preset => (
                  <button key={preset} disabled={!canCommand}
                    onClick={() => {
                      const center = { lat: vehicle.latitude, lon: vehicle.longitude };
                      const alt = vehicle.altitude > 5 ? vehicle.altitude : 30;
                      const radius = 0.0005;
                      let pts: { lat: number; lon: number }[] = [];
                      if (preset === 'circle') {
                        for (let i = 0; i < 12; i++) {
                          const a = (i * 2 * Math.PI) / 12;
                          pts.push({ lat: center.lat + radius * Math.cos(a), lon: center.lon + radius * Math.sin(a) });
                        }
                        pts.push(pts[0]);
                      } else if (preset === 'square') {
                        pts = [
                          { lat: center.lat + radius, lon: center.lon - radius },
                          { lat: center.lat + radius, lon: center.lon + radius },
                          { lat: center.lat - radius, lon: center.lon + radius },
                          { lat: center.lat - radius, lon: center.lon - radius },
                          { lat: center.lat + radius, lon: center.lon - radius },
                        ];
                      } else {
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
                    className={`flex-1 px-1 py-1 rounded text-[8px] font-bold transition-all duration-200
                      ${!canCommand ? 'opacity-40' : 'active:scale-95'} text-wv-cyan bg-wv-cyan/10 hover:bg-wv-cyan/20`}
                  >
                    {preset === 'circle' ? '◯ Circle' : preset === 'square' ? '◻ Square' : '⬠ Polygon'}
                  </button>
                ))}
              </div>

              <div className="flex gap-1 mb-1.5">
                {([
                  { action: 'orbit' as const, label: '↻ Orbit', cls: 'text-wv-amber bg-wv-amber/10 hover:bg-wv-amber/20' },
                  { action: 'loiter' as const, label: '◎ Loiter', cls: 'text-wv-green bg-wv-green/10 hover:bg-wv-green/20' },
                  { action: 'survey' as const, label: '▦ Survey', cls: 'text-[#FF6B35] bg-[#FF6B35]/10 hover:bg-[#FF6B35]/20' },
                ] as const).map(({ action, label: lbl, cls }) => (
                  <button key={action} disabled={!canCommand}
                    onClick={() => {
                      const alt = vehicle.altitude > 5 ? vehicle.altitude : 30;
                      const wp: Waypoint = {
                        id: Date.now(), latitude: vehicle.latitude, longitude: vehicle.longitude,
                        altitude: alt, action,
                        ...(action === 'orbit' ? { radius: 30, laps: 2 } : {}),
                        ...(action === 'loiter' ? { duration: 30 } : {}),
                        ...(action === 'survey' ? { surveyWidth: 50, surveyLength: 50, surveySpacing: 10 } : {}),
                      };
                      onWaypointsChange?.([wp]);
                      onSelectedWaypointChange?.(0);
                    }}
                    className={`flex-1 px-1 py-1 rounded text-[8px] font-bold transition-all duration-200
                      ${!canCommand ? 'opacity-40' : 'active:scale-95'} ${cls}`}
                  >{lbl}</button>
                ))}
              </div>

              {/* Waypoint list */}
              {(waypoints ?? []).length > 0 && (
                <div className="flex flex-col gap-0.5 mb-1.5 max-h-40 overflow-y-auto">
                  {(waypoints ?? []).map((wp, i) => {
                    const isSel = i === selectedWaypointIdx;
                    const actionIcons: Record<string, string> = { goto: '→', loiter: '◎', orbit: '↻', survey: '▦' };
                    return (
                      <div key={wp.id}
                        onClick={() => onSelectedWaypointChange?.(isSel ? undefined : i)}
                        className={`flex items-center gap-1 px-1.5 py-1 rounded cursor-pointer text-[8px] font-mono transition-colors
                          ${isSel ? 'bg-[#FF6B35]/15 ring-1 ring-[#FF6B35]/40 text-[#FF6B35]' : 'bg-white/5 hover:bg-white/10 text-wv-text'}`}
                      >
                        <span className="text-wv-muted w-4 shrink-0">W{i + 1}</span>
                        <span className="w-3 shrink-0">{actionIcons[wp.action] ?? '→'}</span>
                        <span className="flex-1 truncate">
                          {wp.latitude.toFixed(4)}, {wp.longitude.toFixed(4)}
                          <span className="text-wv-cyan ml-1">{wp.altitude.toFixed(0)}m</span>
                          <span className="text-wv-muted ml-1 text-[7px] uppercase">{wp.action}</span>
                        </span>
                        <button onClick={e => { e.stopPropagation(); onWaypointsChange?.((waypoints ?? []).filter((_, j) => j !== i)); onSelectedWaypointChange?.(undefined); }}
                          className="px-0.5 text-wv-red/70 hover:text-wv-red text-[9px]">✕</button>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Execute / Clear / Swarm */}
              <div className="flex gap-1">
                <CmdButton label={`▶ Mission (${(waypoints ?? []).length} WP)`}
                  colour="text-wv-green bg-wv-green/10 hover:bg-wv-green/20"
                  disabled={!canFly || (waypoints ?? []).length === 0}
                  onClick={() => agents.runMission('drone', vehicle.id, waypoints ?? [])} />
                <button onClick={() => { onWaypointsChange?.([]); onSelectedWaypointChange?.(undefined); }}
                  disabled={(waypoints ?? []).length === 0}
                  className={`px-2 py-1.5 rounded text-[9px] font-bold transition-all duration-200
                    ${(waypoints ?? []).length === 0 ? 'opacity-40' : 'active:scale-95'} text-wv-muted bg-white/5 hover:bg-white/10`}
                >✕</button>
              </div>
              {agents.drones.filter(d => d.armed).length > 1 && (waypoints ?? []).length > 0 && (
                <CmdButton label={`⬡ Swarm (${agents.drones.filter(d => d.armed).length})`}
                  colour="text-wv-amber bg-wv-amber/10 hover:bg-wv-amber/20 w-full mt-1"
                  disabled={(waypoints ?? []).length === 0}
                  onClick={() => {
                    const ids = agents.drones.filter(d => d.armed).map(d => d.id);
                    agents.runSwarmMission(ids, waypoints ?? []);
                  }} />
              )}
            </div>
          )}

          {/* Land / RTL */}
          <div className="p-2">
            <div className="flex gap-1">
              {isDrone && (
                <CmdButton label="⬇ Land" colour="text-wv-amber bg-wv-amber/10 hover:bg-wv-amber/20"
                  disabled={!canFly} onClick={() => agents.land(vehicle.id)} />
              )}
              <CmdButton label="⟲ RTL" colour="text-wv-red bg-wv-red/10 hover:bg-wv-red/20"
                disabled={!canFly} onClick={() => agents.rtl(vehicleType, vehicle.id)} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Tab: Vehicles ────────────────────────────────────────────────────────────

function VehiclesTab(props: {
  agents: AgentsState;
  onGotoModeChange?: (active: boolean, vehicleType: VehicleType, vehicleId: number) => void;
  gotoModeActive?: boolean;
  gotoTargetVehicleType?: VehicleType;
  gotoTargetVehicleId?: number;
  waypointModeActive?: boolean;
  waypoints?: Waypoint[];
  selectedWaypointIdx?: number;
  onWaypointModeChange?: (active: boolean) => void;
  onWaypointsChange?: (wps: Waypoint[]) => void;
  onSelectedWaypointChange?: (idx: number | undefined) => void;
}) {
  const { agents } = props;
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const allVehicles: { vehicle: VehicleState; type: VehicleType }[] = [
    ...agents.drones.map(d => ({ vehicle: d, type: 'drone' as const })),
    ...agents.rovers.map(r => ({ vehicle: r, type: 'rover' as const })),
    ...agents.ships.map(s => ({ vehicle: s, type: 'ship' as const })),
    ...agents.dogs.map(d => ({ vehicle: d, type: 'dog' as const })),
  ];

  if (allVehicles.length === 0) {
    return <EmptyState label="No vehicles configured" />;
  }

  return (
    <div>
      <FleetConfig agents={agents} />
      <div className="p-3 flex flex-col gap-1.5">
        {allVehicles.map(({ vehicle, type }) => {
          const key = `${type}-${vehicle.id}`;
          return (
            <VehicleCard
              key={key}
              vehicle={vehicle}
              vehicleType={type}
              agents={agents}
              isExpanded={expandedId === key}
              onToggle={() => setExpandedId(expandedId === key ? null : key)}
              onGotoModeChange={props.onGotoModeChange}
              gotoModeActive={props.gotoModeActive}
              gotoTargetMatch={props.gotoModeActive && props.gotoTargetVehicleType === type && props.gotoTargetVehicleId === vehicle.id}
              waypointModeActive={props.waypointModeActive}
              waypoints={props.waypoints}
              selectedWaypointIdx={props.selectedWaypointIdx}
              onWaypointModeChange={props.onWaypointModeChange}
              onWaypointsChange={props.onWaypointsChange}
              onSelectedWaypointChange={props.onSelectedWaypointChange}
            />
          );
        })}
      </div>
    </div>
  );
}

// ─── Tab: Personnel ───────────────────────────────────────────────────────────

const ROLE_OPTIONS = ['operator', 'soldier', 'medic', 'observer'];
const ROLE_COLORS: Record<string, string> = {
  operator: 'text-[#38BDF8]', soldier: 'text-[#4ADE80]',
  medic: 'text-[#F87171]', observer: 'text-[#C084FC]',
};

function PersonnelTab({ personnel, agents, onPlaceModeChange }: {
  personnel: PersonnelAgent[]; agents: AgentsState;
  onPlaceModeChange?: (mode: AgentPlaceMode | null) => void;
}) {
  const [name, setName] = useState('');
  const [role, setRole] = useState('operator');

  return (
    <div>
      <SectionLabel>Add Person</SectionLabel>
      <div className="flex flex-col gap-1.5 mb-3">
        <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder="Name"
          className="w-full bg-white/5 border border-wv-border rounded px-2 py-1 text-[10px] text-wv-text placeholder:text-wv-muted/40 focus:outline-none focus:border-wv-cyan/60" />
        <select value={role} onChange={e => setRole(e.target.value)}
          className="w-full bg-white/5 border border-wv-border rounded px-2 py-1 text-[10px] text-wv-text focus:outline-none focus:border-wv-cyan/60">
          {ROLE_OPTIONS.map(r => <option key={r} value={r} className="bg-slate-900 capitalize">{r}</option>)}
        </select>
        <button onClick={() => { if (name.trim()) onPlaceModeChange?.({ agentType: 'personnel', data: { name: name.trim(), role } }); }}
          disabled={!name.trim()}
          className="w-full py-1.5 rounded text-[10px] font-medium text-wv-cyan bg-wv-cyan/10 hover:bg-wv-cyan/20 disabled:opacity-30 transition-colors">
          Place on Map →
        </button>
      </div>
      <SectionLabel>Active ({personnel.length})</SectionLabel>
      {personnel.length === 0 ? <EmptyState label="No personnel placed" /> : (
        <div className="flex flex-col gap-1">
          {personnel.map(p => (
            <div key={p.id} className="flex items-center gap-2 p-1.5 rounded bg-white/5 group">
              <span className="text-sm shrink-0">{p.icon}</span>
              <div className="flex-1 min-w-0">
                <span className={`text-[10px] font-medium ${ROLE_COLORS[p.role] ?? 'text-wv-text'}`}>{p.name}</span>
                <span className="text-[8px] text-wv-muted ml-1 capitalize">{p.role}</span>
                <div className="text-[8px] text-wv-muted truncate">{p.statusText}</div>
              </div>
              <div className="flex gap-1 shrink-0">
                {(p.status === 'moving' || p.status === 'mission') && (
                  <button onClick={() => agents.stopPersonnel(p.id)}
                    className="text-[8px] px-1.5 py-0.5 rounded text-wv-amber bg-wv-amber/10 hover:bg-wv-amber/20">Stop</button>
                )}
                <button onClick={() => agents.deletePersonnel(p.id)}
                  className="text-[8px] px-1.5 py-0.5 rounded text-wv-red/70 hover:text-wv-red hover:bg-wv-red/10 opacity-0 group-hover:opacity-100 transition-opacity">✕</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Tab: Events ──────────────────────────────────────────────────────────────

const EVENT_TYPES = ['incident', 'alert', 'contact', 'intel'];
const SEVERITY_OPTIONS = ['info', 'warning', 'critical'];
const SEVERITY_COLORS: Record<string, string> = { info: 'text-[#38BDF8]', warning: 'text-[#FBBF24]', critical: 'text-[#F87171]' };

function EventsTab({ events, agents, onPlaceModeChange }: {
  events: EventItem[]; agents: AgentsState;
  onPlaceModeChange?: (mode: AgentPlaceMode | null) => void;
}) {
  const [title, setTitle] = useState('');
  const [type, setType] = useState('alert');
  const [severity, setSeverity] = useState('warning');
  const [desc, setDesc] = useState('');

  return (
    <div>
      <SectionLabel>Add Event</SectionLabel>
      <div className="flex flex-col gap-1.5 mb-3">
        <input type="text" value={title} onChange={e => setTitle(e.target.value)} placeholder="Title"
          className="w-full bg-white/5 border border-wv-border rounded px-2 py-1 text-[10px] text-wv-text placeholder:text-wv-muted/40 focus:outline-none focus:border-wv-cyan/60" />
        <div className="grid grid-cols-2 gap-1">
          <select value={type} onChange={e => setType(e.target.value)}
            className="bg-white/5 border border-wv-border rounded px-2 py-1 text-[10px] text-wv-text focus:outline-none focus:border-wv-cyan/60">
            {EVENT_TYPES.map(t => <option key={t} value={t} className="bg-slate-900 capitalize">{t}</option>)}
          </select>
          <select value={severity} onChange={e => setSeverity(e.target.value)}
            className="bg-white/5 border border-wv-border rounded px-2 py-1 text-[10px] text-wv-text focus:outline-none focus:border-wv-cyan/60">
            {SEVERITY_OPTIONS.map(s => <option key={s} value={s} className="bg-slate-900 capitalize">{s}</option>)}
          </select>
        </div>
        <input type="text" value={desc} onChange={e => setDesc(e.target.value)} placeholder="Description (optional)"
          className="w-full bg-white/5 border border-wv-border rounded px-2 py-1 text-[10px] text-wv-text placeholder:text-wv-muted/40 focus:outline-none focus:border-wv-cyan/60" />
        <button onClick={() => { if (title.trim()) onPlaceModeChange?.({ agentType: 'event', data: { title: title.trim(), type, severity, description: desc } }); }}
          disabled={!title.trim()}
          className="w-full py-1.5 rounded text-[10px] font-medium text-wv-amber bg-wv-amber/10 hover:bg-wv-amber/20 disabled:opacity-30 transition-colors">
          Place on Map →
        </button>
      </div>
      <div className="flex items-center justify-between mb-1">
        <SectionLabel>Active ({events.length})</SectionLabel>
        {events.length > 0 && (
          <button onClick={() => agents.clearEvents()} className="text-[8px] text-wv-muted/50 hover:text-wv-red transition-colors mb-2">Clear all</button>
        )}
      </div>
      {events.length === 0 ? <EmptyState label="No events created" /> : (
        <div className="flex flex-col gap-1">
          {events.map(ev => (
            <div key={ev.id} className="flex items-center gap-2 p-1.5 rounded bg-white/5 group">
              <span className="text-sm shrink-0">{ev.icon}</span>
              <div className="flex-1 min-w-0">
                <span className={`text-[10px] font-medium ${SEVERITY_COLORS[ev.severity] ?? 'text-wv-text'}`}>{ev.title}</span>
                <div className="text-[8px] text-wv-muted capitalize">{ev.severity} · {ev.type}</div>
              </div>
              <button onClick={() => agents.deleteEvent(ev.id)}
                className="text-[8px] px-1.5 py-0.5 rounded text-wv-red/70 hover:text-wv-red hover:bg-wv-red/10 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">✕</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Tab: Assets ──────────────────────────────────────────────────────────────

const ASSET_TYPES = ['marker', 'waypoint', 'sensor', 'supply'];
const ASSET_COLORS_MAP: Record<string, string> = {
  supply: 'text-[#4ADE80]', sensor: 'text-[#2DD4BF]', waypoint: 'text-[#E2E8F0]', marker: 'text-[#C084FC]',
};

function AssetsTab({ assets, agents, onPlaceModeChange }: {
  assets: AssetItem[]; agents: AgentsState;
  onPlaceModeChange?: (mode: AgentPlaceMode | null) => void;
}) {
  const [name, setName] = useState('');
  const [type, setType] = useState('marker');
  const [desc, setDesc] = useState('');

  return (
    <div>
      <SectionLabel>Add Asset</SectionLabel>
      <div className="flex flex-col gap-1.5 mb-3">
        <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder="Name"
          className="w-full bg-white/5 border border-wv-border rounded px-2 py-1 text-[10px] text-wv-text placeholder:text-wv-muted/40 focus:outline-none focus:border-wv-cyan/60" />
        <select value={type} onChange={e => setType(e.target.value)}
          className="w-full bg-white/5 border border-wv-border rounded px-2 py-1 text-[10px] text-wv-text focus:outline-none focus:border-wv-cyan/60">
          {ASSET_TYPES.map(t => <option key={t} value={t} className="bg-slate-900 capitalize">{t}</option>)}
        </select>
        <input type="text" value={desc} onChange={e => setDesc(e.target.value)} placeholder="Description (optional)"
          className="w-full bg-white/5 border border-wv-border rounded px-2 py-1 text-[10px] text-wv-text placeholder:text-wv-muted/40 focus:outline-none focus:border-wv-cyan/60" />
        <button onClick={() => { if (name.trim()) onPlaceModeChange?.({ agentType: 'asset', data: { name: name.trim(), type, description: desc } }); }}
          disabled={!name.trim()}
          className="w-full py-1.5 rounded text-[10px] font-medium text-wv-green bg-wv-green/10 hover:bg-wv-green/20 disabled:opacity-30 transition-colors">
          Place on Map →
        </button>
      </div>
      <div className="flex items-center justify-between mb-1">
        <SectionLabel>Placed ({assets.length})</SectionLabel>
        {assets.length > 0 && (
          <button onClick={() => agents.clearAssets()} className="text-[8px] text-wv-muted/50 hover:text-wv-red transition-colors mb-2">Clear all</button>
        )}
      </div>
      {assets.length === 0 ? <EmptyState label="No assets placed" /> : (
        <div className="flex flex-col gap-1">
          {assets.map(asset => (
            <div key={asset.id} className="flex items-center gap-2 p-1.5 rounded bg-white/5 group">
              <span className="text-sm shrink-0">{asset.icon}</span>
              <div className="flex-1 min-w-0">
                <span className={`text-[10px] font-medium ${ASSET_COLORS_MAP[asset.type] ?? 'text-wv-text'}`}>{asset.name}</span>
                <div className="text-[8px] text-wv-muted capitalize">{asset.type}</div>
              </div>
              <button onClick={() => agents.deleteAsset(asset.id)}
                className="text-[8px] px-1.5 py-0.5 rounded text-wv-red/70 hover:text-wv-red hover:bg-wv-red/10 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">✕</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

const TAB_LABELS: { key: Tab; label: string }[] = [
  { key: 'vehicles',  label: 'Vehicles' },
  { key: 'personnel', label: 'Personnel' },
  { key: 'events',    label: 'Events' },
  { key: 'assets',    label: 'Assets' },
];

export default function AgentPanel({
  agents, isMobile = false, onPlaceModeChange, placeModeActive = false,
  onGotoModeChange, gotoModeActive, gotoTargetVehicleType, gotoTargetVehicleId,
  waypointModeActive, waypoints, selectedWaypointIdx,
  onWaypointModeChange, onWaypointsChange, onSelectedWaypointChange,
}: AgentPanelProps) {
  const [tab, setTab] = useState<Tab>('vehicles');
  const [mobileOpen, setMobileOpen] = useState(false);

  const panelContent = (
    <>
      {/* Place mode banner */}
      {placeModeActive && (
        <div className="px-3 py-2 bg-wv-cyan/10 border-b border-wv-cyan/30 text-center">
          <p className="text-[10px] text-wv-cyan animate-pulse">Click anywhere on the globe to place</p>
          <button onClick={() => onPlaceModeChange?.(null)}
            className="text-[9px] text-wv-muted hover:text-wv-text mt-0.5">Cancel</button>
        </div>
      )}

      {/* Tab bar */}
      <div className="flex border-b border-wv-border">
        {TAB_LABELS.map(({ key, label }) => (
          <button key={key} onClick={() => setTab(key)}
            className={`flex-1 py-1.5 text-[9px] font-medium tracking-wide transition-colors
              ${tab === key ? 'text-wv-cyan border-b-2 border-wv-cyan -mb-px' : 'text-wv-muted hover:text-wv-text'}`}
          >{label}</button>
        ))}
      </div>

      {/* Tab content */}
      <div className={isMobile ? '' : ''}>
        {tab === 'vehicles' && (
          <VehiclesTab agents={agents}
            onGotoModeChange={onGotoModeChange} gotoModeActive={gotoModeActive}
            gotoTargetVehicleType={gotoTargetVehicleType} gotoTargetVehicleId={gotoTargetVehicleId}
            waypointModeActive={waypointModeActive} waypoints={waypoints}
            selectedWaypointIdx={selectedWaypointIdx}
            onWaypointModeChange={onWaypointModeChange} onWaypointsChange={onWaypointsChange}
            onSelectedWaypointChange={onSelectedWaypointChange}
          />
        )}
        {tab === 'personnel' && (
          <div className="p-3">
            <PersonnelTab personnel={agents.personnel} agents={agents} onPlaceModeChange={onPlaceModeChange} />
          </div>
        )}
        {tab === 'events' && (
          <div className="p-3">
            <EventsTab events={agents.events} agents={agents} onPlaceModeChange={onPlaceModeChange} />
          </div>
        )}
        {tab === 'assets' && (
          <div className="p-3">
            <AssetsTab assets={agents.assets} agents={agents} onPlaceModeChange={onPlaceModeChange} />
          </div>
        )}
      </div>
    </>
  );

  const armedCount = agents.drones.filter(d => d.armed).length
    + agents.rovers.filter(r => r.armed).length
    + agents.ships.filter(s => s.armed).length
    + agents.dogs.filter(d => d.armed).length;

  /* ── Mobile ── */
  if (isMobile) {
    return (
      <>
        <button onClick={() => setMobileOpen(true)}
          className="fixed top-16 left-3 z-40 w-11 h-11 rounded-lg panel-glass flex items-center justify-center text-wv-cyan hover:bg-white/10 transition-colors select-none active:scale-95"
          aria-label="Open agents panel">
          <span className="text-lg">🤖</span>
          {armedCount > 0 && <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-[#FF6B35] animate-pulse" />}
        </button>
        <MobileModal open={mobileOpen} onClose={() => setMobileOpen(false)}
          title="Agents" icon="🤖" accent="bg-wv-cyan">
          {panelContent}
        </MobileModal>
      </>
    );
  }

  /* ── Desktop ── */
  return (
    <div className="fixed top-4 right-[19rem] w-56 panel-glass rounded-lg overflow-hidden z-40 select-none max-h-[calc(100vh-2rem)] overflow-y-auto">
      <div className="px-3 py-2 border-b border-wv-border flex items-center gap-2">
        <span className="text-sm">🤖</span>
        <span className="text-[10px] font-bold tracking-widest text-wv-cyan uppercase">Agents</span>
        {armedCount > 0 && (
          <span className="ml-auto text-[8px] text-[#FF6B35] font-bold tracking-wider animate-pulse">
            {armedCount} Armed
          </span>
        )}
      </div>
      {panelContent}
    </div>
  );
}
