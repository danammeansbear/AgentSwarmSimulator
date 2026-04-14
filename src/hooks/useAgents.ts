import { useState, useEffect, useRef, useCallback } from 'react';
import type { IntelFeedItem } from '../components/ui/IntelFeed';

// ─── Public types ─────────────────────────────────────────────────────────────

/** Shared state shape for any SITL vehicle (drone or rover). */
export interface VehicleState {
  id: number;
  connected: boolean;
  simReady: boolean;
  armed: boolean;
  mode: string;
  latitude: number;
  longitude: number;
  altitude: number;
  altitudeMSL: number;
  heading: number;
  airspeed: number;
  groundspeed: number;
  batteryVoltage: number;
  batteryLevel: number;
  gpsFix: number;
  satellites: number;
  statusText: string;
}

export type WaypointAction = 'goto' | 'loiter' | 'orbit' | 'survey';

export interface Waypoint {
  id: number;
  latitude: number;
  longitude: number;
  altitude: number;
  action: WaypointAction;
  duration?: number;
  radius?: number;
  laps?: number;
  surveyWidth?: number;
  surveyLength?: number;
  surveySpacing?: number;
}

export interface PersonnelAgent {
  id: string;
  type: 'personnel';
  name: string;
  role: string;
  icon: string;
  latitude: number;
  longitude: number;
  heading: number;
  speed: number;
  status: string;
  statusText: string;
}

export interface EventItem {
  id: string;
  type: string;
  severity: string;
  latitude: number;
  longitude: number;
  title: string;
  description: string;
  icon: string;
  createdAt: string;
  active: boolean;
}

export interface AssetItem {
  id: string;
  type: string;
  latitude: number;
  longitude: number;
  name: string;
  icon: string;
  description: string;
  active: boolean;
}

export type VehicleType = 'drone' | 'rover' | 'ship' | 'dog';

export interface FleetConfig {
  drones: number;
  rovers: number;
  ships: number;
  dogs: number;
  maxDrones: number;
  maxRovers: number;
  maxShips: number;
  maxDogs: number;
}

