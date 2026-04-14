#!/usr/bin/env python3
"""
Saturnus: Robotic Domain Controller — Agent Server
Mona Lisa Software — Adam Dabdoub

Multi-agent simulation server supporting:
  • Drones (ArduCopter SITL via DroneKit)
  • Rovers (ArduRover SITL via DroneKit)
  • Ships (simulated water-surface vessels, ~20 knots)
  • Robotic Dogs (simulated ground robots, ~14 km/h)
  • Personnel (simulated waypoint movement)
  • Events (timestamped markers with type/severity)
  • Assets (static positional markers)

SITL vehicles get their own ArduPilot instance on separate TCP ports:
  Vehicle 1 → tcp:127.0.0.1:5760
  Vehicle 2 → tcp:127.0.0.1:5770
  Vehicle 3 → tcp:127.0.0.1:5780

Run: python server/drone_server.py
Override counts: SATURNUS_NUM_DRONES=2 SATURNUS_NUM_ROVERS=1 python server/drone_server.py

Dependencies:
    pip install fastapi uvicorn dronekit dronekit-sitl future
"""

import asyncio
import collections
import collections.abc
import logging
import os
import threading
import time
from typing import Optional

# DroneKit compatibility patch for Python 3.10+
for _name in ("MutableMapping", "MutableSequence", "MutableSet", "Mapping",
              "Sequence", "Set", "Callable", "Iterable", "Iterator"):
    if not hasattr(collections, _name):
        setattr(collections, _name, getattr(collections.abc, _name))

import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [DRONE] %(levelname)s %(message)s",
    datefmt="%H:%M:%S",
)
log = logging.getLogger("drone")

# â”€â”€â”€ Configuration â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

NUM_DRONES = int(os.environ.get("SATURNUS_NUM_DRONES", "3"))
NUM_ROVERS = int(os.environ.get("SATURNUS_NUM_ROVERS", "0"))
NUM_SHIPS  = int(os.environ.get("SATURNUS_NUM_SHIPS", "0"))
NUM_DOGS   = int(os.environ.get("SATURNUS_NUM_DOGS", "0"))

# Home positions spread ~111 m apart (0.001° lat ≈ 111 m)
# (lat, lon, alt_MSL_metres, heading_deg)
DRONE_HOMES = [
    (39.1685, -84.6785, 270, 0),   # Drone 1 — 6921 Taylor Rd, Cincinnati OH
    (39.1675, -84.6785, 270, 0),   # Drone 2 — 111 m south
    (39.1665, -84.6785, 270, 0),   # Drone 3 — 222 m south
]

ROVER_HOMES = [
    (39.1690, -84.6775, 270, 90),  # Rover 1 — near drones, facing east
    (39.1690, -84.6765, 270, 90),  # Rover 2
]

# Simulated ship homes — Ohio River near Cincinnati
SHIP_HOMES = [
    (39.0956, -84.5110, 0, 270),   # Ship 1 — Ohio River
    (39.0960, -84.5130, 0, 270),   # Ship 2
    (39.0952, -84.5150, 0, 270),   # Ship 3
]

# Robotic dog homes — same area as drones
DOG_HOMES = [
    (39.1688, -84.6780, 270, 0),   # Dog 1
    (39.1682, -84.6780, 270, 0),   # Dog 2
    (39.1678, -84.6780, 270, 0),   # Dog 3
]

# â”€â”€â”€ FastAPI app â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

app = FastAPI(title="Saturnus: Robotic Domain Controller — Agent Server", version="2.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# â”€â”€â”€ Per-drone state & instance â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

class DroneState:
    def __init__(self, drone_id: int):
        self.id = drone_id
        home = DRONE_HOMES[drone_id - 1] if drone_id <= len(DRONE_HOMES) else (0.0, 0.0, 0, 0)
        lat, lon = home[0], home[1]
        self.connected: bool = False
        self.sim_ready: bool = False
        self.armed: bool = False
        self.mode: str = "STABILIZE"
        self.latitude: float = lat
        self.longitude: float = lon
        self.altitude: float = 0.0
        self.heading: float = 0.0
        self.airspeed: float = 0.0
        self.groundspeed: float = 0.0
        self.battery_voltage: float = 0.0
        self.battery_level: float = 100.0
        self.gps_fix: int = 0
        self.satellites: int = 0
        self.altitude_msl: float = 0.0
        self.status_text: str = "Initialisingâ€¦"

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "connected": self.connected,
            "simReady": self.sim_ready,
            "armed": self.armed,
            "mode": self.mode,
            "latitude": self.latitude,
            "longitude": self.longitude,
            "altitude": round(self.altitude, 1),
            "heading": round(self.heading, 1),
            "airspeed": round(self.airspeed, 1),
            "groundspeed": round(self.groundspeed, 1),
            "batteryVoltage": round(self.battery_voltage, 2),
            "batteryLevel": round(self.battery_level, 1),
            "gpsFix": self.gps_fix,
            "satellites": self.satellites,
            "altitudeMSL": round(self.altitude_msl, 1),
            "statusText": self.status_text,
        }


class DroneInstance:
    def __init__(self, drone_id: int):
        self.id = drone_id
        self.state = DroneState(drone_id)
        self.vehicle = None
        self.sitl = None
        self._cmd_lock = threading.Lock()   # serialise commands per drone
        self._cancel = threading.Event()    # signal running command to abort


# Fleet — one DroneInstance per simulated vehicle
fleet: list[DroneInstance] = [DroneInstance(i + 1) for i in range(NUM_DRONES)]

# Rover fleet — reuses DroneInstance with ArduRover firmware
rover_fleet: list[DroneInstance] = [DroneInstance(i + 1) for i in range(NUM_ROVERS)]


# ─── Personnel simulation ────────────────────────────────────────────────────

import math
import uuid
from datetime import datetime, timezone

PERSONNEL_SPEED_MPS = 1.4  # walking speed ~5 km/h

class PersonnelAgent:
    def __init__(self, agent_id: str, name: str, lat: float, lon: float,
                 role: str = "operator", icon: str = "👤"):
        self.id = agent_id
        self.name = name
        self.role = role        # operator, soldier, medic, observer
        self.icon = icon
        self.latitude = lat
        self.longitude = lon
        self.heading = 0.0
        self.speed = 0.0        # current m/s
        self.status = "idle"    # idle, moving, mission
        self.status_text = "Standing by"
        self._waypoints: list[dict] = []
        self._cancel = threading.Event()
        self._lock = threading.Lock()

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "type": "personnel",
            "name": self.name,
            "role": self.role,
            "icon": self.icon,
            "latitude": self.latitude,
            "longitude": self.longitude,
            "heading": round(self.heading, 1),
            "speed": round(self.speed, 1),
            "status": self.status,
            "statusText": self.status_text,
        }

personnel: list[PersonnelAgent] = []
_personnel_lock = threading.Lock()


def _personnel_move(agent: PersonnelAgent, lat: float, lon: float):
    """Move a personnel agent toward target at walking speed. Runs in a thread."""
    speed = PERSONNEL_SPEED_MPS
    agent.status = "moving"
    agent.status_text = f"Moving to {lat:.4f}, {lon:.4f}"

    while not agent._cancel.is_set():
        dlat = (lat - agent.latitude) * 111320
        dlon = (lon - agent.longitude) * 111320 * math.cos(math.radians(agent.latitude))
        dist = math.sqrt(dlat * dlat + dlon * dlon)

        if dist < 1.0:  # within 1 metre
            agent.latitude = lat
            agent.longitude = lon
            break

        # Heading in degrees
        agent.heading = (math.degrees(math.atan2(dlon, dlat)) + 360) % 360
        agent.speed = speed

        # Step toward target
        step = min(speed * 0.2, dist)  # 200ms tick
        agent.latitude += (dlat / dist) * step / 111320
        agent.longitude += (dlon / dist) * step / (111320 * math.cos(math.radians(agent.latitude)))
        time.sleep(0.2)

    agent.speed = 0.0
    agent.status = "idle"
    agent.status_text = "Standing by"


def _personnel_mission(agent: PersonnelAgent, waypoints: list[dict]):
    """Walk through a list of waypoints sequentially."""
    total = len(waypoints)
    agent.status = "mission"

    for i, wp in enumerate(waypoints):
        if agent._cancel.is_set():
            break
        agent.status_text = f"Mission WP {i + 1}/{total}"
        lat, lon = wp['lat'], wp['lon']

        # Walk to waypoint
        _personnel_move(agent, lat, lon)

        if agent._cancel.is_set():
            break

        # Loiter if requested
        duration = wp.get('duration', 0)
        if duration > 0:
            agent.status_text = f"Holding position ({duration:.0f}s)"
            t0 = time.time()
            while time.time() - t0 < duration and not agent._cancel.is_set():
                time.sleep(0.5)

    if not agent._cancel.is_set():
        agent.status_text = f"Mission complete ({total} WP)"
    agent.status = "idle"
    agent.speed = 0.0


