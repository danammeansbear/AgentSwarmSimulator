<p align="center">
  <img src="https://img.shields.io/badge/SATURNUS-Agent%20Swarm%20Simulator-00D4FF?style=for-the-badge&labelColor=0A0A0A" alt="Agent Swarm Simulator" />
</p>

<h1 align="center">🤖 Agent Swarm Simulator</h1>

<p align="center">
  A real-time multi-agent swarm simulation platform rendered on a 3D CesiumJS globe.<br/>
  Command drones, rovers, ships, and robotic dogs alongside live global intelligence feeds — flights, satellites, earthquakes, naval traffic, CCTV, and more.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/CesiumJS-1.138-6CADDF?logo=cesium&logoColor=white" alt="CesiumJS" />
  <img src="https://img.shields.io/badge/Vite-7-646CFF?logo=vite&logoColor=white" alt="Vite 7" />
  <img src="https://img.shields.io/badge/Tailwind-4-38BDF8?logo=tailwindcss&logoColor=white" alt="Tailwind 4" />
  <img src="https://img.shields.io/badge/FastAPI-Python-009688?logo=fastapi&logoColor=white" alt="FastAPI" />
  <img src="https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white" alt="Express 5" />
</p>

---

## Overview

Agent Swarm Simulator is a full-stack tactical simulation platform combining autonomous multi-agent swarm control with real-time global intelligence data — all rendered on an interactive 3D globe. It features a dark tactical UI with optional post-processing effects (CRT scanlines, night vision, thermal imaging) and supports commanding heterogeneous vehicle fleets alongside live data from flights, satellites, earthquakes, ships, traffic, and CCTV cameras.

### Agent Fleet

| Vehicle Type | Simulation | Speed | Environment | Description |
|---|---|---|---|---|
| 🚁 **Drones** | ArduCopter SITL (MAVLink) | Variable | Aerial | Full flight controller — arm, takeoff, goto, orbit, survey, land, RTL |
| 🚙 **Rovers** | ArduRover SITL (MAVLink) | Variable | Ground | Full autopilot — arm, goto, waypoint missions, RTL |
| 🚢 **Ships** | Simulated (no SITL) | ~20 knots | Water surface | Lightweight threaded movement on water bodies |
| 🐕 **Robotic Dogs** | Simulated (no SITL) | ~14 km/h | Ground | Lightweight threaded movement at ground level |

All vehicle types share a unified command interface: arm, disarm, goto, RTL, and multi-waypoint missions with action types (goto, loiter, orbit, survey).

### Non-Vehicle Agents

| Agent Type | Description |
|---|---|
| 👤 **Personnel** | Simulated walking agents (~1.4 m/s) with roles: operator, soldier, medic, observer |
| ⚡ **Events** | Timestamped map markers: incident, alert, contact, intel — with severity levels |
| 📦 **Assets** | Static positional markers: supply depot, sensor, waypoint, marker |

### Intelligence Layers

| Layer | Source | Update Rate | Description |
|---|---|---|---|
| ✈️ **Flights** | FlightRadar24 + adsb.fi | 5–20 s | ~27,000 global aircraft with altitude bands, route arcs, dead-reckoning |
| 🛰️ **Satellites** | CelesTrak TLE + SGP4 | 2 s propagation | Real-time orbital position, orbit paths, ground tracks, nadir lines |
| 🌋 **Earthquakes** | USGS GeoJSON | 60 s | Past 24 hours, magnitude-scaled pulsing markers |
| 🚗 **Traffic** | OpenStreetMap Overpass | On-demand | Road network overlay with animated vehicle particle simulation |
| 🚢 **Naval / AIS** | AISStream.io WebSocket | 30 s | Global vessel tracking with ship type categorisation, heading trails |
| 📹 **CCTV** | TfL, Austin TX, Transport NSW | 5 min | Live camera feeds from London, Austin, and New South Wales |

---

## Tech Stack

### Frontend
- **React 19** — Functional components with hooks
- **TypeScript 5.9** — Strict mode
- **CesiumJS 1.138** via **Resium** — 3D globe rendering
- **Tailwind CSS v4** — Custom tactical colour tokens
- **Vite 7** — Dev server with HMR, Cesium plugin, API proxy
- **satellite.js** — SGP4/SDP4 satellite orbit propagation