export interface AgentsState {
  // Vehicle fleet
  drones: VehicleState[];
  rovers: VehicleState[];
  ships: VehicleState[];
  dogs: VehicleState[];
  fleetConfig: FleetConfig;
  // Other agents
  personnel: PersonnelAgent[];
  events: EventItem[];
  assets: AssetItem[];
  feedItems: IntelFeedItem[];
  // Fleet config
  configureFleet: (drones: number, rovers: number, ships: number, dogs: number) => Promise<void>;
  // Vehicle commands (work for all vehicle types)
  arm: (vehicleType: VehicleType, id: number) => Promise<void>;
  disarm: (vehicleType: VehicleType, id: number) => Promise<void>;
  takeoff: (id: number, altitude: number) => Promise<void>;
  gotoVehicle: (vehicleType: VehicleType, id: number, lat: number, lon: number, alt?: number) => Promise<void>;
  land: (id: number) => Promise<void>;
  rtl: (vehicleType: VehicleType, id: number) => Promise<void>;
  runMission: (vehicleType: VehicleType, id: number, waypoints: Waypoint[]) => Promise<void>;
  runSwarmMission: (droneIds: number[], waypoints: Waypoint[], offsetMetres?: number) => Promise<void>;
  // Personnel commands
  createPersonnel: (name: string, role: string, lat: number, lon: number) => Promise<void>;
  movePersonnel: (id: string, lat: number, lon: number) => Promise<void>;
  stopPersonnel: (id: string) => Promise<void>;
  deletePersonnel: (id: string) => Promise<void>;
  // Event commands
  createEvent: (type: string, severity: string, title: string, lat: number, lon: number, description?: string) => Promise<void>;
  deleteEvent: (id: string) => Promise<void>;
  clearEvents: () => Promise<void>;
  // Asset commands
  createAsset: (type: string, name: string, lat: number, lon: number, description?: string) => Promise<void>;
  deleteAsset: (id: string) => Promise<void>;
  clearAssets: () => Promise<void>;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function offlineVehicle(id: number): VehicleState {
  return {
    id, connected: false, simReady: false, armed: false, mode: 'OFFLINE',
    latitude: 0, longitude: 0, altitude: 0, altitudeMSL: 0, heading: 0,
    airspeed: 0, groundspeed: 0, batteryVoltage: 0, batteryLevel: 0,
    gpsFix: 0, satellites: 0, statusText: 'Server offline',
  };
}

function serializeWaypoints(wps: Waypoint[]) {
  return wps.map(w => ({
    latitude: w.latitude, longitude: w.longitude, altitude: w.altitude,
    action: w.action ?? 'goto',
    duration: w.duration ?? 0, radius: w.radius ?? 20, laps: w.laps ?? 1,
    surveyWidth: w.surveyWidth ?? 40, surveyLength: w.surveyLength ?? 40,
    surveySpacing: w.surveySpacing ?? 10,
  }));
}

const DRONE_POLL_MS = 100;
const AGENT_POLL_MS = 1000;

// ─── Hook ─────────────────────────────────────────────────────────────────────

export function useAgents(enabled: boolean): AgentsState {
  const [drones, setDrones] = useState<VehicleState[]>([offlineVehicle(1), offlineVehicle(2), offlineVehicle(3)]);
  const [rovers, setRovers] = useState<VehicleState[]>([]);
  const [ships, setShips] = useState<VehicleState[]>([]);
  const [dogs, setDogs] = useState<VehicleState[]>([]);
  const [personnel, setPersonnel] = useState<PersonnelAgent[]>([]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [assets, setAssets] = useState<AssetItem[]>([]);
  const [feedItems, setFeedItems] = useState<IntelFeedItem[]>([]);
  const [fleetConfig, setFleetConfig] = useState<FleetConfig>({
    drones: 3, rovers: 0, ships: 0, dogs: 0,
    maxDrones: 3, maxRovers: 2, maxShips: 3, maxDogs: 3,
  });

  const prevArmedRef = useRef<Record<string, boolean>>({});
  const prevModeRef = useRef<Record<string, string>>({});
  const prevPersonnelStatus = useRef<Record<string, string>>({});

  // ── Drone polling (fast — 100ms) ──────────────────────────────────────────
  useEffect(() => {
    if (!enabled) {
      setDrones([offlineVehicle(1), offlineVehicle(2), offlineVehicle(3)]);
      return;
    }

    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout>;

    const poll = async () => {
      if (cancelled) return;
      try {
        const res = await fetch('/api/drone/status');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data: { drones: VehicleState[] } = await res.json();
        if (cancelled) return;

        const incoming = data.drones ?? [];
        setDrones(incoming.length > 0 ? incoming : [offlineVehicle(1)]);

        // Emit feed items for drone state changes
        const newItems: IntelFeedItem[] = [];
        for (const d of incoming) {
          const key = `drone-${d.id}`;
          const prevArmed = prevArmedRef.current[key];
          const prevMode = prevModeRef.current[key];

          if (prevArmed !== undefined && d.armed !== prevArmed) {
            newItems.push({
              id: `${key}-arm-${Date.now()}`,
              time: new Date().toISOString().slice(11, 19),
              type: 'drone',
              message: d.armed ? `Drone ${d.id} armed` : `Drone ${d.id} disarmed`,
            });
          }
          if (prevMode !== undefined && d.mode !== prevMode && d.connected) {
            newItems.push({
              id: `${key}-mode-${Date.now()}`,
              time: new Date().toISOString().slice(11, 19),
              type: 'drone',
              message: `Drone ${d.id} → ${d.mode}`,
            });
          }
          prevArmedRef.current[key] = d.armed;
          prevModeRef.current[key] = d.mode;
        }
        if (newItems.length > 0) setFeedItems(prev => [...newItems, ...prev].slice(0, 30));
      } catch {
        if (!cancelled) setDrones(prev => prev.map(d => d.connected ? d : offlineVehicle(d.id)));
      }
      if (!cancelled) timerId = setTimeout(poll, DRONE_POLL_MS);
    };

    poll();
    return () => { cancelled = true; clearTimeout(timerId); };
  }, [enabled]);

  // ── Agent polling (slower — 1s) ────────────────────────────────────────────
  useEffect(() => {
    if (!enabled) {
      setRovers([]);
      setShips([]);
      setDogs([]);
      setPersonnel([]);
      setEvents([]);
      setAssets([]);
      return;
    }

    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout>;

    const poll = async () => {
      if (cancelled) return;
      try {
        const res = await fetch('/api/agents/status');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (cancelled) return;

        setRovers(data.rovers ?? []);
        setShips(data.ships ?? []);
        setDogs(data.dogs ?? []);
        setPersonnel(data.personnel ?? []);
        setEvents(data.events ?? []);
        setAssets(data.assets ?? []);

        // Vehicle state change feed items (rovers, ships, dogs)
        const newItems: IntelFeedItem[] = [];
        const vehicleGroups: { label: string; vehicles: VehicleState[] }[] = [
          { label: 'Rover', vehicles: data.rovers ?? [] },
          { label: 'Ship',  vehicles: data.ships ?? [] },
          { label: 'Dog',   vehicles: data.dogs ?? [] },
        ];
        for (const { label, vehicles } of vehicleGroups) {
          for (const v of vehicles as VehicleState[]) {
            const key = `${label.toLowerCase()}-${v.id}`;
            const prevArmed = prevArmedRef.current[key];
            if (prevArmed !== undefined && v.armed !== prevArmed) {
              newItems.push({
                id: `${key}-arm-${Date.now()}`,
                time: new Date().toISOString().slice(11, 19),
                type: 'drone',
                message: v.armed ? `${label} ${v.id} armed` : `${label} ${v.id} disarmed`,
              });
            }
            prevArmedRef.current[key] = v.armed;
          }
        }

        // Personnel status change feed items
        for (const p of (data.personnel ?? []) as PersonnelAgent[]) {
          const prev = prevPersonnelStatus.current[p.id];
          if (prev !== undefined && prev !== p.status) {
            newItems.push({
              id: `agent-${p.id}-${Date.now()}`,
              time: new Date().toISOString().slice(11, 19),
              type: 'drone',
              message: `${p.name}: ${p.statusText}`,
            });
          }
          prevPersonnelStatus.current[p.id] = p.status;
        }

        if (newItems.length > 0) setFeedItems(prev => [...newItems, ...prev].slice(0, 30));
      } catch {
        // Server offline — keep last state
      }
      if (!cancelled) timerId = setTimeout(poll, AGENT_POLL_MS);
    };

    poll();
    return () => { cancelled = true; clearTimeout(timerId); };
  }, [enabled]);

  // ── Fetch fleet config on mount ───────────────────────────────────────────
  useEffect(() => {
    if (!enabled) return;
    fetch('/api/fleet/config')
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (data) setFleetConfig(data); })
      .catch(() => {});
  }, [enabled]);