def _run_personnel_cmd(agent: PersonnelAgent, fn, *args):
    """Cancel current action, run fn in a new thread."""
    agent._cancel.set()
    def wrapper():
        with agent._lock:
            agent._cancel.clear()
            try:
                fn(agent, *args)
            except Exception as exc:
                log.error(f"Personnel {agent.id} error: {exc}")
                agent.status_text = f"Error: {exc}"
    threading.Thread(target=wrapper, daemon=True, name=f"personnel-{agent.id}").start()


# ─── Simulated vehicles (ships & robotic dogs) ──────────────────────────────

SHIP_SPEED_MPS = 10.0   # ~20 knots
DOG_SPEED_MPS = 4.0     # ~14 km/h trotting speed


class SimulatedVehicle:
    """Lightweight simulated vehicle that moves at ground/water level.
    Used for ships and robotic dogs — no SITL required."""

    def __init__(self, vehicle_id: int, vehicle_type: str, lat: float, lon: float,
                 heading: float = 0.0, speed_mps: float = 4.0, icon: str = "🤖"):
        self.id = vehicle_id
        self.vehicle_type = vehicle_type  # 'ship' or 'dog'
        self.icon = icon
        self.latitude = lat
        self.longitude = lon
        self.heading = heading
        self.max_speed = speed_mps
        self.speed = 0.0
        self.armed = False
        self.mode = "MANUAL"       # MANUAL, GUIDED, AUTO, RTL
        self.status_text = "Standing by"
        self.battery_level = 100.0
        self.battery_voltage = 12.6
        self.home_lat = lat
        self.home_lon = lon
        self._cancel = threading.Event()
        self._lock = threading.Lock()

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "connected": True,
            "simReady": True,
            "armed": self.armed,
            "mode": self.mode,
            "latitude": self.latitude,
            "longitude": self.longitude,
            "altitude": 0.0,
            "altitudeMSL": 0.0,
            "heading": round(self.heading, 1),
            "airspeed": 0.0,
            "groundspeed": round(self.speed, 1),
            "batteryVoltage": round(self.battery_voltage, 2),
            "batteryLevel": round(self.battery_level, 1),
            "gpsFix": 3,
            "satellites": 12,
            "statusText": self.status_text,
        }


# Ship fleet
ship_fleet: list[SimulatedVehicle] = []
for _i in range(NUM_SHIPS):
    _home = SHIP_HOMES[_i] if _i < len(SHIP_HOMES) else (39.0956, -84.5110, 0, 270)
    ship_fleet.append(SimulatedVehicle(
        _i + 1, "ship", _home[0], _home[1], _home[3], SHIP_SPEED_MPS, "🚢"))

# Robotic dog fleet
dog_fleet: list[SimulatedVehicle] = []
for _i in range(NUM_DOGS):
    _home = DOG_HOMES[_i] if _i < len(DOG_HOMES) else (39.1688, -84.6780, 270, 0)
    dog_fleet.append(SimulatedVehicle(
        _i + 1, "dog", _home[0], _home[1], _home[3], DOG_SPEED_MPS, "🐕"))


def _simvehicle_move(sv: SimulatedVehicle, lat: float, lon: float):
    """Move a simulated vehicle toward target at its max speed."""
    sv.mode = "GUIDED"
    sv.status_text = f"En route → {lat:.4f}, {lon:.4f}"
    speed = sv.max_speed

    while not sv._cancel.is_set():
        dlat = (lat - sv.latitude) * 111320
        dlon = (lon - sv.longitude) * 111320 * math.cos(math.radians(sv.latitude))
        dist = math.sqrt(dlat * dlat + dlon * dlon)

        if dist < 2.0:
            sv.latitude = lat
            sv.longitude = lon
            break

        sv.heading = (math.degrees(math.atan2(dlon, dlat)) + 360) % 360
        sv.speed = speed
        step = min(speed * 0.2, dist)
        sv.latitude += (dlat / dist) * step / 111320
        sv.longitude += (dlon / dist) * step / (111320 * math.cos(math.radians(sv.latitude)))

        # Drain battery slowly
        sv.battery_level = max(0, sv.battery_level - 0.001)
        time.sleep(0.2)

    sv.speed = 0.0
    sv.mode = "MANUAL"
    sv.status_text = "Standing by"


def _simvehicle_mission(sv: SimulatedVehicle, waypoints: list[dict]):
    """Navigate through waypoints sequentially."""
    total = len(waypoints)
    sv.mode = "AUTO"

    for i, wp in enumerate(waypoints):
        if sv._cancel.is_set():
            break
        sv.status_text = f"Mission WP {i + 1}/{total}"
        _simvehicle_move(sv, wp['lat'], wp['lon'])
        if sv._cancel.is_set():
            break
        duration = wp.get('duration', 0)
        if duration > 0:
            sv.status_text = f"Holding ({duration:.0f}s)"
            t0 = time.time()
            while time.time() - t0 < duration and not sv._cancel.is_set():
                time.sleep(0.5)

    if not sv._cancel.is_set():
        sv.status_text = f"Mission complete ({total} WP)"
    sv.mode = "MANUAL"
    sv.speed = 0.0


def _simvehicle_rtl(sv: SimulatedVehicle):
    """Return to home position."""
    sv.mode = "RTL"
    sv.status_text = "Returning to home…"
    _simvehicle_move(sv, sv.home_lat, sv.home_lon)
    sv.mode = "MANUAL"
    if not sv._cancel.is_set():
        sv.status_text = "Returned home"


def _run_simvehicle_cmd(sv: SimulatedVehicle, fn, *args):
    """Cancel current action, run fn in a new thread."""
    sv._cancel.set()
    def wrapper():
        with sv._lock:
            sv._cancel.clear()
            try:
                fn(sv, *args)
            except Exception as exc:
                log.error(f"{sv.vehicle_type.title()} {sv.id} error: {exc}")
                sv.status_text = f"Error: {exc}"
    threading.Thread(target=wrapper, daemon=True,
                     name=f"{sv.vehicle_type}-{sv.id}").start()


# ─── Events & Assets ─────────────────────────────────────────────────────────

class EventItem:
    def __init__(self, event_id: str, event_type: str, severity: str,
                 lat: float, lon: float, title: str, description: str = "",
                 icon: str = "⚠"):
        self.id = event_id
        self.type = event_type           # incident, alert, contact, intel
        self.severity = severity         # info, warning, critical
        self.latitude = lat
        self.longitude = lon
        self.title = title
        self.description = description
        self.icon = icon
        self.created_at = datetime.now(timezone.utc).isoformat()
        self.active = True

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "type": self.type,
            "severity": self.severity,
            "latitude": self.latitude,
            "longitude": self.longitude,
            "title": self.title,
            "description": self.description,
            "icon": self.icon,
            "createdAt": self.created_at,
            "active": self.active,
        }

events: list[EventItem] = []
_events_lock = threading.Lock()


class AssetItem:
    def __init__(self, asset_id: str, asset_type: str, lat: float, lon: float,
                 name: str, icon: str = "📦", description: str = ""):
        self.id = asset_id
        self.type = asset_type          # supply, sensor, waypoint, marker
        self.latitude = lat
        self.longitude = lon
        self.name = name
        self.icon = icon
        self.description = description
        self.active = True

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "type": self.type,
            "latitude": self.latitude,
            "longitude": self.longitude,
            "name": self.name,
            "icon": self.icon,
            "description": self.description,
            "active": self.active,
        }

assets: list[AssetItem] = []
_assets_lock = threading.Lock()


# WebSocket clients
_ws_clients: list[WebSocket] = []
_ws_lock = asyncio.Lock()

# â”€â”€â”€ Blocking command helpers (vehicle-scoped) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

_GUIDANCE_TIMEOUT = 30

def _set_mode_v(vehicle, mode_name: str):
    """Set flight mode, retrying every 2 s. Logs a warning but does NOT raise on timeout."""
    from dronekit import VehicleMode
    t0 = time.time()
    last_send = 0.0
    while vehicle.mode.name != mode_name:
        now = time.time()
        if now - t0 > _GUIDANCE_TIMEOUT:
            log.warning(f"Mode change to {mode_name} not confirmed after {_GUIDANCE_TIMEOUT} s — proceeding anyway")
            break
        if now - last_send >= 2.0:
            vehicle.mode = VehicleMode(mode_name)
            last_send = now
        time.sleep(0.1)


# ─── Low-level MAVLink helpers ────────────────────────────────────────────────

def _send_rc(vehicle, ch3=1500):
    """Send RC_CHANNELS_OVERRIDE directly via pymavlink (synchronous, same thread)."""
    vehicle._master.mav.rc_channels_override_send(
        vehicle._master.target_system,
        vehicle._master.target_component,
        1500, 1500, ch3, 1500,  # ch1-4
        0, 0, 0, 0,             # ch5-8 (0 = no override)
    )


