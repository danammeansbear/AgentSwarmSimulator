import { useEffect, useRef, memo } from 'react';
import { Cartesian2, Cartesian3, Color, HeightReference, LabelStyle, Entity } from 'cesium';
import { useCesium } from 'resium';
import type { VehicleState, PersonnelAgent, EventItem, AssetItem } from '../../hooks/useAgents';

interface AgentLayerProps {
  rovers: VehicleState[];
  ships: VehicleState[];
  dogs: VehicleState[];
  personnel: PersonnelAgent[];
  events: EventItem[];
  assets: AssetItem[];
  visible: boolean;
}

// ─── Canvas icon builders ─────────────────────────────────────────────────────

function createRoverIcon(armed: boolean): HTMLCanvasElement {
  const S = 36;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const c = canvas.getContext('2d')!;
  const bodyColor = armed ? '#FBBF24' : '#94A3B8';
  const accentColor = armed ? '#F59E0B' : '#64748B';

  // Body
  c.fillStyle = bodyColor;
  c.beginPath();
  c.roundRect(6, 10, 24, 14, 3);
  c.fill();

  // Cab
  c.fillStyle = accentColor;
  c.beginPath();
  c.roundRect(10, 6, 12, 8, 2);
  c.fill();

  // Windows
  c.fillStyle = '#1E293B';
  c.beginPath();
  c.roundRect(11, 7, 10, 5, 1);
  c.fill();

  // Wheels (4)
  c.fillStyle = '#1E293B';
  const wheels = [[6, 22], [24, 22]] as const;
  for (const [wx] of wheels) {
    c.beginPath();
    c.arc(wx, 24, 4, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.arc(wx + 6, 24, 4, 0, Math.PI * 2);
    c.fill();
  }

  // Heading dot
  c.fillStyle = '#FFFFFF';
  c.beginPath();
  c.arc(S / 2, 4, 2, 0, Math.PI * 2);
  c.fill();

  return canvas;
}

function createShipIcon(armed: boolean): HTMLCanvasElement {
  const S = 38;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const c = canvas.getContext('2d')!;
  const bodyColor = armed ? '#38BDF8' : '#94A3B8';
  const cx = S / 2;

  // Hull
  c.fillStyle = bodyColor;
  c.beginPath();
  c.moveTo(cx, 4);
  c.lineTo(S - 4, 18);
  c.lineTo(S - 6, 28);
  c.lineTo(6, 28);
  c.lineTo(4, 18);
  c.closePath();
  c.fill();

  // Bridge
  c.fillStyle = armed ? '#0EA5E9' : '#64748B';
  c.beginPath();
  c.roundRect(12, 14, 14, 10, 2);
  c.fill();

  // Window
  c.fillStyle = '#1E293B';
  c.beginPath();
  c.roundRect(14, 16, 10, 5, 1);
  c.fill();

  // Wake lines
  c.strokeStyle = `${bodyColor}60`;
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(8, 30);
  c.lineTo(4, 34);
  c.moveTo(S - 8, 30);
  c.lineTo(S - 4, 34);
  c.stroke();

  // Heading dot
  c.fillStyle = '#FFFFFF';
  c.beginPath();
  c.arc(cx, 2, 2, 0, Math.PI * 2);
  c.fill();

  return canvas;
}

function createDogIcon(armed: boolean): HTMLCanvasElement {
  const S = 34;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const c = canvas.getContext('2d')!;
  const bodyColor = armed ? '#C084FC' : '#94A3B8';
  const accentColor = armed ? '#A855F7' : '#64748B';

  // Body
  c.fillStyle = bodyColor;
  c.beginPath();
  c.roundRect(6, 12, 22, 12, 4);
  c.fill();

  // Head
  c.fillStyle = accentColor;
  c.beginPath();
  c.roundRect(20, 6, 10, 10, 3);
  c.fill();

  // Eye
  c.fillStyle = '#1E293B';
  c.beginPath();
  c.arc(27, 10, 1.5, 0, Math.PI * 2);
  c.fill();

  // Ears
  c.fillStyle = accentColor;
  c.beginPath();
  c.moveTo(22, 6);
  c.lineTo(20, 2);
  c.lineTo(24, 5);
  c.fill();
  c.beginPath();
  c.moveTo(28, 6);
  c.lineTo(30, 2);
  c.lineTo(26, 5);
  c.fill();

  // Legs (4)
  c.fillStyle = bodyColor;
  const legs = [[9, 24], [14, 24], [21, 24], [26, 24]];
  for (const [lx, ly] of legs) {
    c.beginPath();
    c.roundRect(lx, ly, 3, 6, 1);
    c.fill();
  }

  // Tail
  c.strokeStyle = bodyColor;
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(6, 14);
  c.quadraticCurveTo(2, 10, 4, 6);
  c.stroke();

  return canvas;
}

const ROLE_COLORS: Record<string, string> = {
  operator: '#38BDF8',
  soldier:  '#4ADE80',
  medic:    '#F87171',
  observer: '#C084FC',
};

function createPersonnelIcon(role: string): HTMLCanvasElement {
  const S = 32;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const c = canvas.getContext('2d')!;
  const color = ROLE_COLORS[role] ?? '#94A3B8';
  const cx = S / 2;
  const cy = S / 2;

  // Outer ring
  c.beginPath();
  c.arc(cx, cy, 12, 0, Math.PI * 2);
  c.fillStyle = `${color}30`;
  c.fill();
  c.strokeStyle = color;
  c.lineWidth = 1.5;
  c.stroke();

  // Head
  c.beginPath();
  c.arc(cx, cy - 4, 4, 0, Math.PI * 2);
  c.fillStyle = color;
  c.fill();

  // Body
  c.beginPath();
  c.moveTo(cx - 4, cy + 2);
  c.quadraticCurveTo(cx, cy + 9, cx + 4, cy + 2);
  c.fillStyle = color;
  c.fill();

  return canvas;
}

const SEVERITY_COLORS: Record<string, string> = {
  info:     '#38BDF8',
  warning:  '#FBBF24',
  critical: '#F87171',
};

function createEventIcon(severity: string): HTMLCanvasElement {
  const S = 28;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const c = canvas.getContext('2d')!;
  const color = SEVERITY_COLORS[severity] ?? '#FBBF24';
  const cx = S / 2;
  const cy = S / 2;

  // Diamond
  c.beginPath();
  c.moveTo(cx, 2);
  c.lineTo(S - 2, cy);
  c.lineTo(cx, S - 2);
  c.lineTo(2, cy);
  c.closePath();
  c.fillStyle = `${color}40`;
  c.fill();
  c.strokeStyle = color;
  c.lineWidth = 1.5;
  c.stroke();

  // Inner dot
  c.beginPath();
  c.arc(cx, cy, 3, 0, Math.PI * 2);
  c.fillStyle = color;
  c.fill();

  return canvas;
}

const ASSET_COLORS: Record<string, string> = {
  supply:   '#4ADE80',
  sensor:   '#2DD4BF',
  waypoint: '#E2E8F0',
  marker:   '#C084FC',
};

function createAssetIcon(type: string): HTMLCanvasElement {
  const S = 28;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const c = canvas.getContext('2d')!;
  const color = ASSET_COLORS[type] ?? '#94A3B8';
  const cx = S / 2;
  const cy = S / 2;

  // Square with rounded corners
  c.beginPath();
  c.roundRect(4, 4, S - 8, S - 8, 3);
  c.fillStyle = `${color}30`;
  c.fill();
  c.strokeStyle = color;
  c.lineWidth = 1.5;
  c.stroke();

  // Centre cross
  c.strokeStyle = color;
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(cx - 4, cy);
  c.lineTo(cx + 4, cy);
  c.moveTo(cx, cy - 4);
  c.lineTo(cx, cy + 4);
  c.stroke();

  return canvas;
}

// ─── Component ────────────────────────────────────────────────────────────────

const AgentLayer = memo(function AgentLayer({
  rovers, ships, dogs, personnel, events, assets, visible,
}: AgentLayerProps) {
  const { viewer } = useCesium();

  // Entity maps keyed by agent id
  const roverMapRef = useRef<Map<number, Entity>>(new Map());
  const shipMapRef = useRef<Map<number, Entity>>(new Map());
  const dogMapRef = useRef<Map<number, Entity>>(new Map());
  const personnelMapRef = useRef<Map<string, Entity>>(new Map());
  const eventMapRef = useRef<Map<string, Entity>>(new Map());
  const assetMapRef = useRef<Map<string, Entity>>(new Map());

  // Icon caches
  const roverIconCache = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const shipIconCache = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const dogIconCache = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const personnelIconCache = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const eventIconCache = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const assetIconCache = useRef<Map<string, HTMLCanvasElement>>(new Map());

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (!viewer || viewer.isDestroyed()) return;
      for (const e of roverMapRef.current.values()) { try { viewer.entities.remove(e); } catch { /* ok */ } }
      for (const e of shipMapRef.current.values()) { try { viewer.entities.remove(e); } catch { /* ok */ } }
      for (const e of dogMapRef.current.values()) { try { viewer.entities.remove(e); } catch { /* ok */ } }
      for (const e of personnelMapRef.current.values()) { try { viewer.entities.remove(e); } catch { /* ok */ } }
      for (const e of eventMapRef.current.values()) { try { viewer.entities.remove(e); } catch { /* ok */ } }
      for (const e of assetMapRef.current.values()) { try { viewer.entities.remove(e); } catch { /* ok */ } }
    };
  }, [viewer]);

  // ── Rovers ─────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!viewer || viewer.isDestroyed()) return;
    const map = roverMapRef.current;
    const activeIds = new Set<number>();

    if (visible) {
      for (const rover of rovers) {
        if (!rover.connected || (rover.latitude === 0 && rover.longitude === 0)) continue;
        activeIds.add(rover.id);

        const cacheKey = `${rover.id}-${rover.armed}`;
        let canvas = roverIconCache.current.get(cacheKey);
        if (!canvas) {
          canvas = createRoverIcon(rover.armed);
          roverIconCache.current.clear();
          roverIconCache.current.set(cacheKey, canvas);
        }

        const position = Cartesian3.fromDegrees(rover.longitude, rover.latitude, 0);
        const labelColor = rover.armed
          ? Color.fromCssColorString('#FBBF24')
          : Color.fromCssColorString('#94A3B8');

        const existing = map.get(rover.id);
        if (existing) {
          (existing as any).position = position;
          existing.billboard!.image = canvas as any;
          existing.billboard!.rotation = -(rover.heading * Math.PI) / 180 as any;
          existing.label!.text = `Rover-${rover.id}  ${rover.mode}` as any;
          existing.label!.fillColor = labelColor as any;
        } else {
          const entity = viewer.entities.add({
            position,
            billboard: {
              image: canvas,
              width: 36,
              height: 36,
              rotation: -(rover.heading * Math.PI) / 180,
              alignedAxis: Cartesian3.UNIT_Z,
              heightReference: HeightReference.CLAMP_TO_GROUND,
              disableDepthTestDistance: Number.POSITIVE_INFINITY,
            },
            label: {
              text: `Rover-${rover.id}  ${rover.mode}`,
              font: '11px monospace',
              fillColor: labelColor,
              outlineColor: Color.BLACK,
              outlineWidth: 2,
              style: LabelStyle.FILL_AND_OUTLINE,
              pixelOffset: new Cartesian2(0, -28),
              heightReference: HeightReference.CLAMP_TO_GROUND,
              disableDepthTestDistance: Number.POSITIVE_INFINITY,
            },
          });
          map.set(rover.id, entity);
        }
      }
    }

    for (const [id, entity] of map) {
      if (!activeIds.has(id)) { viewer.entities.remove(entity); map.delete(id); }
    }
  }, [viewer, rovers, visible]);

  // ── Ships ──────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!viewer || viewer.isDestroyed()) return;
    const map = shipMapRef.current;
    const activeIds = new Set<number>();

    if (visible) {
      for (const ship of ships) {
        if (!ship.connected || (ship.latitude === 0 && ship.longitude === 0)) continue;
        activeIds.add(ship.id);

        const cacheKey = `${ship.id}-${ship.armed}`;
        let canvas = shipIconCache.current.get(cacheKey);
        if (!canvas) {
          canvas = createShipIcon(ship.armed);
          shipIconCache.current.clear();
          shipIconCache.current.set(cacheKey, canvas);
        }

        const position = Cartesian3.fromDegrees(ship.longitude, ship.latitude, 0);
        const labelColor = ship.armed
          ? Color.fromCssColorString('#38BDF8')
          : Color.fromCssColorString('#94A3B8');

        const existing = map.get(ship.id);
        if (existing) {
          (existing as any).position = position;
          existing.billboard!.image = canvas as any;
          existing.billboard!.rotation = -(ship.heading * Math.PI) / 180 as any;
          existing.label!.text = `Ship-${ship.id}  ${ship.mode}` as any;
          existing.label!.fillColor = labelColor as any;
        } else {
          const entity = viewer.entities.add({
            position,
            billboard: {
              image: canvas,
              width: 38,
              height: 38,
              rotation: -(ship.heading * Math.PI) / 180,
              alignedAxis: Cartesian3.UNIT_Z,
              heightReference: HeightReference.CLAMP_TO_GROUND,
              disableDepthTestDistance: Number.POSITIVE_INFINITY,
            },
            label: {
              text: `Ship-${ship.id}  ${ship.mode}`,
              font: '11px monospace',
              fillColor: labelColor,
              outlineColor: Color.BLACK,
              outlineWidth: 2,
              style: LabelStyle.FILL_AND_OUTLINE,
              pixelOffset: new Cartesian2(0, -28),
              heightReference: HeightReference.CLAMP_TO_GROUND,
              disableDepthTestDistance: Number.POSITIVE_INFINITY,
            },
          });
          map.set(ship.id, entity);
        }
      }
    }

    for (const [id, entity] of map) {
      if (!activeIds.has(id)) { viewer.entities.remove(entity); map.delete(id); }
    }
  }, [viewer, ships, visible]);

  // ── Dogs ───────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!viewer || viewer.isDestroyed()) return;
    const map = dogMapRef.current;
    const activeIds = new Set<number>();

    if (visible) {
      for (const dog of dogs) {
        if (!dog.connected || (dog.latitude === 0 && dog.longitude === 0)) continue;
        activeIds.add(dog.id);

        const cacheKey = `${dog.id}-${dog.armed}`;
        let canvas = dogIconCache.current.get(cacheKey);
        if (!canvas) {
          canvas = createDogIcon(dog.armed);
          dogIconCache.current.clear();
          dogIconCache.current.set(cacheKey, canvas);
        }

        const position = Cartesian3.fromDegrees(dog.longitude, dog.latitude, 0);
        const labelColor = dog.armed
          ? Color.fromCssColorString('#C084FC')
          : Color.fromCssColorString('#94A3B8');

        const existing = map.get(dog.id);
        if (existing) {
          (existing as any).position = position;
          existing.billboard!.image = canvas as any;
          existing.billboard!.rotation = -(dog.heading * Math.PI) / 180 as any;
          existing.label!.text = `Dog-${dog.id}  ${dog.mode}` as any;
          existing.label!.fillColor = labelColor as any;
        } else {
          const entity = viewer.entities.add({
            position,
            billboard: {
              image: canvas,
              width: 34,
              height: 34,
              rotation: -(dog.heading * Math.PI) / 180,
              alignedAxis: Cartesian3.UNIT_Z,
              heightReference: HeightReference.CLAMP_TO_GROUND,
              disableDepthTestDistance: Number.POSITIVE_INFINITY,
            },
            label: {
              text: `Dog-${dog.id}  ${dog.mode}`,
              font: '11px monospace',
              fillColor: labelColor,
              outlineColor: Color.BLACK,
              outlineWidth: 2,
              style: LabelStyle.FILL_AND_OUTLINE,
              pixelOffset: new Cartesian2(0, -26),
              heightReference: HeightReference.CLAMP_TO_GROUND,
              disableDepthTestDistance: Number.POSITIVE_INFINITY,
            },
          });
          map.set(dog.id, entity);
        }
      }
    }

    for (const [id, entity] of map) {
      if (!activeIds.has(id)) { viewer.entities.remove(entity); map.delete(id); }
    }
  }, [viewer, dogs, visible]);

  // ── Personnel ──────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!viewer || viewer.isDestroyed()) return;
    const map = personnelMapRef.current;
    const activeIds = new Set<string>();

    if (visible) {
      for (const p of personnel) {
        if (p.latitude === 0 && p.longitude === 0) continue;
        activeIds.add(p.id);

        let canvas = personnelIconCache.current.get(p.role);
        if (!canvas) {
          canvas = createPersonnelIcon(p.role);
          personnelIconCache.current.set(p.role, canvas);
        }

        const position = Cartesian3.fromDegrees(p.longitude, p.latitude, 0);
        const roleColor = Color.fromCssColorString(ROLE_COLORS[p.role] ?? '#94A3B8');

        const existing = map.get(p.id);
        if (existing) {
          (existing as any).position = position;
          existing.label!.text = `${p.name}\n${p.statusText}` as any;
          existing.label!.fillColor = roleColor as any;
        } else {
          const entity = viewer.entities.add({
            position,
            billboard: {
              image: canvas,
              width: 32,
              height: 32,
              heightReference: HeightReference.CLAMP_TO_GROUND,
              disableDepthTestDistance: Number.POSITIVE_INFINITY,
            },
            label: {
              text: `${p.name}\n${p.statusText}`,
              font: '10px sans-serif',
              fillColor: roleColor,
              outlineColor: Color.BLACK,
              outlineWidth: 2,
              style: LabelStyle.FILL_AND_OUTLINE,
              pixelOffset: new Cartesian2(0, -26),
              heightReference: HeightReference.CLAMP_TO_GROUND,
              disableDepthTestDistance: Number.POSITIVE_INFINITY,
            },
          });
          map.set(p.id, entity);
        }
      }
    }

    for (const [id, entity] of map) {
      if (!activeIds.has(id)) { viewer.entities.remove(entity); map.delete(id); }
    }
  }, [viewer, personnel, visible]);

  // ── Events ─────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!viewer || viewer.isDestroyed()) return;
    const map = eventMapRef.current;
    const activeIds = new Set<string>();

    if (visible) {
      for (const ev of events) {
        if (!ev.active) continue;
        activeIds.add(ev.id);

        let canvas = eventIconCache.current.get(ev.severity);
        if (!canvas) {
          canvas = createEventIcon(ev.severity);
          eventIconCache.current.set(ev.severity, canvas);
        }

        const position = Cartesian3.fromDegrees(ev.longitude, ev.latitude, 0);
        const sevColor = Color.fromCssColorString(SEVERITY_COLORS[ev.severity] ?? '#FBBF24');

        const existing = map.get(ev.id);
        if (existing) {
          (existing as any).position = position;
          existing.label!.text = ev.title as any;
          existing.label!.fillColor = sevColor as any;
        } else {
          const entity = viewer.entities.add({
            position,
            billboard: {
              image: canvas,
              width: 28,
              height: 28,
              heightReference: HeightReference.CLAMP_TO_GROUND,
              disableDepthTestDistance: Number.POSITIVE_INFINITY,
            },
            label: {
              text: ev.title,
              font: '10px sans-serif',
              fillColor: sevColor,
              outlineColor: Color.BLACK,
              outlineWidth: 2,
              style: LabelStyle.FILL_AND_OUTLINE,
              pixelOffset: new Cartesian2(0, -22),
              heightReference: HeightReference.CLAMP_TO_GROUND,
              disableDepthTestDistance: Number.POSITIVE_INFINITY,
            },
          });
          map.set(ev.id, entity);
        }
      }
    }

    for (const [id, entity] of map) {
      if (!activeIds.has(id)) { viewer.entities.remove(entity); map.delete(id); }
    }
  }, [viewer, events, visible]);

  // ── Assets ─────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!viewer || viewer.isDestroyed()) return;
    const map = assetMapRef.current;
    const activeIds = new Set<string>();

    if (visible) {
      for (const asset of assets) {
        if (!asset.active) continue;
        activeIds.add(asset.id);

        let canvas = assetIconCache.current.get(asset.type);
        if (!canvas) {
          canvas = createAssetIcon(asset.type);
          assetIconCache.current.set(asset.type, canvas);
        }

        const position = Cartesian3.fromDegrees(asset.longitude, asset.latitude, 0);
        const typeColor = Color.fromCssColorString(ASSET_COLORS[asset.type] ?? '#94A3B8');

        const existing = map.get(asset.id);
        if (existing) {
          (existing as any).position = position;
          existing.label!.text = asset.name as any;
          existing.label!.fillColor = typeColor as any;
        } else {
          const entity = viewer.entities.add({
            position,
            billboard: {
              image: canvas,
              width: 28,
              height: 28,
              heightReference: HeightReference.CLAMP_TO_GROUND,
              disableDepthTestDistance: Number.POSITIVE_INFINITY,
            },
            label: {
              text: asset.name,
              font: '10px sans-serif',
              fillColor: typeColor,
              outlineColor: Color.BLACK,
              outlineWidth: 2,
              style: LabelStyle.FILL_AND_OUTLINE,
              pixelOffset: new Cartesian2(0, -22),
              heightReference: HeightReference.CLAMP_TO_GROUND,
              disableDepthTestDistance: Number.POSITIVE_INFINITY,
            },
          });
          map.set(asset.id, entity);
        }
      }
    }

    for (const [id, entity] of map) {
      if (!activeIds.has(id)) { viewer.entities.remove(entity); map.delete(id); }
    }
  }, [viewer, assets, visible]);

  return null;
});

export default AgentLayer;