  // ─── Fleet configuration ──────────────────────────────────────────────────

  const configureFleet = useCallback(async (droneCount: number, roverCount: number, shipCount: number, dogCount: number) => {
    const res = await fetch('/api/fleet/configure', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ drones: droneCount, rovers: roverCount, ships: shipCount, dogs: dogCount }),
    });
    if (res.ok) {
      const data = await res.json();
      setFleetConfig(prev => ({ ...prev, drones: data.drones, rovers: data.rovers, ships: data.ships, dogs: data.dogs }));
    }
  }, []);

  // ─── Vehicle commands ─────────────────────────────────────────────────────

  const apiBase = useCallback((type: VehicleType) => {
    switch (type) {
      case 'drone': return '/api/drone';
      case 'rover': return '/api/rover';
      case 'ship':  return '/api/ship';
      case 'dog':   return '/api/dog';
    }
  }, []);

  const arm = useCallback(async (vehicleType: VehicleType, id: number) => {
    await fetch(`${apiBase(vehicleType)}/${id}/arm`, { method: 'POST' });
  }, [apiBase]);

  const disarm = useCallback(async (vehicleType: VehicleType, id: number) => {
    await fetch(`${apiBase(vehicleType)}/${id}/disarm`, { method: 'POST' });
  }, [apiBase]);

  const takeoff = useCallback(async (id: number, altitude: number) => {
    await fetch(`/api/drone/${id}/takeoff`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ altitude }),
    });
  }, []);

  const gotoVehicle = useCallback(async (vehicleType: VehicleType, id: number, lat: number, lon: number, alt?: number) => {
    await fetch(`${apiBase(vehicleType)}/${id}/goto`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ latitude: lat, longitude: lon, altitude: alt }),
    });
  }, [apiBase]);

  const land = useCallback(async (id: number) => {
    await fetch(`/api/drone/${id}/land`, { method: 'POST' });
  }, []);

  const rtl = useCallback(async (vehicleType: VehicleType, id: number) => {
    await fetch(`${apiBase(vehicleType)}/${id}/rtl`, { method: 'POST' });
  }, [apiBase]);

  const runMission = useCallback(async (vehicleType: VehicleType, id: number, waypoints: Waypoint[]) => {
    await fetch(`${apiBase(vehicleType)}/${id}/mission`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ waypoints: serializeWaypoints(waypoints) }),
    });
  }, [apiBase]);

  const runSwarmMission = useCallback(async (droneIds: number[], waypoints: Waypoint[], offsetMetres = 15) => {
    await fetch('/api/swarm/mission', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        droneIds, offsetMetres,
        waypoints: serializeWaypoints(waypoints),
      }),
    });
  }, []);

  // ─── Personnel commands ───────────────────────────────────────────────────

  const createPersonnel = useCallback(async (name: string, role: string, lat: number, lon: number) => {
    const icons: Record<string, string> = { operator: '🧍', soldier: '💂', medic: '🩺', observer: '🔭' };
    await fetch('/api/personnel/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, role, latitude: lat, longitude: lon, icon: icons[role] ?? '🧍' }),
    });
  }, []);

  const movePersonnel = useCallback(async (id: string, lat: number, lon: number) => {
    await fetch(`/api/personnel/${id}/goto`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ latitude: lat, longitude: lon }),
    });
  }, []);

  const stopPersonnel = useCallback(async (id: string) => {
    await fetch(`/api/personnel/${id}/stop`, { method: 'POST' });
  }, []);

  const deletePersonnel = useCallback(async (id: string) => {
    await fetch(`/api/personnel/${id}`, { method: 'DELETE' });
  }, []);

  // ─── Event commands ───────────────────────────────────────────────────────

  const createEvent = useCallback(async (
    type: string, severity: string, title: string,
    lat: number, lon: number, description = '',
  ) => {
    const icons: Record<string, string> = { incident: '🔴', alert: '⚠️', contact: '📡', intel: 'ℹ️' };
    await fetch('/api/events/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, severity, title, description, latitude: lat, longitude: lon, icon: icons[type] ?? '⚠️' }),
    });
  }, []);

  const deleteEvent = useCallback(async (id: string) => {
    await fetch(`/api/events/${id}`, { method: 'DELETE' });
  }, []);

  const clearEvents = useCallback(async () => {
    await fetch('/api/events', { method: 'DELETE' });
  }, []);

  // ─── Asset commands ───────────────────────────────────────────────────────

  const createAsset = useCallback(async (
    type: string, name: string,
    lat: number, lon: number, description = '',
  ) => {
    const icons: Record<string, string> = { supply: '📦', sensor: '📡', waypoint: '📍', marker: '🏁' };
    await fetch('/api/assets/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, name, latitude: lat, longitude: lon, icon: icons[type] ?? '📍', description }),
    });
  }, []);

  const deleteAsset = useCallback(async (id: string) => {
    await fetch(`/api/assets/${id}`, { method: 'DELETE' });
  }, []);

  const clearAssets = useCallback(async () => {
    await fetch('/api/assets', { method: 'DELETE' });
  }, []);

  return {
    drones, rovers, ships, dogs, fleetConfig, personnel, events, assets, feedItems,
    configureFleet,
    arm, disarm, takeoff, gotoVehicle, land, rtl, runMission, runSwarmMission,
    createPersonnel, movePersonnel, stopPersonnel, deletePersonnel,
    createEvent, deleteEvent, clearEvents,
    createAsset, deleteAsset, clearAssets,
  };
}