def _clear_rc(vehicle):
    """Release all RC overrides."""
    vehicle._master.mav.rc_channels_override_send(
        vehicle._master.target_system,
        vehicle._master.target_component,
        0, 0, 0, 0, 0, 0, 0, 0,
    )


def _set_mode_mavlink(vehicle, mode_name):
    """Send SET_MODE via multiple MAVLink mechanisms for maximum compatibility.

    ArduCopter 3.3 SITL + modern pymavlink can have protocol mismatches where
    vehicle._master.set_mode() silently fails. We try three approaches:
      1) COMMAND_LONG  MAV_CMD_DO_SET_MODE  (most reliable across MAVLink 1/2)
      2) SET_MODE with current base_mode flags ORed in
      3) DroneKit property setter as last resort
    """
    from pymavlink import mavutil as _mavutil

    mode_map = vehicle._master.mode_mapping()
    if mode_name not in mode_map:
        raise ValueError(f"Unknown mode: {mode_name}")
    mode_id = mode_map[mode_name]

    # Approach 1: COMMAND_LONG — works across MAVLink v1/v2 boundaries
    vehicle._master.mav.command_long_send(
        vehicle._master.target_system,
        vehicle._master.target_component,
        _mavutil.mavlink.MAV_CMD_DO_SET_MODE,
        0,                                                          # confirmation
        _mavutil.mavlink.MAV_MODE_FLAG_CUSTOM_MODE_ENABLED,         # param1: base_mode
        mode_id,                                                    # param2: custom_mode
        0, 0, 0, 0, 0,
    )

    # Approach 2: SET_MODE with full base_mode (current flags | CUSTOM_MODE)
    try:
        base = vehicle._master.field('HEARTBEAT', 'base_mode', 0)
        full_base = (base | _mavutil.mavlink.MAV_MODE_FLAG_CUSTOM_MODE_ENABLED) & 0xFF
        vehicle._master.mav.set_mode_send(
            vehicle._master.target_system,
            full_base,
            mode_id,
        )
    except Exception:
        pass


def _switch_mode(vehicle, mode_name, timeout=20, ch3=1500):
    """Reliable mode switch: sends RC override + SET_MODE atomically on each attempt.
    Returns True if confirmed, raises TimeoutError otherwise."""
    t0 = time.time()
    attempt = 0
    while vehicle.mode.name != mode_name:
        if time.time() - t0 > timeout:
            raise TimeoutError(
                f"Mode switch to {mode_name} failed after {timeout}s "
                f"(stuck in {vehicle.mode.name}, armed={vehicle.armed}, "
                f"ekf={getattr(vehicle, 'ekf_ok', '?')}, "
                f"gps={vehicle.gps_0.fix_type if vehicle.gps_0 else '?'})"
            )
        attempt += 1
        # Send override + mode on same thread, back-to-back, no gap
        _send_rc(vehicle, ch3=ch3)
        _set_mode_mavlink(vehicle, mode_name)
        if attempt <= 3 or attempt % 5 == 0:
            log.info(f"  mode switch attempt {attempt}: "
                     f"current={vehicle.mode.name} target={mode_name} "
                     f"armed={vehicle.armed} ekf={getattr(vehicle, 'ekf_ok', '?')}")
        # Wait up to 2s for confirmation
        deadline = time.time() + 2.0
        while time.time() < deadline:
            if vehicle.mode.name == mode_name:
                log.info(f"  → {mode_name} confirmed (attempt {attempt})")
                return True
            time.sleep(0.15)
    log.info(f"  → {mode_name} already active")
    return True


# ─── Arm / Takeoff / Goto / Disarm ───────────────────────────────────────────

def _arm_blocking(vehicle):
    """Arm in STABILIZE using COMMAND_LONG for reliability."""
    from pymavlink import mavutil as _mavutil

    for param, val in [('ARMING_CHECK', 0), ('FS_THR_ENABLE', 0), ('FS_GCS_ENABLE', 0)]:
        try:
            vehicle.parameters[param] = val
        except Exception:
            pass
    time.sleep(5.0)

    _send_rc(vehicle, ch3=1200)
    time.sleep(0.3)
    _set_mode_mavlink(vehicle, "STABILIZE")
    time.sleep(2.0)

    t0 = time.time()
    last_send = 0.0
    while not vehicle.armed:
        if time.time() - t0 > 20:
            raise TimeoutError("Arming timed out after 20 s")
        if time.time() - last_send >= 2.0:
            _send_rc(vehicle, ch3=1200)  # keep override alive during arm
            # Use COMMAND_LONG for arm — more reliable than vehicle.armed = True
            vehicle._master.mav.command_long_send(
                vehicle._master.target_system,
                vehicle._master.target_component,
                _mavutil.mavlink.MAV_CMD_COMPONENT_ARM_DISARM,
                0,    # confirmation
                1,    # param1: 1=arm
                0, 0, 0, 0, 0, 0,
            )
            last_send = time.time()
        time.sleep(0.3)
    log.info("Armed in STABILIZE")


def _takeoff_blocking(inst: DroneInstance, altitude: float):
    """GUIDED → takeoff → wait for altitude → position hold.  Checks inst._cancel."""
    from dronekit import LocationGlobalRelative
    vehicle = inst.vehicle

    # Switch to GUIDED (override ch3=1500 sent inline before each attempt)
    _switch_mode(vehicle, "GUIDED", timeout=20, ch3=1500)

    # Clear overrides — GUIDED autopilot owns throttle now
    _clear_rc(vehicle)
    time.sleep(0.2)

    vehicle.simple_takeoff(altitude)
    log.info(f"Drone {inst.id}: simple_takeoff({altitude}) sent")

    # Wait for 90% of target altitude (max 30s), checking cancel
    t0 = time.time()
    while time.time() - t0 < 30:
        if inst._cancel.is_set():
            log.info(f"Drone {inst.id}: takeoff interrupted by new command")
            return
        cur = vehicle.location.global_relative_frame.alt or 0.0
        if cur >= altitude * 0.90:
            break
        time.sleep(0.3)

    if inst._cancel.is_set():
        return

    cur = vehicle.location.global_relative_frame.alt or 0.0
    log.info(f"Drone {inst.id}: reached {cur:.1f}m / {altitude:.0f}m target")

    # Lock position at target altitude
    loc = vehicle.location.global_relative_frame
    lat = loc.lat or 0.0
    lon = loc.lon or 0.0
    vehicle.simple_goto(LocationGlobalRelative(lat, lon, altitude))
    log.info(f"Drone {inst.id}: position hold at ({lat:.5f}, {lon:.5f}, {altitude:.0f}m)")
    inst.state.status_text = f"Hovering at {altitude:.0f} m"


def _goto_blocking(inst: DroneInstance, lat: float, lon: float, alt: float):
    from dronekit import LocationGlobalRelative
    vehicle = inst.vehicle

    cur_alt = vehicle.location.global_relative_frame.alt or 0.0
    log.info(f"Drone {inst.id}: Goto ({lat:.5f}, {lon:.5f}) alt={alt:.1f}m "
             f"[mode={vehicle.mode.name}, armed={vehicle.armed}, cur_alt={cur_alt:.1f}m]")

    if not vehicle.armed:
        raise RuntimeError("Vehicle not armed — arm and take off first")
    if cur_alt < 1.5:
        raise RuntimeError(f"Vehicle not airborne (alt={cur_alt:.1f}m) — take off first")

    # Switch to GUIDED (sends override + mode atomically on each attempt)
    _switch_mode(vehicle, "GUIDED", timeout=20, ch3=1500)
    _clear_rc(vehicle)

    vehicle.simple_goto(LocationGlobalRelative(lat, lon, alt))
    log.info(f"Drone {inst.id}: Goto command sent OK")
    inst.state.status_text = f"En route → {lat:.4f}, {lon:.4f}"


def _disarm_blocking(vehicle):
    from pymavlink import mavutil as _mavutil
    _send_rc(vehicle, ch3=1200)
    _set_mode_mavlink(vehicle, "STABILIZE")
    time.sleep(1.0)
    vehicle._master.mav.command_long_send(
        vehicle._master.target_system,
        vehicle._master.target_component,
        _mavutil.mavlink.MAV_CMD_COMPONENT_ARM_DISARM,
        0,    # confirmation
        0,    # param1: 0=disarm
        0, 0, 0, 0, 0, 0,
    )
    time.sleep(1.0)
    _clear_rc(vehicle)


# ─── Command runner (threading + cancellation) ──────────────────────────────