### Agent Server
- **Python + FastAPI** — Robotic domain controller (`drone_server.py`)
- **DroneKit + dronekit-sitl** — ArduCopter / ArduRover SITL integration
- **SimulatedVehicle** — Lightweight threaded simulation for ships & dogs (no SITL needed)
- **WebSocket** — Real-time vehicle state streaming
- **Threading** — Concurrent command execution with cancellation

### Proxy Server
- **Express 5** — API proxy for external data sources
- **node-cache** — In-memory response caching with TTL
- **WebSocket (ws)** — Real-time flight data + AIS vessel data relay

### Rendering Techniques
- **Imperative Cesium primitives** — `BillboardCollection`, `PointPrimitiveCollection`, `PolylineCollection` for 27K+ entities at 60 fps
- **Dead-reckoning** — Aircraft and ship positions extrapolated between API updates
- **GLSL post-processing** — CRT scanlines, night-vision green phosphor, FLIR thermal palette
- **Custom canvas icons** — Procedurally generated icons for each vehicle/agent type
- **CallbackProperty** — Smooth entity tracking without React re-renders

---

## Getting Started

### Prerequisites

- **Node.js** ≥ 18, **npm** ≥ 9
- **Python** ≥ 3.10 (for the agent server)
- **pip** packages: `fastapi`, `uvicorn`, `dronekit`, `dronekit-sitl` (for drone/rover SITL)

### Installation

```bash
git clone https://github.com/danammeansbear/AgentSwarmSimulator.git
cd AgentSwarmSimulator

# Install Node dependencies
npm install

# Install Python dependencies (for agent server)
pip install fastapi uvicorn dronekit dronekit-sitl
```

### Environment Setup

Copy the example files and fill in your credentials:

```bash
cp .env.example .env
cp server/.env.example server/.env
```

**`.env`** — Client-side (Vite injects `VITE_*` variables at build time):

| Variable | Required? | Purpose |
|---|---|---|
| `VITE_GOOGLE_API_KEY` | Optional | Google Maps 3D Photorealistic Tiles (falls back to OSM) |
| `VITE_CESIUM_ION_TOKEN` | Optional | Cesium Ion terrain/imagery services |
| `NSW_TRANSPORT_API_KEY` | Optional | Transport for NSW CCTV cameras |
| `AISSTREAM_API_KEY` | Optional | AISStream.io global AIS ship tracking |

**`server/.env`** — Server-side:

| Variable | Required? | Purpose |
|---|---|---|
| `OPENSKY_CLIENT_ID` | Optional | OpenSky Network OAuth2 credentials |
| `OPENSKY_CLIENT_SECRET` | Optional | OpenSky Network OAuth2 credentials |
| `AISSTREAM_API_KEY` | Optional | AISStream.io global AIS ship tracking |

> All intelligence layers degrade gracefully when keys are missing — the globe falls back to OSM, and APIs without auth requirements (USGS, CelesTrak, adsb.fi) work with no credentials.

### Running

```bash
# Terminal 1: Start the agent server (port 8765)
python server/drone_server.py

# Terminal 2: Start the Express proxy (port 3001)
npm run dev:server

# Terminal 3: Start the Vite dev server (port 5173)
npm run dev
```

