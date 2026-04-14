import { useEffect, useRef, memo } from 'react';
import { Cartesian2, Cartesian3, Color, HeightReference, LabelStyle, Entity, PolylineGlowMaterialProperty } from 'cesium';
import { useCesium } from 'resium';
import type { VehicleState, Waypoint } from '../../hooks/useAgents';

interface DroneLayerProps {
  drones: VehicleState[];
  visible: boolean;
  waypoints?: Waypoint[];
  /** Index of waypoint currently selected for editing (highlighted) */
  selectedWaypointIdx?: number;
}

/* ── UAV icon canvas (quadcopter silhouette, 40×40) ───────────── */

function createDroneIcon(armed: boolean): HTMLCanvasElement {
  const S = 40;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const c = canvas.getContext('2d')!;
  const cx = S / 2;
  const cy = S / 2;

  const bodyColour = armed ? '#FF6B35' : '#00D4FF';
  const armColour = armed ? '#FF9966' : '#39FF14';

  // Draw four diagonal arms
  c.strokeStyle = armColour;
  c.lineWidth = 2;
  const armLen = 12;
  const diag = armLen * 0.707;
  c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx - diag, cy - diag); c.stroke();
  c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + diag, cy - diag); c.stroke();
  c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx - diag, cy + diag); c.stroke();
  c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + diag, cy + diag); c.stroke();

  // Draw four rotor circles at arm tips
  const rotorR = 6;
  const tips = [
    [cx - diag, cy - diag],
    [cx + diag, cy - diag],
    [cx - diag, cy + diag],
    [cx + diag, cy + diag],
  ] as const;

  for (const [tx, ty] of tips) {
    c.beginPath();
    c.arc(tx, ty, rotorR, 0, Math.PI * 2);
    c.strokeStyle = armColour;
    c.lineWidth = 1.5;
    c.stroke();
    c.fillStyle = `${armColour}30`;
    c.fill();
  }

  // Central body (octagon)
  c.fillStyle = bodyColour;
  c.beginPath();
  const bodyR = 5;
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4 - Math.PI / 8;
    if (i === 0) c.moveTo(cx + bodyR * Math.cos(angle), cy + bodyR * Math.sin(angle));
    else c.lineTo(cx + bodyR * Math.cos(angle), cy + bodyR * Math.sin(angle));
  }
  c.closePath();
  c.fill();

  // Heading dot (tiny north-facing marker)
  c.fillStyle = '#FFFFFF';
  c.beginPath();
  c.arc(cx, cy - 9, 2, 0, Math.PI * 2);
  c.fill();

  return canvas;
}

/* ── Component ────────────────────────────────────────────────── */