def _run_command(inst: DroneInstance, fn, *args, status_text: str = ""):
    """Cancel any in-progress command on this drone, then run *fn* in a new thread.

    Uses inst._cmd_lock to serialise commands and inst._cancel to interrupt
    long-running waits (takeoff altitude loop, land descent loop, etc.).
    """
    inst._cancel.set()          # tell the running command to exit its loops
    if status_text:
        inst.state.status_text = status_text

    def _wrapper():
        with inst._cmd_lock:    # wait for previous command to finish cleanup
            inst._cancel.clear() # reset for this command
            try:
                fn(inst, *args)
            except Exception as exc:
                log.error(f"Drone {inst.id} command error: {exc}")
                inst.state.status_text = f"Error: {exc}"

    threading.Thread(target=_wrapper, daemon=True,
                     name=f"drone-{inst.id}-cmd").start()


# ─── Per-command implementations ────────────────────────────────────────────

def _cmd_arm(inst: DroneInstance):
    inst.state.status_text = "Arming…"
    _arm_blocking(inst.vehicle)
    inst.state.status_text = "Armed"


def _cmd_disarm(inst: DroneInstance):
    inst.state.status_text = "Disarming…"
    _disarm_blocking(inst.vehicle)
    inst.state.status_text = "Disarmed"


def _cmd_takeoff(inst: DroneInstance, altitude: float):
    inst.state.status_text = f"Taking off to {altitude:.0f} m…"
    _takeoff_blocking(inst, altitude)


def _cmd_goto(inst: DroneInstance, lat: float, lon: float, alt: float):
    inst.state.status_text = f"Flying to {lat:.4f}, {lon:.4f}"
    _goto_blocking(inst, lat, lon, alt)


def _cmd_land(inst: DroneInstance):
    vehicle = inst.vehicle
    if not vehicle.armed:
        inst.state.status_text = "Not armed"
        return
    inst.state.status_text = "Landing…"
    _switch_mode(vehicle, "LAND", timeout=20, ch3=1500)
    _clear_rc(vehicle)
    log.info(f"Drone {inst.id}: LAND mode active — descending")

    # Wait for touchdown (max 120 s), checking cancel so new commands can interrupt
    t0 = time.time()
    while time.time() - t0 < 120:
        if inst._cancel.is_set():
            log.info(f"Drone {inst.id}: land interrupted by new command")
            return
        alt = vehicle.location.global_relative_frame.alt or 0.0
        if alt < 0.3 and not vehicle.armed:
            break
        time.sleep(0.5)
    inst.state.status_text = "Landed"
    log.info(f"Drone {inst.id}: landing complete")


def _cmd_rtl(inst: DroneInstance):
    vehicle = inst.vehicle
    if not vehicle.armed:
        inst.state.status_text = "Not armed"
        return
    inst.state.status_text = "Returning to launch…"
    _switch_mode(vehicle, "RTL", timeout=20, ch3=1500)
    _clear_rc(vehicle)
    log.info(f"Drone {inst.id}: RTL mode active")

    # Wait for RTL completion (max 180 s)
    t0 = time.time()
    while time.time() - t0 < 180:
        if inst._cancel.is_set():
            log.info(f"Drone {inst.id}: RTL interrupted by new command")
            return
        alt = vehicle.location.global_relative_frame.alt or 0.0
        if alt < 0.3 and not vehicle.armed:
            break
        time.sleep(0.5)
    inst.state.status_text = "Returned home"
    log.info(f"Drone {inst.id}: RTL complete")


def _cmd_mission(inst: DroneInstance, waypoints: list):
    """Fly through a list of waypoint dicts with action types.
    Each waypoint: { lat, lon, alt, action, duration, radius, laps, surveyWidth, surveyLength, surveySpacing }
    Actions: goto, loiter, orbit, survey
    Checks inst._cancel between each step so the mission can be interrupted."""
    from dronekit import LocationGlobalRelative
    import math

    vehicle = inst.vehicle
    if not vehicle.armed:
        inst.state.status_text = "Not armed"
        return

    total = len(waypoints)
    log.info(f"Drone {inst.id}: Starting mission with {total} waypoints")

    for i, wp in enumerate(waypoints):
        if inst._cancel.is_set():
            log.info(f"Drone {inst.id}: mission cancelled at WP {i + 1}/{total}")
            return

        lat, lon, alt = wp['lat'], wp['lon'], wp['alt']
        action = wp.get('action', 'goto')

        inst.state.status_text = f"Mission WP {i + 1}/{total} [{action.upper()}]"
        log.info(f"Drone {inst.id}: → WP {i + 1}/{total} ({lat:.5f}, {lon:.5f}, {alt:.0f}m) action={action}")

        # ── Navigate to the waypoint ──
        _switch_mode(vehicle, "GUIDED", timeout=20, ch3=1500)
        _clear_rc(vehicle)
        vehicle.simple_goto(LocationGlobalRelative(lat, lon, alt))

        # Wait until close to waypoint (within ~5 m horizontal), max 120 s
        t0 = time.time()
        while time.time() - t0 < 120:
            if inst._cancel.is_set():
                return
            loc = vehicle.location.global_relative_frame
            dlat = (loc.lat - lat) * 111320
            dlon = (loc.lon - lon) * 111320 * math.cos(math.radians(lat))
            dist = math.sqrt(dlat * dlat + dlon * dlon)
            if dist < 5.0:
                break
            time.sleep(0.3)

        if inst._cancel.is_set():
            return

        # ── Execute action at waypoint ──
        if action == 'loiter':
            duration = wp.get('duration', 10)
            inst.state.status_text = f"Loitering WP {i + 1}/{total} ({duration:.0f}s)"
            log.info(f"Drone {inst.id}: loitering at WP {i + 1} for {duration}s")
            # Hold position
            vehicle.simple_goto(LocationGlobalRelative(lat, lon, alt))
            t0 = time.time()
            while time.time() - t0 < duration:
                if inst._cancel.is_set():
                    return
                time.sleep(0.5)

        elif action == 'orbit':
            radius_m = wp.get('radius', 20)
            laps = wp.get('laps', 1)
            radius_deg = radius_m / 111320.0
            steps_per_lap = 24
            total_steps = int(steps_per_lap * laps)
            inst.state.status_text = f"Orbiting WP {i + 1}/{total} ({laps:.0f} laps, {radius_m:.0f}m)"
            log.info(f"Drone {inst.id}: orbiting WP {i + 1} — {laps} laps, {radius_m}m radius")
            for s in range(total_steps):
                if inst._cancel.is_set():
                    return
                angle = (s * 2 * math.pi) / steps_per_lap
                olat = lat + radius_deg * math.cos(angle)
                olon = lon + (radius_deg / math.cos(math.radians(lat))) * math.sin(angle)
                vehicle.simple_goto(LocationGlobalRelative(olat, olon, alt))
                # Wait until near orbit point or timeout
                t0 = time.time()
                while time.time() - t0 < 15:
                    if inst._cancel.is_set():
                        return
                    loc = vehicle.location.global_relative_frame
                    dlat2 = (loc.lat - olat) * 111320
                    dlon2 = (loc.lon - olon) * 111320 * math.cos(math.radians(olat))
                    if math.sqrt(dlat2 * dlat2 + dlon2 * dlon2) < 5.0:
                        break
                    time.sleep(0.3)

        elif action == 'survey':
            # Lawnmower grid pattern over a rectangular area
            sw = wp.get('surveyWidth', 40)
            sl = wp.get('surveyLength', 40)
            spacing = wp.get('surveySpacing', 10)
            num_legs = max(1, int(sw / spacing))
            inst.state.status_text = f"Surveying WP {i + 1}/{total} ({sw:.0f}×{sl:.0f}m)"
            log.info(f"Drone {inst.id}: survey at WP {i + 1} — {sw}x{sl}m, {spacing}m spacing, {num_legs} legs")

            # Convert metres to degrees
            dlat_per_m = 1.0 / 111320.0
            dlon_per_m = 1.0 / (111320.0 * math.cos(math.radians(lat)))
            half_w = (sw / 2.0) * dlat_per_m   # north-south extent
            half_l = (sl / 2.0) * dlon_per_m   # east-west extent

            for leg in range(num_legs + 1):
                if inst._cancel.is_set():
                    return
                frac = leg / max(num_legs, 1)
                lat_leg = lat - half_w + frac * (2 * half_w)

                # Alternate east/west direction
                if leg % 2 == 0:
                    leg_pts = [(lat_leg, lon - half_l, alt),
                               (lat_leg, lon + half_l, alt)]
                else:
                    leg_pts = [(lat_leg, lon + half_l, alt),
                               (lat_leg, lon - half_l, alt)]

                for (slat, slon, salt) in leg_pts:
                    if inst._cancel.is_set():
                        return
                    vehicle.simple_goto(LocationGlobalRelative(slat, slon, salt))
                    t0 = time.time()
                    while time.time() - t0 < 30:
                        if inst._cancel.is_set():
                            return
                        loc = vehicle.location.global_relative_frame
                        dlat2 = (loc.lat - slat) * 111320
                        dlon2 = (loc.lon - slon) * 111320 * math.cos(math.radians(slat))
                        if math.sqrt(dlat2 * dlat2 + dlon2 * dlon2) < 5.0:
                            break
                        time.sleep(0.3)

        # else: 'goto' — already there, move on

    if not inst._cancel.is_set():
        inst.state.status_text = f"Mission complete ({total} WP)"
        log.info(f"Drone {inst.id}: mission complete")

