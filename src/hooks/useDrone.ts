import { useState, useEffect, useRef, useCallback } from 'react';
import type { IntelFeedItem } from '../components/ui/IntelFeed';

// â”€â”€â”€ Public types â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export interface DroneState {
  id: number;
  connected: boolean;
  simReady: boolean;
  armed: boolean;
  mode: string;
  latitude: number;
  longitude: number;
  altitude: number;       // metres AGL
  altitudeMSL: number;    // metres above mean sea level
  heading: number;        // degrees 0â€“359
  airspeed: number;       // m/s
  groundspeed: number;    // m/s
  batteryVoltage: number;
  batteryLevel: number;   // 0â€“100 %
  gpsFix: number;         // 0=none 2=2D 3=3D
  satellites: number;
  statusText: string;
}

export interface DroneFleet {
  drones: DroneState[];
  feedItems: IntelFeedItem[];
  arm: (id: number) => Promise<void>;
  disarm: (id: number) => Promise<void>;
  takeoff: (id: number, altitudeMetres: number) => Promise<void>;
  goto: (id: number, lat: number, lon: number, alt?: number) => Promise<void>;
  land: (id: number) => Promise<void>;
  rtl: (id: number) => Promise<void>;
  runMission: (id: number, waypoints: Waypoint[]) => Promise<void>;
  runSwarmMission: (droneIds: number[], waypoints: Waypoint[], offsetMetres?: number) => Promise<void>;
}

export type WaypointAction = 'goto' | 'loiter' | 'orbit' | 'survey';

export interface Waypoint {
  id: number;
  latitude: number;
  longitude: number;
  altitude: number;       // metres AGL
  action: WaypointAction;
  duration?: number;      // loiter seconds
  radius?: number;        // orbit radius metres
  laps?: number;          // orbit laps
  surveyWidth?: number;   // survey grid width metres
  surveyLength?: number;  // survey grid length metres
  surveySpacing?: number; // survey leg spacing metres
}

// â”€â”€â”€ Helpers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function offlineDrone(id: number): DroneState {
  return {
    id,
    connected: false,
    simReady: false,
    armed: false,
    mode: 'OFFLINE',
    latitude: 0,
    longitude: 0,
    altitude: 0,
    altitudeMSL: 0,
    heading: 0,
    airspeed: 0,
    groundspeed: 0,
    batteryVoltage: 0,
    batteryLevel: 0,
    gpsFix: 0,
    satellites: 0,
    statusText: 'Drone server offline',
  };
}

const OFFLINE_FLEET: DroneState[] = [offlineDrone(1), offlineDrone(2), offlineDrone(3)];
const POLL_MS = 100;

// â”€â”€â”€ Hook â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/**
 * Polls /api/drone/status every 100 ms and exposes per-drone command helpers.
 * Returns the full fleet array. When `enabled` is false all drones show OFFLINE.
 */
export function useDrones(enabled: boolean): DroneFleet {
  const [drones, setDrones] = useState<DroneState[]>(OFFLINE_FLEET);
  const [feedItems, setFeedItems] = useState<IntelFeedItem[]>([]);

  // Track armed + mode per drone to emit feed items on change
  const prevArmedRef = useRef<Record<number, boolean>>({});
  const prevModeRef  = useRef<Record<number, string>>({});

  // â”€â”€ Polling â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  useEffect(() => {
    if (!enabled) {
      setDrones(OFFLINE_FLEET);
      return;
    }

    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout>;

    const poll = async () => {
      if (cancelled) return;
      try {
        const res = await fetch('/api/drone/status');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data: { drones: DroneState[] } = await res.json();
        if (cancelled) return;

        const incoming = data.drones ?? [];
        setDrones(incoming.length > 0 ? incoming : OFFLINE_FLEET);

        // Emit feed items for state changes across the fleet
        const newItems: IntelFeedItem[] = [];
        for (const d of incoming) {
          const prevArmed = prevArmedRef.current[d.id];
          const prevMode  = prevModeRef.current[d.id];

          if (prevArmed !== undefined && d.armed !== prevArmed) {
            newItems.push({
              id: `drone-${d.id}-arm-${Date.now()}`,
              time: new Date().toISOString().slice(11, 19),
              type: 'drone',
              message: d.armed ? `UAV-${d.id} ARMED â€” GUIDED` : `UAV-${d.id} DISARMED`,
            });
          }
          if (prevMode !== undefined && d.mode !== prevMode && d.connected) {
            newItems.push({
              id: `drone-${d.id}-mode-${Date.now()}`,
              time: new Date().toISOString().slice(11, 19),
              type: 'drone',
              message: `UAV-${d.id} mode â†’ ${d.mode}`,
            });
          }
          prevArmedRef.current[d.id] = d.armed;
          prevModeRef.current[d.id]  = d.mode;
        }
        if (newItems.length > 0) setFeedItems(newItems);

      } catch {
        if (!cancelled) setDrones(OFFLINE_FLEET);
      }
      if (!cancelled) timerId = setTimeout(poll, POLL_MS);
    };

    poll();
    return () => { cancelled = true; clearTimeout(timerId); };
  }, [enabled]);

  // â”€â”€ Per-drone command helpers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  const arm = useCallback(async (id: number) => {
    await fetch(`/api/drone/${id}/arm`, { method: 'POST' });
  }, []);

  const disarm = useCallback(async (id: number) => {
    await fetch(`/api/drone/${id}/disarm`, { method: 'POST' });
  }, []);

  const takeoff = useCallback(async (id: number, altitudeMetres: number) => {
    await fetch(`/api/drone/${id}/takeoff`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ altitude: altitudeMetres }),
    });
  }, []);

  const goto = useCallback(async (id: number, lat: number, lon: number, alt?: number) => {
    await fetch(`/api/drone/${id}/goto`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ latitude: lat, longitude: lon, altitude: alt }),
    });
  }, []);

  const land = useCallback(async (id: number) => {
    await fetch(`/api/drone/${id}/land`, { method: 'POST' });
  }, []);

  const rtl = useCallback(async (id: number) => {
    await fetch(`/api/drone/${id}/rtl`, { method: 'POST' });
  }, []);

  const runMission = useCallback(async (id: number, waypoints: Waypoint[]) => {
    await fetch(`/api/drone/${id}/mission`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        waypoints: waypoints.map(w => ({
          latitude: w.latitude, longitude: w.longitude, altitude: w.altitude,
          action: w.action ?? 'goto',
          duration: w.duration ?? 0, radius: w.radius ?? 20, laps: w.laps ?? 1,
          surveyWidth: w.surveyWidth ?? 40, surveyLength: w.surveyLength ?? 40,
          surveySpacing: w.surveySpacing ?? 10,
        })),
      }),
    });
  }, []);

  const runSwarmMission = useCallback(async (droneIds: number[], waypoints: Waypoint[], offsetMetres = 15) => {
    await fetch('/api/swarm/mission', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        droneIds,
        offsetMetres,
        waypoints: waypoints.map(w => ({
          latitude: w.latitude, longitude: w.longitude, altitude: w.altitude,
          action: w.action ?? 'goto',
          duration: w.duration ?? 0, radius: w.radius ?? 20, laps: w.laps ?? 1,
          surveyWidth: w.surveyWidth ?? 40, surveyLength: w.surveyLength ?? 40,
          surveySpacing: w.surveySpacing ?? 10,
        })),
      }),
    });
  }, []);

  return { drones, feedItems, arm, disarm, takeoff, goto, land, rtl, runMission, runSwarmMission };
}

// Keep old single-drone export as a convenience alias for backwards compat
export type { DroneFleet as DroneControls };