const DroneLayer = memo(function DroneLayer({ drones, visible, waypoints = [], selectedWaypointIdx }: DroneLayerProps) {
  const { viewer } = useCesium();

  // Track managed entities by drone id
  const entityMapRef = useRef<Map<number, Entity>>(new Map());
  // Waypoint entities and polyline entity
  const wpEntityRef = useRef<Entity[]>([]);
  const wpLineRef = useRef<Entity | null>(null);
  // Per-drone icon cache keyed by drone id
  const iconCacheRef = useRef<Map<number, { armed: boolean; canvas: HTMLCanvasElement }>>(new Map());

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (viewer && !viewer.isDestroyed()) {
        entityMapRef.current.forEach(entity => {
          try { viewer.entities.remove(entity); } catch { /* ok */ }
        });
        entityMapRef.current.clear();
        wpEntityRef.current.forEach(e => { try { viewer.entities.remove(e); } catch { /* ok */ } });
        wpEntityRef.current = [];
        if (wpLineRef.current) { try { viewer.entities.remove(wpLineRef.current); } catch { /* ok */ } wpLineRef.current = null; }
      }
    };
  }, [viewer]);

  // Update every render when drone fleet or visibility changes.
  // Uses Cesium Entity API with HeightReference.RELATIVE_TO_GROUND so Cesium
  // handles terrain sampling internally — works with terrain, 3D tiles, and
  // Google Photorealistic tiles without manual getHeight() calls.
  useEffect(() => {
    if (!viewer || viewer.isDestroyed()) return;

    const entityMap = entityMapRef.current;
    const activeIds = new Set<number>();

    if (visible) {
      for (const drone of drones) {
        if (!drone.connected || (drone.latitude === 0 && drone.longitude === 0)) continue;
        activeIds.add(drone.id);

        // Rebuild icon canvas only when armed state changes (cached per drone id)
        const cache = iconCacheRef.current;
        const cached = cache.get(drone.id);
        let canvas: HTMLCanvasElement;
        if (!cached || cached.armed !== drone.armed) {
          canvas = createDroneIcon(drone.armed);
          cache.set(drone.id, { armed: drone.armed, canvas });
        } else {
          canvas = cached.canvas;
        }

        // Height = AGL altitude — Cesium adds terrain height via RELATIVE_TO_GROUND
        const position = Cartesian3.fromDegrees(drone.longitude, drone.latitude, drone.altitude);

        const modeColour = drone.armed
          ? Color.fromCssColorString('#FF6B35')
          : Color.fromCssColorString('#00D4FF');

        const existing = entityMap.get(drone.id);
        if (existing) {
          // Update existing entity in-place (avoids remove/add flicker)
          (existing as any).position = position;
          existing.billboard!.image = canvas as any;
          existing.billboard!.rotation = -(drone.heading * Math.PI) / 180 as any;
          existing.label!.text = `UAV-${drone.id}  ${drone.altitude.toFixed(0)} m  ${drone.mode}` as any;
          existing.label!.fillColor = modeColour as any;
        } else {
          // Create new entity
          const entity = viewer.entities.add({
            position,
            billboard: {
              image: canvas,
              width: 40,
              height: 40,
              rotation: -(drone.heading * Math.PI) / 180,
              alignedAxis: Cartesian3.UNIT_Z,
              heightReference: HeightReference.RELATIVE_TO_GROUND,
              eyeOffset: new Cartesian3(0, 0, -100),
              disableDepthTestDistance: Number.POSITIVE_INFINITY,
            },
            label: {
              text: `UAV-${drone.id}  ${drone.altitude.toFixed(0)} m  ${drone.mode}`,
              font: '11px monospace',
              fillColor: modeColour,
              outlineColor: Color.BLACK,
              outlineWidth: 2,
              style: LabelStyle.FILL_AND_OUTLINE,
              pixelOffset: new Cartesian2(0, -28),
              heightReference: HeightReference.RELATIVE_TO_GROUND,
              eyeOffset: new Cartesian3(0, 0, -100),
              disableDepthTestDistance: Number.POSITIVE_INFINITY,
            },
          });
          entityMap.set(drone.id, entity);
        }
      }
    }

    // Remove entities for drones no longer active or when hidden
    for (const [id, entity] of entityMap) {
      if (!activeIds.has(id)) {
        viewer.entities.remove(entity);
        entityMap.delete(id);
      }
    }
  }, [viewer, drones, visible]);

  // ── Waypoint markers + connecting polyline ──────────────────
  useEffect(() => {
    if (!viewer || viewer.isDestroyed()) return;

    // Remove old waypoint entities
    wpEntityRef.current.forEach(e => { try { viewer.entities.remove(e); } catch { /* ok */ } });
    wpEntityRef.current = [];
    if (wpLineRef.current) { try { viewer.entities.remove(wpLineRef.current); } catch { /* ok */ } wpLineRef.current = null; }

    if (!visible || waypoints.length === 0) return;

    const wpPositions: Cartesian3[] = [];
    const WP_COLOR = Color.fromCssColorString('#39FF14');
    const WP_SELECTED = Color.fromCssColorString('#FF6B35');

    for (let i = 0; i < waypoints.length; i++) {
      const wp = waypoints[i];
      const pos = Cartesian3.fromDegrees(wp.longitude, wp.latitude, wp.altitude);
      wpPositions.push(pos);
      const isSelected = i === selectedWaypointIdx;

      const entity = viewer.entities.add({
        name: `waypoint-${wp.id}`,
        position: pos,
        point: {
          pixelSize: isSelected ? 12 : 9,
          color: isSelected ? WP_SELECTED : WP_COLOR,
          outlineColor: Color.BLACK,
          outlineWidth: 2,
          heightReference: HeightReference.RELATIVE_TO_GROUND,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: {
          text: `WP${i + 1}  ${wp.altitude.toFixed(0)}m`,
          font: '10px monospace',
          fillColor: isSelected ? WP_SELECTED : WP_COLOR,
          outlineColor: Color.BLACK,
          outlineWidth: 2,
          style: LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cartesian2(0, -16),
          heightReference: HeightReference.RELATIVE_TO_GROUND,
          eyeOffset: new Cartesian3(0, 0, -50),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      });
      wpEntityRef.current.push(entity);
    }

    // Connecting polyline (doesn't support HeightReference, so use positions directly —
    // in 3D mode the line connects the WGS84 + altitude positions, close enough for planning)
    if (wpPositions.length >= 2) {
      const lineEntity = viewer.entities.add({
        name: 'waypoint-path',
        polyline: {
          positions: wpPositions,
          width: 2,
          material: new PolylineGlowMaterialProperty({
            glowPower: 0.15,
            color: Color.fromCssColorString('#39FF14').withAlpha(0.6),
          }),
          clampToGround: false,
        },
      });
      wpLineRef.current = lineEntity;
    }
  }, [viewer, waypoints, selectedWaypointIdx, visible]);

  return null;
});

export default DroneLayer;