# â”€â”€â”€ SITL + DroneKit startup â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

def _start_drone_instance(inst: DroneInstance):
    """Start SITL and connect DroneKit for one drone. Runs in its own thread."""
    idx = inst.id - 1
    home_entry = DRONE_HOMES[idx] if idx < len(DRONE_HOMES) else (39.1685, -84.6785, 270, 0)
    lat, lon, alt_msl, hdg = home_entry

    try:
        log.info(f"Drone {inst.id}: Starting SITL (instance {idx})â€¦")
        inst.state.status_text = f"Starting simulator {inst.id}â€¦"

        import dronekit_sitl
        sitl = dronekit_sitl.SITL()
        sitl.download("copter", "3.3", verbose=False)

        home = f"{lat},{lon},{alt_msl},{hdg}"
        args = [f"--home={home}"]
        if idx > 0:
            args.extend(["-I", str(idx)])

        sitl.launch(args, verbose=False, await_ready=True)
        inst.sitl = sitl

        port = 5760 + idx * 10
        conn_str = f"tcp:127.0.0.1:{port}"
        log.info(f"Drone {inst.id}: SITL on {conn_str} â€” connectingâ€¦")
        inst.state.status_text = f"Connecting (port {port})â€¦"

        from dronekit import connect as dk_connect
        vehicle = dk_connect(conn_str, wait_ready=True, heartbeat_timeout=30)
        inst.vehicle = vehicle
        inst.state.connected = True
        log.info(f"Drone {inst.id}: DroneKit connected")

        inst.state.status_text = "Waiting for GPS…"
        for _ in range(240):
            if vehicle.gps_0.fix_type >= 3:
                break
            time.sleep(0.5)

        # Write failsafe params via MAVLink and confirm each one before proceeding.
        # Confirmation prevents the race condition where arm fires before the write lands.
        inst.state.status_text = "Configuring SITL…"
        for param, val in [('ARMING_CHECK', 0), ('FS_THR_ENABLE', 0),
                           ('FS_GCS_ENABLE', 0)]:
            for _ in range(10):
                try:
                    vehicle.parameters[param] = val
                    time.sleep(0.3)
                    if abs(vehicle.parameters.get(param, -1) - val) < 0.5:
                        break
                except Exception:
                    pass
                time.sleep(0.5)

        # Wait for EKF to be healthy before marking Ready
        inst.state.status_text = "Waiting for EKF…"
        for _ in range(120):
            if getattr(vehicle, 'ekf_ok', True):
                break
            time.sleep(0.5)
        log.info(f"Drone {inst.id}: EKF healthy")

        # ── Diagnostic: test mode switching (drone 1 only) ──
        if inst.id == 1:
            mapping = vehicle._master.mode_mapping()
            log.info(f"MODE MAPPING: {mapping}")
            for mname in ['GUIDED', 'LAND', 'RTL', 'STABILIZE']:
                try:
                    _set_mode_mavlink(vehicle, mname)
                    time.sleep(3)
                    log.info(f"  {mname} → actual={vehicle.mode.name} "
                             f"{'✓' if vehicle.mode.name == mname else '✗ FAILED'}")
                except Exception as exc:
                    log.info(f"  {mname} → ERROR: {exc}")
            # Make sure we end in STABILIZE
            _set_mode_mavlink(vehicle, "STABILIZE")
            time.sleep(1)

        inst.state.sim_ready = True
        inst.state.status_text = "Ready"
        log.info(f"Drone {inst.id}: Ready for commands")

        # State polling loop at 5 Hz
        while True:
            try:
                loc = vehicle.location.global_relative_frame
                if loc.lat:
                    inst.state.latitude = loc.lat
                if loc.lon:
                    inst.state.longitude = loc.lon
                inst.state.altitude = loc.alt or 0.0
                # Also capture MSL altitude for accurate 3D positioning
                gloc = vehicle.location.global_frame
                inst.state.altitude_msl = gloc.alt or 0.0
                inst.state.heading = vehicle.heading or 0.0
                inst.state.airspeed = vehicle.airspeed or 0.0
                inst.state.groundspeed = vehicle.groundspeed or 0.0
                inst.state.armed = vehicle.armed
                inst.state.mode = vehicle.mode.name

                bat = vehicle.battery
                if bat:
                    inst.state.battery_voltage = bat.voltage or 0.0
                    inst.state.battery_level = bat.level or 100.0

                gps = vehicle.gps_0
                inst.state.gps_fix = gps.fix_type
                inst.state.satellites = gps.satellites_visible or 0
            except Exception as exc:
                log.warning(f"Drone {inst.id} poll error: {exc}")
            time.sleep(0.2)

    except Exception as exc:
        log.error(f"Drone {inst.id} startup failed: {exc}")
        inst.state.status_text = f"Error: {exc}"
        inst.state.connected = False


def _start_rover_instance(inst: DroneInstance):
    """Start ArduRover SITL and connect DroneKit. Runs in its own thread."""
    idx = inst.id - 1
    # Rovers use port range after drones: 5760 + (NUM_DRONES + idx) * 10
    sitl_idx = NUM_DRONES + idx
    home_entry = ROVER_HOMES[idx] if idx < len(ROVER_HOMES) else (39.1690, -84.6775, 270, 90)
    lat, lon, alt_msl, hdg = home_entry

    try:
        log.info(f"Rover {inst.id}: Starting SITL (instance {sitl_idx})…")
        inst.state.status_text = f"Starting rover simulator {inst.id}…"

        import dronekit_sitl
        sitl = dronekit_sitl.SITL()
        sitl.download("rover", "2.50", verbose=False)

        home = f"{lat},{lon},{alt_msl},{hdg}"
        args = [f"--home={home}", "-I", str(sitl_idx)]

        sitl.launch(args, verbose=False, await_ready=True)
        inst.sitl = sitl

        port = 5760 + sitl_idx * 10
        conn_str = f"tcp:127.0.0.1:{port}"
        log.info(f"Rover {inst.id}: SITL on {conn_str} — connecting…")
        inst.state.status_text = f"Connecting (port {port})…"

        from dronekit import connect as dk_connect
        vehicle = dk_connect(conn_str, wait_ready=True, heartbeat_timeout=30)
        inst.vehicle = vehicle
        inst.state.connected = True

        inst.state.status_text = "Waiting for GPS…"
        for _ in range(240):
            if vehicle.gps_0.fix_type >= 3:
                break
            time.sleep(0.5)

        inst.state.status_text = "Configuring SITL…"
        for param, val in [('ARMING_CHECK', 0), ('FS_THR_ENABLE', 0), ('FS_GCS_ENABLE', 0)]:
            for _ in range(10):
                try:
                    vehicle.parameters[param] = val
                    time.sleep(0.3)
                    if abs(vehicle.parameters.get(param, -1) - val) < 0.5:
                        break
                except Exception:
                    pass
                time.sleep(0.5)

        inst.state.sim_ready = True
        inst.state.status_text = "Ready"
        log.info(f"Rover {inst.id}: Ready for commands")

        # State polling loop
        while True:
            try:
                loc = vehicle.location.global_relative_frame
                if loc.lat:
                    inst.state.latitude = loc.lat
                if loc.lon:
                    inst.state.longitude = loc.lon
                inst.state.altitude = loc.alt or 0.0
                gloc = vehicle.location.global_frame
                inst.state.altitude_msl = gloc.alt or 0.0
                inst.state.heading = vehicle.heading or 0.0
                inst.state.airspeed = vehicle.airspeed or 0.0
                inst.state.groundspeed = vehicle.groundspeed or 0.0
                inst.state.armed = vehicle.armed
                inst.state.mode = vehicle.mode.name
                bat = vehicle.battery
                if bat:
                    inst.state.battery_voltage = bat.voltage or 0.0
                    inst.state.battery_level = bat.level or 100.0
                gps = vehicle.gps_0
                inst.state.gps_fix = gps.fix_type
                inst.state.satellites = gps.satellites_visible or 0
            except Exception as exc:
                log.warning(f"Rover {inst.id} poll error: {exc}")
            time.sleep(0.2)

    except Exception as exc:
        log.error(f"Rover {inst.id} startup failed: {exc}")
        inst.state.status_text = f"Error: {exc}"
        inst.state.connected = False


