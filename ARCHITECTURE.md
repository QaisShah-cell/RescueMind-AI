# RescueMind AI: Architecture

How the parts of RescueMind fit together and how data moves through them.
The diagrams use [Mermaid](https://mermaid.js.org/), which GitHub and VS Code draw automatically.

**Contents**
1. [System overview](#1-system-overview)
2. [Modules](#2-modules)
3. [Users and portals](#3-users-and-portals)
4. [The AI planning pipeline](#4-the-ai-planning-pipeline)
5. [Flows](#5-flows)
   - [5.1 Citizen sends an SOS](#51-citizen-sends-an-sos)
   - [5.2 Live map refresh](#52-live-map-refresh)
   - [5.3 Road blockage and replanning](#53-road-blockage-and-replanning)
   - [5.4 Triage confirmed on scene](#54-triage-confirmed-on-scene)
   - [5.5 Hospital admission and bed turnover](#55-hospital-admission-and-bed-turnover)
   - [5.6 Login and security](#56-login-and-security)
6. [Database](#6-database)
7. [Folder map](#7-folder-map)

---

## 1. System overview

RescueMind has three layers: a **React website**, a **FastAPI backend** with the AI engine inside it, and a **database**. It runs in two ways:

- **Online (Vercel):** the website comes from Vercel's CDN, the API runs as a serverless Python function in Singapore (`sin1`), and data lives in **TiDB Cloud** (MySQL), also in Singapore.
- **Local (`run.bat`):** one Uvicorn server serves both the website and the API, with a local **SQLite** file (`rescuemind.db`).

```mermaid
flowchart LR
    U(["People<br/>citizens · dispatchers · hospitals · admin"])

    subgraph Browser["Browser"]
        SPA["React website<br/>frontend/dist"]
    end

    subgraph Vercel["Vercel · region sin1 (Singapore)"]
        CDN["CDN<br/>serves frontend/dist"]
        FN["Python function<br/>api/index.py"]
        subgraph App["FastAPI app · backend/"]
            MAIN["main.py<br/>API · auth · replanning"]
            AI["ai.py<br/>AI engine"]
            DBL["database.py<br/>data layer"]
        end
    end

    TIDB[("TiDB Cloud<br/>MySQL · Singapore<br/>encrypted (TLS)")]

    subgraph Ext["Map services (browser only)"]
        TILES["Esri satellite +<br/>OpenStreetMap tiles"]
        OSRM["OSRM<br/>road shapes for drawing"]
    end

    U --> SPA
    SPA -- "page and JS files" --> CDN
    SPA -- "/api/... JSON every 3.5 s" --> FN
    FN --> MAIN
    MAIN --> AI
    MAIN --> DBL
    DBL --> TIDB
    SPA --> TILES
    SPA --> OSRM
```

> OSRM is only used to **draw** roads along their real shape. The route itself is always chosen by RescueMind's own A\* search on its road graph.

**Local mode:** `run.bat` → `uvicorn backend.main:app` → the same FastAPI app serves `frontend/dist` and `/api`, and `database.py` uses SQLite. If the `MYSQL_*` variables are set, it uses MySQL instead.

---

## 2. Modules

```mermaid
flowchart TB
    subgraph FE["Frontend · frontend/src (React + Vite + Tailwind + Leaflet)"]
        APP["App.jsx<br/>routes · session · polls /api/state"]
        subgraph Pages["pages/"]
            LP["LandingPage<br/>/"]
            PS["PublicSOS<br/>/public"]
            HC["HospitalCommand<br/>/hospital"]
            CC["CommandCenter<br/>/coordinator"]
            MA["ManagementAnalytics<br/>/management"]
            IA["InfraAdmin<br/>/admin"]
        end
        subgraph Comp["components/"]
            TM["TacticalMap<br/>live map + vehicle animation"]
            TB["TriageBar · TriageConfirmDialog"]
            AC["AllocationCard<br/>greedy vs optimal"]
            SL["StaffLoginGate · TopNav"]
            UI["ConfirmDialog · ToastContainer<br/>ErrorBoundary · AnimatedNumber · ..."]
        end
        subgraph Utils["utils/"]
            API["api.js<br/>fetch + login tokens"]
            RT["routing.js<br/>map tiles · OSRM shapes"]
            VH["vehicles.js<br/>map icons · label declutter"]
        end
    end

    subgraph BE["Backend · backend/ (Python, FastAPI)"]
        M["main.py<br/>REST API · roles · lockout<br/>replan() · bed turnover"]
        A["ai.py<br/>priority · A* · triage<br/>Hungarian · build_plan"]
        D["database.py<br/>MySQL / SQLite · seed data<br/>password hashing"]
    end

    ENTRY["api/index.py<br/>Vercel entry"]
    DB[("Database")]

    APP --> Pages
    CC --> TM
    CC --> TB
    CC --> AC
    IA --> SL
    CC --> SL
    TM --> RT
    TM --> VH
    Pages --> API
    API -- "HTTP JSON" --> M
    ENTRY --> M
    M --> A
    M --> D
    D --> DB
```

### What each backend module does

| Module | Responsibility | Key functions |
|---|---|---|
| `backend/main.py` | Web API, logins and roles, wrong-password lockout, session expiry, replanning after every change, bed turnover, privacy on public tracking | `get_state`, `create_report`, `replan`, `_can_reach_all_active`, `_maybe_bed_turnover`, `_require_admin` |
| `backend/ai.py` | The AI engine. Pure Python with no web or database code, so it is easy to test | `priority_score`, `a_star`, `triage`, `incident_triage`, `ambulance_trips`, `hungarian`, `allocate_teams`, `build_plan`, `compare_plans` |
| `backend/database.py` | MySQL or SQLite (chosen automatically), encrypted connection for online MySQL, tables, migrations, Lahore seed data, password hashing | `init_db`, `query`, `execute`, `hash_password`, `verify_password`, `claim_meta` |
| `api/index.py` | Vercel entry point: imports the FastAPI `app` | |
| `vercel.json` | Vercel settings: CDN for the website, `/api` to the function, region `sin1` | |

---

## 3. Users and portals

```mermaid
flowchart LR
    ANY(["Anyone"]) --> P1["Public SOS<br/>send SOS · track by Tracking ID"]
    CIT(["Citizen<br/>phone + name"]) --> P1
    CIT --> P1b["My reports"]
    HOS(["Hospital officer<br/>hospital + password"]) --> P2["Hospital Portal<br/>own beds only"]
    CO(["Coordinator<br/>coordinator / rescue1122"]) --> P3["Command Center<br/>dispatch · triage · roads · teams"]
    CO --> P4["Analytics"]
    AD(["Admin<br/>admin / admin123"]) --> P3
    AD --> P4
    AD --> P5["Admin-only<br/>reset · delete · register hospitals<br/>set hospital passwords"]
```

The server checks every permission, not just the screen. A coordinator who calls an admin-only endpoint gets `403`.

---

## 4. The AI planning pipeline

`build_plan()` in `backend/ai.py` turns the current world (incidents, roads, teams, hospitals) into a dispatch plan. It runs after **every** change.

```mermaid
flowchart TB
    IN[/"Approved incidents · roads · teams · hospitals"/]

    P["1. priority_score()<br/>type weight + mixed-hazard bonus<br/>+ severity × 10 + people × 0.2<br/>→ score 0–100"]
    S["Sort incidents<br/>highest priority first"]
    T["2. incident_triage()<br/>confirmed on scene › caller answers › estimate<br/>→ critical / serious / minor"]
    G["3. build_graph()<br/>roads → graph<br/>blocked roads removed, traffic = slower"]
    AS["4. a_star()<br/>shortest-time route, haversine heuristic"]
    AL["5. allocate_teams()<br/>Hungarian (optimal) or greedy<br/>skills · travel time · stickiness"]
    SUP["Support unit<br/>for skills the main team lacks"]
    H["6. Hospital allocation<br/>beds needed = critical + serious − admitted<br/>nearest hospital(s) with free beds"]
    AMB["7. ambulance_trips()<br/>2 patients per ambulance<br/>max 3 ambulances per hospital"]
    W["Patients with no free bed<br/>→ waiting list"]
    OUT[\"Plan per incident<br/>team + route · support · hospitals<br/>ambulances × trips · notes"\]

    IN --> P --> S --> T --> G --> AS --> AL --> SUP --> H --> AMB --> OUT
    H -- "not enough beds" --> W --> OUT
```

### Team allocation in detail

```mermaid
flowchart LR
    C["For each incident<br/>reachable free teams<br/>(A* route each)"]
    COST["Cost = priority/100 ×<br/>(travel min + skill penalty)<br/>− 5 min if already assigned"]
    HUN["Hungarian algorithm<br/>lowest total cost<br/>for ALL incidents together"]
    GR["Greedy baseline<br/>each incident in turn<br/>takes its best free team"]
    CMP["AllocationCard<br/>shows minutes saved<br/>by optimal vs greedy"]
    C --> COST --> HUN --> CMP
    COST --> GR --> CMP
```

- **Skill penalty:** +120 min if the team has none of the needed skills, +30 min for each missing skill.
- **Stickiness (`STICKY_MIN = 5`):** a team that is already driving is only replaced if another team is at least 5 minutes better. This stops teams flip-flopping on every small change.

---

## 5. Flows

### 5.1 Citizen sends an SOS

```mermaid
sequenceDiagram
    actor C as Citizen
    participant W as PublicSOS page
    participant API as main.py
    participant AI as ai.py
    participant DB as Database

    C->>W: Pick emergency type, drop GPS pin,<br/>answer injury questions (optional)
    W->>API: POST /api/reports
    API->>DB: nearest road node for the pin
    API->>DB: INSERT report (status = approved,<br/>secure random Tracking ID)
    API->>AI: build_plan(all incidents)
    AI-->>API: team, route, hospitals, ambulances
    API->>DB: save assigned team/hospital + replan log
    API-->>W: Tracking ID, e.g. RM-7K49P
    W-->>C: "Help is on the way" + tracking screen
    loop every few seconds
        W->>API: GET /api/public/track/RM-7K49P
        API-->>W: status, team, ETA<br/>(caller name and phone masked)
    end
```

### 5.2 Live map refresh

```mermaid
sequenceDiagram
    participant W as Command Center
    participant API as main.py
    participant AI as ai.py
    participant DB as Database

    loop every 3.5 s
        W->>API: GET /api/state
        API->>API: bed turnover due? (on-request, max once per 22 s)
        API->>DB: read incidents, roads, teams, hospitals
        API->>AI: build_plan()
        AI-->>API: plan + greedy/optimal comparison
        API-->>W: state + plan + replan log
        W->>W: TacticalMap animates vehicles along<br/>A* routes, labels decluttered
    end
```

### 5.3 Road blockage and replanning

```mermaid
sequenceDiagram
    actor D as Dispatcher
    participant API as main.py
    participant AI as ai.py
    participant DB as Database

    D->>API: Simulate Blockage (or block a road)
    API->>AI: build_plan() to get the current routes
    loop candidate roads on active routes
        API->>API: _can_reach_all_active()<br/>does every incident keep a team with<br/>each needed skill, and a hospital?
    end
    alt a safe road exists
        API->>DB: road.blocked = 1
        API->>AI: build_plan() again
        Note over AI: A* finds a detour.<br/>Same team kept unless another is ≥5 min faster
        API->>AI: compare_plans(old, new)
        API->>DB: save changes to replan log
        API-->>D: "Team rerouted, ETA 11 → 17 min"
    else every road is the last way in
        API-->>D: refused: blocking would cut an incident off
    end
```

### 5.4 Triage confirmed on scene

```mermaid
sequenceDiagram
    actor R as Rescue team (via dispatcher)
    participant UI as TriageConfirmDialog
    participant API as main.py
    participant AI as ai.py
    participant DB as Database

    Note over UI: Before arrival the bar shows<br/>"Estimated" or "From caller"
    R->>UI: Team on scene: 1 critical, 2 serious, 9 minor
    UI->>API: POST /api/reports/{id}/triage
    API->>DB: save confirmed counts
    API->>AI: build_plan()
    Note over AI: beds needed 12 → 3<br/>fewer ambulances and trips
    API->>DB: replan log: "3 need hospital (estimated 12), 9 beds released"
    API-->>UI: new plan, badge "Confirmed on scene ✓"
```

### 5.5 Hospital admission and bed turnover

```mermaid
flowchart TB
    A["Ambulances finish their trips<br/>(TacticalMap animation)"] --> RS["POST /api/reports/{id}/resolve"]
    RS --> ADM["Reserved patients admitted<br/>hospital occupied_beds += n"]
    ADM --> Q{"Anyone still<br/>waiting for a bed?"}
    Q -- "no" --> DONE["Incident resolved"]
    Q -- "yes" --> PART["Partly evacuated<br/>stays active"]

    POLL["Any page polls<br/>/api/state or hospital dashboard"] --> DUE{"22 s since<br/>last turnover?"}
    DUE -- "no" --> SKIP["nothing"]
    DUE -- "yes" --> CLAIM{"claim_meta()<br/>this request wins?"}
    CLAIM -- "no, another copy did it" --> SKIP
    CLAIM -- "yes" --> DIS["Discharge 1–3 recovered patients<br/>at the busiest hospitals"]
    DIS --> RP["replan()<br/>waiting patients get the freed beds"]
    RP -.-> PART
```

Bed turnover runs **on request** instead of in a background loop, because Vercel freezes the server between requests. `claim_meta()` makes sure only one server copy runs each round.

### 5.6 Login and security

```mermaid
flowchart TB
    L["POST /api/auth/staff/login<br/>(or hospital / citizen login)"] --> LK{"5+ wrong tries for this<br/>account + address<br/>in 15 min?"}
    LK -- "yes" --> R429["429: try again later"]
    LK -- "no" --> V{"verify_password()<br/>PBKDF2-SHA256 + salt"}
    V -- "wrong" --> F["store failure in<br/>login_failures table"] --> R401["401"]
    V -- "right" --> OK["clear failures<br/>create random 32-byte token"]
    OK --> SESS[("sessions table")]

    REQ["Any later request<br/>Authorization: Bearer token"] --> GS{"token exists and<br/>younger than 8 h?"}
    GS -- "no" --> R401b["401: sign in again"]
    GS -- "yes" --> ROLE{"role allowed?<br/>public · hospital ·<br/>coordinator · admin"}
    ROLE -- "no" --> R403["403"]
    ROLE -- "yes" --> RUN["run the action"]
```

---

## 6. Database

The same tables exist in SQLite (local) and MySQL/TiDB (online). `init_db()` creates them and loads the Lahore seed data on first start. The data model:

```mermaid
erDiagram
    nodes ||--o{ roads : "node_a / node_b"
    nodes ||--o{ teams : "stationed at"
    nodes ||--o{ hospitals : "located at"
    nodes ||--o{ reports : "nearest node"
    public_users ||--o{ reports : "reported by"
    teams |o--o{ reports : "assigned_team_id"
    hospitals |o--o{ reports : "assigned_hospital_id"

    nodes {
        int id PK
        string name
        float lat
        float lon
    }
    roads {
        int id PK
        string name
        int node_a FK
        int node_b FK
        float distance_km
        float traffic
        bool blocked
    }
    teams {
        int id PK
        string name
        string skills
        int node_id FK
        bool available
    }
    hospitals {
        int id PK
        string name
        int node_id FK
        int total_beds
        int occupied_beds
        string officer_password "PBKDF2 hash"
    }
    reports {
        int id PK
        string tracking_id
        string incident_type
        int severity
        int people
        string status
        int admitted
        int caller_unconscious
        int conf_critical
        int assigned_team_id FK
        int assigned_hospital_id FK
    }
    public_users {
        int id PK
        string name
        string phone
    }
    staff_users {
        int id PK
        string username
        string password "PBKDF2 hash"
        string role "admin / coordinator"
    }
    sessions {
        string token PK
        string role
        int ref_id
        string created_at
    }
    replan_log {
        int id PK
        string created_at
        string message
    }
    login_failures {
        int id PK
        string lkey
        float ts
    }
    meta {
        string key PK
        string value
    }
```

Only the main columns are shown. `reports` also stores `caller_bleeding`, `caller_trapped`, `conf_serious`, `conf_minor`, `assigned_support_id`, GPS position, description and reporter details.

---

## 7. Folder map

```
RescueMind-AI/
├── api/index.py              Vercel entry point (loads backend.main)
├── vercel.json               Vercel: CDN + Python function, region sin1
├── backend/
│   ├── main.py               FastAPI API, roles, lockout, replanning, bed turnover
│   ├── ai.py                 AI engine: priority, A*, triage, Hungarian, build_plan
│   └── database.py           MySQL/SQLite, migrations, seed data, password hashing
├── frontend/
│   ├── src/
│   │   ├── App.jsx           routes, session, 3.5 s polling
│   │   ├── pages/            LandingPage, PublicSOS, HospitalCommand,
│   │   │                     CommandCenter, ManagementAnalytics, InfraAdmin
│   │   ├── components/       TacticalMap, TriageBar, AllocationCard, ...
│   │   └── utils/            api.js, routing.js, vehicles.js
│   └── dist/                 built website (committed, served as-is)
├── tests/
│   ├── test_ai.py            132 AI engine tests
│   └── test_security.py      15 security and serverless tests
├── schema_mysql.sql          MySQL tables (reference)
├── run.bat / run.sh          start locally
├── README.md                 how to run, demo script, AI in simple words
└── ARCHITECTURE.md           this file
```