Open [http://localhost:5173](http://localhost:5173).

> The agent server is required for vehicle control. The Express proxy is required for intelligence data layers. Vite proxies `/api/*` requests to `localhost:3001`.

### Fleet Configuration

Fleet sizes are configurable via environment variables before launching the agent server:

```bash
SATURNUS_NUM_DRONES=3    # ArduCopter SITL instances (default: 3)
SATURNUS_NUM_ROVERS=0    # ArduRover SITL instances (default: 0)
SATURNUS_NUM_SHIPS=0     # Simulated ships (default: 0)
SATURNUS_NUM_DOGS=0      # Simulated robotic dogs (default: 0)
```

Fleet counts can also be changed at runtime from the Vehicles tab in the Agent Panel.

---

## Project Structure

```
AgentSwarmSimulator/
├── server/
│   ├── drone_server.py            # FastAPI agent server (drones, rovers, ships, dogs, personnel, events, assets)
│   ├── index.js                   # Express proxy (intelligence data, API caching, CORS)
│   ├── .env                       # Server secrets
│   └── data/
│       └── sydneyRoads.js         # Static fallback road geometry
├── src/
│   ├── App.tsx                    # Root component — state, hooks, layer composition
│   ├── main.tsx                   # React entrypoint
│   ├── index.css                  # Tailwind v4 + tactical theme + Cesium overrides
│   ├── components/
│   │   ├── globe/
│   │   │   ├── GlobeViewer.tsx    # Cesium Viewer (3D tiles, OSM, shader mgmt)
│   │   │   └── EntityClickHandler.tsx  # Click-to-track, ESC unlock
│   │   ├── layers/
│   │   │   ├── DroneLayer.tsx     # Drone quadcopter icons + waypoint markers
│   │   │   ├── AgentLayer.tsx     # Rovers, ships, dogs, personnel, events, assets
│   │   │   ├── FlightLayer.tsx    # 27K aircraft (imperative, dead-reckoning)
│   │   │   ├── SatelliteLayer.tsx # SGP4 orbit propagation
│   │   │   ├── EarthquakeLayer.tsx # Pulsing seismic markers
│   │   │   ├── ShipLayer.tsx      # AIS vessels (imperative, dead-reckoning)
│   │   │   ├── TrafficLayer.tsx   # Roads + animated vehicles
│   │   │   └── CCTVLayer.tsx      # Camera markers (imperative)
│   │   └── ui/
│   │       ├── AgentPanel.tsx     # Unified agent control — Vehicles / Personnel / Events / Assets tabs
│   │       ├── OperationsPanel.tsx # Layer/shader/filter controls
│   │       ├── IntelFeed.tsx      # Real-time event feed
│   │       ├── CCTVPanel.tsx      # Camera grid + preview
│   │       ├── StatusBar.tsx      # Coords, clock, data counts
│   │       ├── SplashScreen.tsx   # Boot sequence animation
│   │       ├── TrackedEntityPanel.tsx # Lock-on detail overlay
│   │       └── Crosshair.tsx      # SVG targeting reticle
│   ├── hooks/
│   │   ├── useAgents.ts           # Unified agent hook — all vehicle types + personnel + events + assets
│   │   ├── useFlights.ts          # Global FR24 polling
│   │   ├── useFlightsLive.ts      # Regional adsb.fi polling
│   │   ├── useSatellites.ts       # TLE fetch + SGP4 pipeline
│   │   ├── useEarthquakes.ts      # USGS polling
│   │   ├── useShips.ts            # AIS vessel polling
│   │   ├── useTraffic.ts          # Road fetch + vehicle simulation
│   │   └── useCameras.ts          # CCTV aggregation
│   ├── shaders/
│   │   └── postprocess.ts         # GLSL: CRT, NVG, FLIR
│   └── types/
│       └── camera.ts              # CameraFeed, CameraSource types
├── api/
│   └── index.js                   # Vercel serverless function entry
├── .env                           # Client-side env vars
├── package.json
├── vite.config.ts
└── vercel.json                    # Vercel deployment config
```

---

## Agent Panel

The unified Agent Panel provides four tabs for managing all entities:

### Vehicles Tab
- **Fleet configuration** — Adjust drone/rover/ship/dog counts via sliders
- **Vehicle cards** — Expandable telemetry display per vehicle (position, heading, speed, altitude, mode, GPS)
- **Commands** — Arm/disarm, takeoff (drones only), click-to-fly (click globe to send goto), manual coordinate entry
- **Mission planner** — Preset patterns (circle, square, polygon) with configurable radius/altitude + action types (orbit, loiter, survey), waypoint list editor, swarm mission dispatch

### Personnel Tab
- Create walking agents with name and role (operator, soldier, medic, observer)
- Place on map via click, move to new position, stop, delete

### Events Tab
- Create events with title, type (incident/alert/contact/intel), severity (info/warning/critical), and description
- Place on map via click, delete individually or clear all

### Assets Tab
- Create assets with name, type (supply/sensor/waypoint/marker), and description
- Place on map via click, delete individually or clear all

---

## Features

### 🎯 Entity Tracking
Click any entity on the globe to lock the camera onto it:
- **Aircraft** — 50 km trailing offset with heading alignment
- **Satellites** — 200 km offset for orbital viewing
- **Ships** — 20 km offset at low angle
- **Drones/Rovers/Dogs** — Ground-level tracking
- Press **ESC** to unlock

### 🔭 Optics Modes (Post-Processing)

| Mode | Effect |
|---|---|
| **Standard** | No post-processing |
| **CRT** | Scanlines, chromatic aberration, barrel distortion, vignette |
| **NVG** | Green phosphor, noise grain, bloom, vignette |
| **FLIR** | White-hot thermal palette, Sobel edge detection |

### ✈️ Flight Layer
- Altitude band filtering (cruise, high, mid, low, ground)
- Great-circle route arcs between airports
- Dead-reckoning at 60 fps between data updates
- Dual data source: FR24 global + adsb.fi regional

### 🛰️ Satellite Layer
- SGP4 propagation from TLE orbital elements
- 90-minute orbit path + ground track
- Nadir lines and ISS highlighting

### 🚢 Naval / AIS Layer
- Burst WebSocket: 20 s collection → 60 s cache
- 9 ship type categories with colour coding
- Heading trails and dead-reckoning
- Moving-only filter (excludes moored/anchored)

### 📹 CCTV System
- Multi-source: London (TfL), Austin TX, NSW Australia
- Country filtering, thumbnail grid, fly-to on click

---

## Deploying to Vercel

Pre-configured via `vercel.json`. The Express backend runs as a Vercel Serverless Function.

1. Push to GitHub
2. Import at [vercel.com/new](https://vercel.com/new)
3. Set environment variables in project settings
4. Deploy

> **Note:** The Python agent server (`drone_server.py`) requires a persistent process and cannot run on Vercel. Intelligence data layers work on Vercel; vehicle control requires a separate host for the agent server.

---

## Development

| Command | Description |
|---|---|
| `npm run dev` | Start Vite dev server (port 5173) |
| `npm run dev:server` | Start Express proxy (port 3001) |
| `npm run dev:all` | Start both Node servers concurrently |
| `python server/drone_server.py` | Start FastAPI agent server (port 8765) |
| `npm run build` | TypeScript compilation + Vite production build |
| `npm run lint` | ESLint |

---

## Security

> **No API keys, tokens, or credentials are included in this repository.**

All sensitive values are loaded from `.env` files which are excluded via `.gitignore`. You must supply your own API keys.

---

## Acknowledgements

### Data Sources
- [FlightRadar24](https://www.flightradar24.com/) — Global flight tracking
- [adsb.fi](https://adsb.fi/) — Open ADS-B aircraft data
- [OpenSky Network](https://opensky-network.org/) — Aircraft surveillance data
- [USGS Earthquake Hazards](https://earthquake.usgs.gov/) — Real-time earthquake feeds
- [CelesTrak](https://celestrak.org/) — Satellite TLE orbital data
- [OpenStreetMap / Overpass API](https://overpass-api.de/) — Road network data
- [AISStream.io](https://aisstream.io/) — Global AIS vessel tracking
- [Transport for London](https://api.tfl.gov.uk/) — London traffic cameras
- [City of Austin Open Data](https://data.austintexas.gov/) — Austin traffic cameras
- [Transport for NSW](https://opendata.transport.nsw.gov.au/) — NSW traffic cameras

### Technologies
- [CesiumJS](https://cesium.com/) + [Resium](https://resium.reearth.io/) — 3D globe rendering
- [DroneKit](https://dronekit.io/) + [ArduPilot SITL](https://ardupilot.org/dev/docs/sitl-simulator-software-in-the-loop.html) — Drone/rover simulation
- [FastAPI](https://fastapi.tiangolo.com/) — Python agent server
- [satellite.js](https://github.com/shashwatak/satellite-js) — SGP4 orbit propagation
- [Turf.js](https://turfjs.org/) — Geospatial analysis

---

## Licence

This project is for **educational and demonstration purposes only**. External API usage is subject to each provider's terms of service and rate limits.

**You are responsible for securing your own API keys and managing your own API usage costs.**