def _start_fleet():
    """Start all SITL vehicles sequentially (staggered) to avoid port conflicts."""
    # Start drones
    for inst in fleet:
        t = threading.Thread(
            target=_start_drone_instance,
            args=(inst,),
            daemon=True,
            name=f"drone-{inst.id}",
        )
        t.start()
        if inst.id < len(fleet) or NUM_ROVERS > 0:
            time.sleep(4)

    # Start rovers
    for inst in rover_fleet:
        t = threading.Thread(
            target=_start_rover_instance,
            args=(inst,),
            daemon=True,
            name=f"rover-{inst.id}",
        )
        t.start()
        if inst.id < len(rover_fleet):
            time.sleep(4)

# â”€â”€â”€ Helpers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

def _get(drone_id: int) -> Optional[DroneInstance]:
    if 1 <= drone_id <= len(fleet):
        return fleet[drone_id - 1]
    return None


def _check(drone_id: int):
    inst = _get(drone_id)
    if inst is None:
        return None, {"success": False, "error": f"Drone {drone_id} not found (fleet size: {NUM_DRONES})"}
    if inst.vehicle is None:
        return None, {"success": False, "error": f"Drone {drone_id} not yet connected"}
    return inst, None

# â”€â”€â”€ REST endpoints â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@app.get("/status")
async def get_status():
    """Returns the full fleet state array."""
    return {"drones": [inst.state.to_dict() for inst in fleet]}


@app.post("/drones/{drone_id}/arm")
async def arm_drone(drone_id: int):
    inst, err = _check(drone_id)
    if err:
        return err
    _run_command(inst, _cmd_arm, status_text="Arming…")
    return {"success": True, "queued": True}


@app.post("/drones/{drone_id}/disarm")
async def disarm_drone(drone_id: int):
    inst, err = _check(drone_id)
    if err:
        return err
    _run_command(inst, _cmd_disarm, status_text="Disarming…")
    return {"success": True, "queued": True}


class TakeoffRequest(BaseModel):
    altitude: float = 30.0


@app.post("/drones/{drone_id}/takeoff")
async def takeoff_drone(drone_id: int, data: TakeoffRequest):
    inst, err = _check(drone_id)
    if err:
        return err
    alt = max(5.0, min(data.altitude, 500.0))
    _run_command(inst, _cmd_takeoff, alt, status_text=f"Taking off to {alt:.0f} m…")
    return {"success": True, "queued": True}


class GotoRequest(BaseModel):
    latitude: float
    longitude: float
    altitude: Optional[float] = None


@app.post("/drones/{drone_id}/goto")
async def goto_drone(drone_id: int, data: GotoRequest):
    inst, err = _check(drone_id)
    if err:
        return err
    alt = data.altitude if data.altitude is not None else max(inst.state.altitude, 10.0)
    _run_command(inst, _cmd_goto, data.latitude, data.longitude, alt,
                 status_text=f"Flying to {data.latitude:.4f}, {data.longitude:.4f}")
    return {"success": True, "queued": True}


@app.post("/drones/{drone_id}/land")
async def land_drone(drone_id: int):
    inst, err = _check(drone_id)
    if err:
        return err
    _run_command(inst, _cmd_land, status_text="Landing…")
    return {"success": True, "queued": True}


@app.post("/drones/{drone_id}/rtl")
async def rtl_drone(drone_id: int):
    inst, err = _check(drone_id)
    if err:
        return err
    _run_command(inst, _cmd_rtl, status_text="Returning to launch…")
    return {"success": True, "queued": True}


class MissionWaypoint(BaseModel):
    latitude: float
    longitude: float
    altitude: float
    action: str = "goto"          # goto | loiter | orbit | survey
    duration: float = 0           # seconds (loiter hold time)
    radius: float = 20            # metres (orbit radius)
    laps: float = 1               # orbit laps
    surveyWidth: float = 40       # metres (survey grid width)
    surveyLength: float = 40      # metres (survey grid length)
    surveySpacing: float = 10     # metres between survey legs

class MissionRequest(BaseModel):
    waypoints: list[MissionWaypoint]


@app.post("/drones/{drone_id}/mission")
async def mission_drone(drone_id: int, data: MissionRequest):
    inst, err = _check(drone_id)
    if err:
        return err
    wps = [
        {
            'lat': w.latitude, 'lon': w.longitude, 'alt': w.altitude,
            'action': w.action, 'duration': w.duration,
            'radius': w.radius, 'laps': w.laps,
            'surveyWidth': w.surveyWidth, 'surveyLength': w.surveyLength,
            'surveySpacing': w.surveySpacing,
        }
        for w in data.waypoints
    ]
    _run_command(inst, _cmd_mission, wps, status_text=f"Mission: {len(wps)} waypoints")
    return {"success": True, "queued": True, "waypoints": len(wps)}


class SwarmRequest(BaseModel):
    droneIds: list[int]
    waypoints: list[MissionWaypoint]
    offsetMetres: float = 15      # lateral spacing between drones


@app.post("/swarm/mission")
async def swarm_mission(data: SwarmRequest):
    """Dispatch the same mission to multiple drones with lateral offsets.
    Each drone gets a copy of the waypoints shifted perpendicular to the
    flight path by offsetMetres × drone_index."""
    import math
    results = []
    for idx, drone_id in enumerate(data.droneIds):
        inst, err = _check(drone_id)
        if err:
            results.append({"droneId": drone_id, **err})
            continue

        # Offset each drone perpendicular to the overall heading
        offset_m = (idx - (len(data.droneIds) - 1) / 2.0) * data.offsetMetres
        dlat_per_m = 1.0 / 111320.0

        wps = []
        for w in data.waypoints:
            clat = math.cos(math.radians(w.latitude))
            dlon_per_m = 1.0 / (111320.0 * clat) if clat > 0.0001 else 0
            # Offset in longitude (east-west separation)
            wps.append({
                'lat': w.latitude,
                'lon': w.longitude + offset_m * dlon_per_m,
                'alt': w.altitude,
                'action': w.action, 'duration': w.duration,
                'radius': w.radius, 'laps': w.laps,
                'surveyWidth': w.surveyWidth, 'surveyLength': w.surveyLength,
                'surveySpacing': w.surveySpacing,
            })

        _run_command(inst, _cmd_mission, wps, status_text=f"Swarm mission: {len(wps)} WP")
        results.append({"droneId": drone_id, "success": True, "waypoints": len(wps)})

    return {"success": True, "results": results}


# ─── Rover endpoints ─────────────────────────────────────────────────────────

def _get_rover(rover_id: int) -> Optional[DroneInstance]:
    if 1 <= rover_id <= len(rover_fleet):
        return rover_fleet[rover_id - 1]
    return None

def _check_rover(rover_id: int):
    inst = _get_rover(rover_id)
    if inst is None:
        return None, {"success": False, "error": f"Rover {rover_id} not found"}
    if inst.vehicle is None:
        return None, {"success": False, "error": f"Rover {rover_id} not yet connected"}
    return inst, None

@app.get("/rovers/status")
async def get_rover_status():
    return {"rovers": [inst.state.to_dict() for inst in rover_fleet]}

@app.post("/rovers/{rover_id}/arm")
async def arm_rover(rover_id: int):
    inst, err = _check_rover(rover_id)
    if err:
        return err
    _run_command(inst, _cmd_arm, status_text="Arming…")
    return {"success": True, "queued": True}

@app.post("/rovers/{rover_id}/disarm")
async def disarm_rover(rover_id: int):
    inst, err = _check_rover(rover_id)
    if err:
        return err
    _run_command(inst, _cmd_disarm, status_text="Disarming…")
    return {"success": True, "queued": True}

@app.post("/rovers/{rover_id}/goto")
async def goto_rover(rover_id: int, data: GotoRequest):
    inst, err = _check_rover(rover_id)
    if err:
        return err
    alt = data.altitude if data.altitude is not None else 0
    _run_command(inst, _cmd_goto, data.latitude, data.longitude, alt,
                 status_text=f"Driving to {data.latitude:.4f}, {data.longitude:.4f}")
    return {"success": True, "queued": True}

@app.post("/rovers/{rover_id}/rtl")
async def rtl_rover(rover_id: int):
    inst, err = _check_rover(rover_id)
    if err:
        return err
    _run_command(inst, _cmd_rtl, status_text="Returning to launch…")
    return {"success": True, "queued": True}

@app.post("/rovers/{rover_id}/mission")
async def mission_rover(rover_id: int, data: MissionRequest):
    inst, err = _check_rover(rover_id)
    if err:
        return err
    wps = [
        {
            'lat': w.latitude, 'lon': w.longitude, 'alt': w.altitude,
            'action': w.action, 'duration': w.duration,
            'radius': w.radius, 'laps': w.laps,
            'surveyWidth': w.surveyWidth, 'surveyLength': w.surveyLength,
            'surveySpacing': w.surveySpacing,
        }
        for w in data.waypoints
    ]
    _run_command(inst, _cmd_mission, wps, status_text=f"Mission: {len(wps)} waypoints")
    return {"success": True, "queued": True, "waypoints": len(wps)}


