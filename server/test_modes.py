"""Diagnostic: test every mode-switch method against live SITL on port 5760."""
import collections, collections.abc
for _n in ("MutableMapping","MutableSequence","MutableSet","Mapping","Sequence","Set","Callable","Iterable","Iterator"):
    if not hasattr(collections, _n): setattr(collections, _n, getattr(collections.abc, _n))

from dronekit import connect, VehicleMode
from pymavlink import mavutil
import time

v = connect('tcp:127.0.0.1:5760', wait_ready=True, heartbeat_timeout=15)
print(f'Connected: mode={v.mode.name} armed={v.armed} ekf={v.ekf_ok} gps={v.gps_0.fix_type}')
mapping = v._master.mode_mapping()
print(f'Mode mapping: {mapping}')
print(f'HEARTBEAT custom_mode: {v._master.messages.get("HEARTBEAT", None)}')

def try_mode(label, mode_id):
    v._master.set_mode(mode_id)
    time.sleep(3)
    print(f'  {label} (id={mode_id}): mode={v.mode.name}')

# Try every GPS-independent mode first
print('\n--- Modes that do NOT need GPS ---')
try_mode('STABILIZE', mapping.get('STABILIZE', 0))
try_mode('ALT_HOLD',  mapping.get('ALT_HOLD', 2))
try_mode('SPORT',     mapping.get('SPORT', 13))

# Now GPS-dependent modes
print('\n--- Modes that NEED GPS ---')
try_mode('LOITER',  mapping.get('LOITER', 5))
try_mode('GUIDED',  mapping.get('GUIDED', 4))
try_mode('AUTO',    mapping.get('AUTO', 3))
try_mode('RTL',     mapping.get('RTL', 6))
try_mode('POSHOLD', mapping.get('POSHOLD', 16))

# Try GUIDED via COMMAND_LONG
print('\n--- GUIDED via COMMAND_LONG ---')
v._master.mav.command_long_send(
    v._master.target_system, v._master.target_component,
    mavutil.mavlink.MAV_CMD_DO_SET_MODE, 0,
    mavutil.mavlink.MAV_MODE_FLAG_CUSTOM_MODE_ENABLED, 4, 0, 0, 0, 0, 0)
time.sleep(3)
print(f'  COMMAND_LONG: mode={v.mode.name}')

# Try GUIDED with RC overrides active
print('\n--- GUIDED with fresh RC override ---')
v._master.mav.rc_channels_override_send(
    v._master.target_system, v._master.target_component,
    1500, 1500, 1500, 1500, 0, 0, 0, 0)
time.sleep(0.1)
v._master.set_mode(mapping.get('GUIDED', 4))
time.sleep(3)
print(f'  RC+GUIDED: mode={v.mode.name}')

v.close()
print('\nDONE')