# ─── Ship endpoints ──────────────────────────────────────────────────────────

def _get_ship(ship_id: int) -> Optional[SimulatedVehicle]:
    if 1 <= ship_id <= len(ship_fleet):
        return ship_fleet[ship_id - 1]
    return None

@app.get("/ships/status")
async def get_ship_status():
    return {"ships": [sv.to_dict() for sv in ship_fleet]}

@app.post("/ships/{ship_id}/arm")
async def arm_ship(ship_id: int):
    sv = _get_ship(ship_id)
    if not sv:
        return {"success": False, "error": f"Ship {ship_id} not found"}
    sv.armed = True
    sv.status_text = "Armed"
    return {"success": True}

@app.post("/ships/{ship_id}/disarm")
async def disarm_ship(ship_id: int):
    sv = _get_ship(ship_id)
    if not sv:
        return {"success": False, "error": f"Ship {ship_id} not found"}
    sv._cancel.set()
    sv.armed = False
    sv.speed = 0.0
    sv.mode = "MANUAL"
    sv.status_text = "Disarmed"
    return {"success": True}

@app.post("/ships/{ship_id}/goto")
async def goto_ship(ship_id: int, data: GotoRequest):
    sv = _get_ship(ship_id)
    if not sv:
        return {"success": False, "error": f"Ship {ship_id} not found"}
    if not sv.armed:
        return {"success": False, "error": f"Ship {ship_id} not armed"}
    _run_simvehicle_cmd(sv, _simvehicle_move, data.latitude, data.longitude)
    return {"success": True, "queued": True}

@app.post("/ships/{ship_id}/rtl")
async def rtl_ship(ship_id: int):
    sv = _get_ship(ship_id)
    if not sv:
        return {"success": False, "error": f"Ship {ship_id} not found"}
    if not sv.armed:
        return {"success": False, "error": f"Ship {ship_id} not armed"}
    _run_simvehicle_cmd(sv, _simvehicle_rtl)
    return {"success": True, "queued": True}

@app.post("/ships/{ship_id}/mission")
async def mission_ship(ship_id: int, data: MissionRequest):
    sv = _get_ship(ship_id)
    if not sv:
        return {"success": False, "error": f"Ship {ship_id} not found"}
    if not sv.armed:
        return {"success": False, "error": f"Ship {ship_id} not armed"}
    wps = [{'lat': w.latitude, 'lon': w.longitude, 'duration': w.duration}
           for w in data.waypoints]
    _run_simvehicle_cmd(sv, _simvehicle_mission, wps)
    return {"success": True, "queued": True, "waypoints": len(wps)}


# ─── Robotic dog endpoints ───────────────────────────────────────────────────

def _get_dog(dog_id: int) -> Optional[SimulatedVehicle]:
    if 1 <= dog_id <= len(dog_fleet):
        return dog_fleet[dog_id - 1]
    return None

@app.get("/dogs/status")
async def get_dog_status():
    return {"dogs": [sv.to_dict() for sv in dog_fleet]}

@app.post("/dogs/{dog_id}/arm")
async def arm_dog(dog_id: int):
    sv = _get_dog(dog_id)
    if not sv:
        return {"success": False, "error": f"Dog {dog_id} not found"}
    sv.armed = True
    sv.status_text = "Armed"
    return {"success": True}

@app.post("/dogs/{dog_id}/disarm")
async def disarm_dog(dog_id: int):
    sv = _get_dog(dog_id)
    if not sv:
        return {"success": False, "error": f"Dog {dog_id} not found"}
    sv._cancel.set()
    sv.armed = False
    sv.speed = 0.0
    sv.mode = "MANUAL"
    sv.status_text = "Disarmed"
    return {"success": True}

@app.post("/dogs/{dog_id}/goto")
async def goto_dog(dog_id: int, data: GotoRequest):
    sv = _get_dog(dog_id)
    if not sv:
        return {"success": False, "error": f"Dog {dog_id} not found"}
    if not sv.armed:
        return {"success": False, "error": f"Dog {dog_id} not armed"}
    _run_simvehicle_cmd(sv, _simvehicle_move, data.latitude, data.longitude)
    return {"success": True, "queued": True}

@app.post("/dogs/{dog_id}/rtl")
async def rtl_dog(dog_id: int):
    sv = _get_dog(dog_id)
    if not sv:
        return {"success": False, "error": f"Dog {dog_id} not found"}
    if not sv.armed:
        return {"success": False, "error": f"Dog {dog_id} not armed"}
    _run_simvehicle_cmd(sv, _simvehicle_rtl)
    return {"success": True, "queued": True}

@app.post("/dogs/{dog_id}/mission")
async def mission_dog(dog_id: int, data: MissionRequest):
    sv = _get_dog(dog_id)
    if not sv:
        return {"success": False, "error": f"Dog {dog_id} not found"}
    if not sv.armed:
        return {"success": False, "error": f"Dog {dog_id} not armed"}
    wps = [{'lat': w.latitude, 'lon': w.longitude, 'duration': w.duration}
           for w in data.waypoints]
    _run_simvehicle_cmd(sv, _simvehicle_mission, wps)
    return {"success": True, "queued": True, "waypoints": len(wps)}


# ─── Personnel endpoints ─────────────────────────────────────────────────────

class PersonnelCreate(BaseModel):
    name: str
    latitude: float
    longitude: float
    role: str = "operator"
    icon: str = "👤"

class PersonnelGoto(BaseModel):
    latitude: float
    longitude: float

class PersonnelMission(BaseModel):
    waypoints: list[dict]  # [{lat, lon, duration?}]

@app.get("/personnel/status")
async def get_personnel():
    return {"personnel": [p.to_dict() for p in personnel]}

@app.post("/personnel/create")
async def create_personnel(data: PersonnelCreate):
    agent_id = f"p-{uuid.uuid4().hex[:8]}"
    agent = PersonnelAgent(agent_id, data.name, data.latitude, data.longitude,
                           data.role, data.icon)
    with _personnel_lock:
        personnel.append(agent)
    log.info(f"Personnel created: {agent.name} ({agent.id}) at {data.latitude:.4f}, {data.longitude:.4f}")
    return {"success": True, "id": agent_id, "agent": agent.to_dict()}

@app.post("/personnel/{agent_id}/goto")
async def goto_personnel(agent_id: str, data: PersonnelGoto):
    agent = next((p for p in personnel if p.id == agent_id), None)
    if not agent:
        return {"success": False, "error": f"Personnel {agent_id} not found"}
    _run_personnel_cmd(agent, _personnel_move, data.latitude, data.longitude)
    return {"success": True, "queued": True}

@app.post("/personnel/{agent_id}/mission")
async def mission_personnel(agent_id: str, data: PersonnelMission):
    agent = next((p for p in personnel if p.id == agent_id), None)
    if not agent:
        return {"success": False, "error": f"Personnel {agent_id} not found"}
    _run_personnel_cmd(agent, _personnel_mission, data.waypoints)
    return {"success": True, "queued": True, "waypoints": len(data.waypoints)}

@app.post("/personnel/{agent_id}/stop")
async def stop_personnel(agent_id: str):
    agent = next((p for p in personnel if p.id == agent_id), None)
    if not agent:
        return {"success": False, "error": f"Personnel {agent_id} not found"}
    agent._cancel.set()
    return {"success": True}

@app.delete("/personnel/{agent_id}")
async def delete_personnel(agent_id: str):
    agent = next((p for p in personnel if p.id == agent_id), None)
    if not agent:
        return {"success": False, "error": f"Personnel {agent_id} not found"}
    agent._cancel.set()
    with _personnel_lock:
        personnel[:] = [p for p in personnel if p.id != agent_id]
    return {"success": True}


# ─── Event endpoints ─────────────────────────────────────────────────────────

class EventCreate(BaseModel):
    type: str = "incident"       # incident, alert, contact, intel
    severity: str = "info"       # info, warning, critical
    latitude: float
    longitude: float
    title: str
    description: str = ""
    icon: str = "⚠"

@app.get("/events")
async def get_events():
    return {"events": [e.to_dict() for e in events if e.active]}

@app.post("/events/create")
async def create_event(data: EventCreate):
    event_id = f"ev-{uuid.uuid4().hex[:8]}"
    event = EventItem(event_id, data.type, data.severity, data.latitude,
                      data.longitude, data.title, data.description, data.icon)
    with _events_lock:
        events.append(event)
    log.info(f"Event created: {event.title} ({event.type}/{event.severity}) at {data.latitude:.4f}, {data.longitude:.4f}")
    return {"success": True, "id": event_id, "event": event.to_dict()}

@app.delete("/events/{event_id}")
async def dismiss_event(event_id: str):
    event = next((e for e in events if e.id == event_id), None)
    if not event:
        return {"success": False, "error": f"Event {event_id} not found"}
    event.active = False
    return {"success": True}

@app.delete("/events")
async def clear_events():
    with _events_lock:
        events.clear()
    return {"success": True}


# ─── Asset endpoints ─────────────────────────────────────────────────────────

class AssetCreate(BaseModel):
    type: str = "marker"         # supply, sensor, waypoint, marker
    latitude: float
    longitude: float
    name: str
    icon: str = "📦"
    description: str = ""

@app.get("/assets")
async def get_assets():
    return {"assets": [a.to_dict() for a in assets if a.active]}

@app.post("/assets/create")
async def create_asset(data: AssetCreate):
    asset_id = f"as-{uuid.uuid4().hex[:8]}"
    asset = AssetItem(asset_id, data.type, data.latitude, data.longitude,
                      data.name, data.icon, data.description)
    with _assets_lock:
        assets.append(asset)
    log.info(f"Asset created: {asset.name} ({asset.type}) at {data.latitude:.4f}, {data.longitude:.4f}")
    return {"success": True, "id": asset_id, "asset": asset.to_dict()}

@app.delete("/assets/{asset_id}")
async def remove_asset(asset_id: str):
    asset = next((a for a in assets if a.id == asset_id), None)
    if not asset:
        return {"success": False, "error": f"Asset {asset_id} not found"}
    asset.active = False
    return {"success": True}

@app.delete("/assets")
async def clear_assets():
    with _assets_lock:
        assets.clear()
    return {"success": True}


# ─── Unified status endpoint ─────────────────────────────────────────────────

@app.get("/agents/status")
async def get_all_agents():
    """Returns all agent types in a single response."""
    return {
        "drones": [inst.state.to_dict() for inst in fleet],
        "rovers": [inst.state.to_dict() for inst in rover_fleet],
        "ships": [sv.to_dict() for sv in ship_fleet],
        "dogs": [sv.to_dict() for sv in dog_fleet],
        "personnel": [p.to_dict() for p in personnel],
        "events": [e.to_dict() for e in events if e.active],
        "assets": [a.to_dict() for a in assets if a.active],
    }


# ─── Fleet configuration endpoint ────────────────────────────────────────────

class FleetConfigRequest(BaseModel):
    drones: int = NUM_DRONES
    rovers: int = NUM_ROVERS
    ships: int = NUM_SHIPS
    dogs: int = NUM_DOGS


@app.get("/fleet/config")
async def get_fleet_config():
    """Returns current fleet configuration."""
    return {
        "drones": len(fleet),
        "rovers": len(rover_fleet),
        "ships": len(ship_fleet),
        "dogs": len(dog_fleet),
        "maxDrones": len(DRONE_HOMES),
        "maxRovers": len(ROVER_HOMES),
        "maxShips": len(SHIP_HOMES),
        "maxDogs": len(DOG_HOMES),
    }


@app.post("/fleet/configure")
async def configure_fleet(data: FleetConfigRequest):
    """Add or remove vehicles. SITL vehicles get new threads; simulated vehicles are instant."""
    global fleet, rover_fleet, ship_fleet, dog_fleet

    target_drones = max(0, min(data.drones, len(DRONE_HOMES)))
    target_rovers = max(0, min(data.rovers, len(ROVER_HOMES)))
    target_ships  = max(0, min(data.ships, len(SHIP_HOMES)))
    target_dogs   = max(0, min(data.dogs, len(DOG_HOMES)))

    added_drones = 0
    added_rovers = 0

    # --- Drones: grow ---
    while len(fleet) < target_drones:
        new_id = len(fleet) + 1
        inst = DroneInstance(new_id)
        fleet.append(inst)
        t = threading.Thread(target=_start_drone_instance, args=(inst,), daemon=True,
                             name=f"drone-{new_id}")
        t.start()
        added_drones += 1
        if added_drones < (target_drones - len(fleet) + added_drones):
            time.sleep(0.2)   # small stagger

    # --- Drones: shrink ---
    while len(fleet) > target_drones:
        inst = fleet.pop()
        if inst.vehicle:
            try:
                inst.vehicle.close()
            except Exception:
                pass
        if inst.sitl:
            try:
                inst.sitl.stop()
            except Exception:
                pass

    # --- Rovers: grow ---
    while len(rover_fleet) < target_rovers:
        new_id = len(rover_fleet) + 1
        inst = DroneInstance(new_id)
        rover_fleet.append(inst)
        t = threading.Thread(target=_start_rover_instance, args=(inst,), daemon=True,
                             name=f"rover-{new_id}")
        t.start()
        added_rovers += 1
        if added_rovers < (target_rovers - len(rover_fleet) + added_rovers):
            time.sleep(0.2)

    # --- Rovers: shrink ---
    while len(rover_fleet) > target_rovers:
        inst = rover_fleet.pop()
        if inst.vehicle:
            try:
                inst.vehicle.close()
            except Exception:
                pass
        if inst.sitl:
            try:
                inst.sitl.stop()
            except Exception:
                pass

    # --- Ships: grow ---
    while len(ship_fleet) < target_ships:
        new_id = len(ship_fleet) + 1
        home = SHIP_HOMES[new_id - 1] if new_id <= len(SHIP_HOMES) else (39.0956, -84.5110, 0, 270)
        sv = SimulatedVehicle(new_id, "ship", home[0], home[1], home[3], SHIP_SPEED_MPS, "🚢")
        ship_fleet.append(sv)

    # --- Ships: shrink ---
    while len(ship_fleet) > target_ships:
        sv = ship_fleet.pop()
        sv._cancel.set()

    # --- Dogs: grow ---
    while len(dog_fleet) < target_dogs:
        new_id = len(dog_fleet) + 1
        home = DOG_HOMES[new_id - 1] if new_id <= len(DOG_HOMES) else (39.1688, -84.6780, 270, 0)
        sv = SimulatedVehicle(new_id, "dog", home[0], home[1], home[3], DOG_SPEED_MPS, "🐕")
        dog_fleet.append(sv)

    # --- Dogs: shrink ---
    while len(dog_fleet) > target_dogs:
        sv = dog_fleet.pop()
        sv._cancel.set()

    log.info(f"Fleet reconfigured: {len(fleet)} drones, {len(rover_fleet)} rovers, "
             f"{len(ship_fleet)} ships, {len(dog_fleet)} dogs")

    return {
        "success": True,
        "drones": len(fleet),
        "rovers": len(rover_fleet),
        "ships": len(ship_fleet),
        "dogs": len(dog_fleet),
    }


# ─── WebSocket — streams full fleet at 2 Hz ───────────────────────

@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket):
    await ws.accept()
    async with _ws_lock:
        _ws_clients.append(ws)
    log.info(f"WS client connected ({len(_ws_clients)} total)")
    try:
        while True:
            await ws.send_json({
                "drones": [inst.state.to_dict() for inst in fleet],
                "rovers": [inst.state.to_dict() for inst in rover_fleet],
                "ships": [sv.to_dict() for sv in ship_fleet],
                "dogs": [sv.to_dict() for sv in dog_fleet],
                "personnel": [p.to_dict() for p in personnel],
                "events": [e.to_dict() for e in events if e.active],
                "assets": [a.to_dict() for a in assets if a.active],
            })
            await asyncio.sleep(0.5)
    except (WebSocketDisconnect, Exception):
        pass
    finally:
        async with _ws_lock:
            if ws in _ws_clients:
                _ws_clients.remove(ws)
        log.info(f"WS client disconnected ({len(_ws_clients)} remaining)")


# â”€â”€â”€ Startup / Shutdown â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@app.on_event("startup")
async def startup_event():
    t = threading.Thread(target=_start_fleet, daemon=True, name="fleet-init")
    t.start()
    log.info(f"Fleet startup launched ({NUM_DRONES} drones, {NUM_ROVERS} rovers, "
             f"{NUM_SHIPS} ships, {NUM_DOGS} dogs)")


@app.on_event("shutdown")
async def shutdown_event():
    for inst in fleet + rover_fleet:
        if inst.vehicle:
            try:
                inst.vehicle.close()
            except Exception:
                pass
        if inst.sitl:
            try:
                inst.sitl.stop()
            except Exception:
                pass
    for p in personnel:
    for sv in ship_fleet + dog_fleet:
        sv._cancel.set()
        p._cancel.set()
    log.info("Fleet shutdown complete")


# â”€â”€â”€ Entry point â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€


# --- Entry point ---

if __name__ == "__main__":
    print()Ships: {NUM_SHIPS}  Dogs: {NUM_DOGS}  
    print("    SATURNUS AGENT SERVER")
    print("    Mona Lisa Software - Adam Dabdoub")
    print(f"    Drones: {NUM_DRONES}  Rovers: {NUM_ROVERS}  Port: 8765")
    print("    Docs: http://localhost:8765/docs")
    print()
    uvicorn.run(app, host="0.0.0.0", port=8765)
