# RescueMind AI
**Intelligent Disaster Response Decision Support System for Lahore** (AI course project)

Citizens report emergencies, and the AI engine immediately decides **which incident is most urgent, which rescue team to send, which route to take, how many people need hospital, and which hospitals take them**. Whenever something changes (a road gets blocked, a team becomes unavailable, beds fill up) the whole plan is rebuilt automatically and the changes are explained.

**Live demo:** https://rescuemind-ai-five.vercel.app · **Simple flowcharts:** [PROJECT_FLOW.md](PROJECT_FLOW.md)

---

## How to run (Windows)
1. Install **Python 3.9 or newer** from python.org. **Tick "Add Python to PATH"** during installation.
2. **Double-click `run.bat`.**
   - First time only: it installs the Python packages (needs internet, about 1 minute).
   - Your browser opens automatically at http://127.0.0.1:8000
3. To stop the project, close the black window (or press Ctrl+C).

Mac/Linux: run `bash run.sh`.

> Internet is needed while using the project too: the map tiles (Leaflet + OpenStreetMap / Esri) are loaded from the web.
> The React frontend is already built (`frontend/dist`), so **Node.js is not needed** to run the project.

### Portals
| Page | URL | Who uses it |
|---|---|---|
| Overview | http://127.0.0.1:8000 | Landing page, live network stats |
| Public SOS | http://127.0.0.1:8000/public | Citizens report an emergency and track it |
| Command Center | http://127.0.0.1:8000/coordinator | 1122 dispatchers: live map, dispatch plan, roads, teams, replan log |
| Hospital Dashboard | http://127.0.0.1:8000/hospital | Hospital officers: incoming patients, bed capacity |
| Management Analytics | http://127.0.0.1:8000/management | Charts and KPIs |
| Infrastructure Admin | http://127.0.0.1:8000/admin | Add/edit hospitals, teams and roads |
| API docs | http://127.0.0.1:8000/docs | Every API endpoint (FastAPI / Swagger) |

### Demo logins
These are demo accounts created on first run (see `backend/database.py`). Change them before any real use.

| Portal | Username | Password |
|---|---|---|
| Command Center (coordinator) | `coordinator` | `rescue1122` |
| Command Center + Admin powers | `admin` | `admin123` |
| Hospital Dashboard | pick the hospital | usually first word of its name + `123` (e.g. UOL Teaching Hospital → `uol123`). Exceptions: Lahore General → `lgh123`, Fatima Memorial → `fmh123`, Sir Ganga Ram → `gangaram123`, Govt Hospital Shahdara → `shahdara123` |

Public SOS users just sign up with a name and phone number.

### Security: who can do what
| Action | Anyone | Citizen | Hospital officer | Coordinator | Admin |
|---|:-:|:-:|:-:|:-:|:-:|
| Send an SOS, track it with its Tracking ID | ✅ | ✅ | ✅ | ✅ | ✅ |
| See own SOS reports | | ✅ | | | |
| Update **own** hospital's beds | | | ✅ | ✅ (any) | ✅ (any) |
| Dispatch work: approve/resolve, triage, roads, traffic, teams on/off, add teams | | | | ✅ | ✅ |
| **Reset system, delete hospitals/teams, register hospitals, set hospital passwords** | | | | ❌ | ✅ |

- **Passwords are hashed** (PBKDF2-SHA256 with a random salt per password). Old plain-text passwords are converted automatically on start. Hospital passwords can be *reset* by the admin but never read back.
- **Logins expire after 8 hours** (`SESSION_HOURS` in `backend/main.py`).
- **Wrong-password limit:** after 5 wrong tries for the same account from the same address, that login is locked for 15 minutes (`MAX_FAILED_LOGINS`, `LOCKOUT_MIN`). The same limit applies to wrong Tracking IDs.
- **Private data on tracking:** the public tracking page only works with the secret Tracking ID (not the incident number) and shows the caller as *"Ali K."* / *"0300-•••••67"*. Tracking IDs come from a secure random generator.
- Not done yet (future work): citizen login still has no password/OTP, no limit on how many SOS reports one person can send, and the server accepts requests from any website (CORS `*`).

---

## 3-minute demo script
1. Open **Command Center**, sign in, and click **Load Demo**. Three emergencies are created and dispatched instantly.
2. **Tactical Map**: watch the rescue unit drive the A\* route, then ambulances carry patients to hospital in several trips (`AMB x3 · TRIP 2/5`). Use the **5x** button to speed up.
3. **Dispatch Plan**: every incident shows its priority, the **triage bar** (critical / serious / minor), the assigned team and the hospitals. The **Team Allocation** card at the top compares *Greedy* with *Optimal (Hungarian)* and lets you switch.
4. When the rescue unit reaches the scene, click **Confirm triage** (map panel or Dispatch Plan) and enter the real counts: the bar turns from *Estimated* to *Confirmed on scene ✓* and ambulances/beds are re-planned.
5. Click **Simulate Blockage** (or block a road in **Road Network**): A\* finds a new route and the **Replan Log** explains what changed.
6. **Stations & Fleet**: mark an assigned team unavailable; another team is chosen.
7. **Major Hospitals**: fill up a hospital's beds; patients go elsewhere, or show as *waiting for a bed* until beds free up.
8. **Public SOS**: report a new emergency as a citizen and answer the optional *Injured people* questions; it is auto-dispatched with a *From caller* triage and can be tracked with its tracking ID.

---

## The AI, in simple words
All of the AI is in [`backend/ai.py`](backend/ai.py).

### 1. Incident prioritisation — `priority_score()`
**Score (0-100)** = incident type weight (15-30) + severity × 10 + people affected (max 20 points) + 5 per extra hazard (e.g. *Earthquake + Fire*, max +10).
Example: Flood (20) + severity 5 (50) + 80 people (16) = **86**.
Incidents are handled from highest to lowest score.

### 2. A\* pathfinding — `a_star()`
`f(n) = g(n) + h(n)`
- `g` = road distance × traffic factor (1 = free road, 5 = jammed) from the start.
- `h` = straight-line (haversine) distance to the goal. Traffic factors are never below 1, so `h` never overestimates and **A\* always finds the cheapest route**.
- Blocked roads are removed from the graph, so A\* avoids them automatically.

### 3. Triage — `triage()` (START method)
Every affected person is put into one group, so **nobody is lost**:
| Group | Meaning | What happens |
|---|---|---|
| 🔴 Critical | life-threatening | hospital, urgent |
| 🟡 Serious | needs treatment | hospital |
| 🟢 Minor | walking wounded | treated on scene by the rescue team and released |

Before the rescue team arrives nobody really knows who is hurt, so the numbers improve in 3 stages (`incident_triage()`):

| Stage | Source | Shown as |
|---|---|---|
| 1. SOS sent | **AI estimate** from incident type and severity (severity 1 → ×0.6, 3 → ×1.0, 5 → ×1.4) | *Estimated* — faded, striped bar |
| 2. Caller answered | **Caller answers** on the SOS form: how many unconscious / bleeding badly / trapped (never below half the AI estimate, since one caller can't see everyone) | *From caller* — faded bar |
| 3. Team on scene | **Confirmed** counts the rescue team radios in (dispatcher clicks *Confirm triage*) | *Confirmed on scene ✓* — solid bar |

Example: earthquake, severity 5, 20 people → AI estimate 5 critical, 7 serious, 8 minor → **12 need hospital**.
When the team confirms, say, 1 critical and 2 serious, the plan is rebuilt at once: 9 beds are released for other incidents, fewer ambulances are sent, and the Replan Log records *"3 need hospital (estimated 12) — 9 bed(s) released"*.

### 4. Team allocation — `allocate_teams()` (Hungarian algorithm)
Each team can go to one incident. The cost of sending a team is

`cost = (priority score / 100) × (travel minutes + skill penalty)`

- skill penalty = 0 if the team has every needed skill (Fire → fire, Flood → water, Collapse/Earthquake/Landslide → rescue, Accident/Medical → medical), +30 min per missing skill, +120 min if it has none of them.
- an incident left with no team costs 600 weighted minutes.

Two strategies are computed every time:
- **Greedy (baseline):** highest priority first, each takes its best free team. Simple, but the top incident can "steal" the only team that is close to two incidents.
- **Optimal (default):** the **Hungarian (Kuhn-Munkres) algorithm** finds the assignment with the **lowest total cost over all incidents at once**, in O(n³). Implemented from scratch in `hungarian()`.

The Dispatch Plan shows both totals and how much the optimal one saves. If a team covers only some of the needed skills, a **support unit** with the missing skill is added.

### 5. Hospitals and ambulances — `build_plan()`, `ambulance_trips()`
- The nearest hospital (by A\* route there and back) with enough free beds for all critical + serious patients is chosen. If none has enough, patients are split across several hospitals.
- Beds are reserved in the plan, so two incidents never count the same beds.
- Each ambulance carries **2 patients**; a hospital sends up to **3 ambulances**, which make **repeat trips** if needed. The plan shows ambulances × trips and the time until everyone is delivered.
- If there are not enough free beds anywhere, the rest are shown as **waiting for a bed**. The incident cannot be resolved while anyone is waiting. When hospitals discharge patients (every ~22 s while a page is open), the replanning assigns them automatically.

### 6. Automatic replanning — `compare_plans()` + `replan()` in `backend/main.py`
After every change (road blocked/reopened, traffic changed, team available/unavailable, beds changed, incident approved/resolved, strategy switched) the plan is rebuilt and compared with the old one. Differences are shown as notifications and stored in the **Replan Log**.

**Plan stability (no flip-flopping):** each incident remembers the team, support unit and hospital it was given. On the next replan that unit is treated as **5 minutes cheaper** (`STICKY_MIN` in `backend/ai.py`), so it is only swapped when another one is clearly better (5+ min faster), or when it becomes unavailable or cut off. Small changes no longer bounce a team that is already driving between stations.

**Safe blockages:** *Simulate Blockage* only blocks a road if every active incident can still be reached by a team with each skill it needs (rescue / fire / medical) and by a hospital with free beds. If the last road in for a needed team type is left, it refuses and says why.

### Settings you can change
At the top of `backend/ai.py`: `AMBULANCE_CAPACITY`, `MAX_AMBULANCES_PER_HOSPITAL`, `LOADING_MIN`, `AVERAGE_SPEED_KMH`, the triage percentages (`TRIAGE_BASE`) and the allocation penalties.

---

## Hospital data
**Total beds are published figures**, collected in December 2026. Sources vary in quality and sometimes disagree, so treat them as approximate; the bed strengths quoted from a government report (Dawn, 2022) are preferred over Wikipedia.

**Occupied beds are simulated.** No public live feed of free beds was found, so every hospital starts 92% full. That level is based on Gallup Pakistan's analysis of FY 2023-24 data, which found [occupancy above 90% in Punjab's teaching hospitals](https://gallup.com.pk/post/39145); applying it to private hospitals is our assumption.

| Hospital | Total beds | Source |
|---|---|---|
| UOL Teaching Hospital | 400 | [directory (400+)](https://www.marham.pk/hospitals/lahore/the-university-of-lahore-teaching-hospital/bhubtian-chowk-raiwind-road) |
| Sharif Medical City Hospital | 500 | [directory](https://healthwire.pk/hospitals/lahore/sharif-medical-city-hospital) |
| Bahria International Hospital | 100 | [hospital's Facebook page](https://www.facebook.com/BahriaTownHospitalLhr/) |
| Akhter Saeed Trust Hospital | 300 | [hospital's Facebook page](https://www.facebook.com/AkhtarSaeedTrustHospital/) |
| Evercare Hospital Lahore | 270 | [operator](https://evercaregroup.com/companies/pakistan/) |
| Shaukat Khanum Hospital | 195 | [Wikipedia](https://en.wikipedia.org/wiki/Shaukat_Khanum_Memorial_Cancer_Hospital_and_Research_Centre) |
| Doctors Hospital | 250 | [Wikipedia](https://en.wikipedia.org/wiki/Doctors_Hospital,_Lahore) |
| Farooq Hospital Westwood | 220 | [hospital website](https://farooqhospitals.com/westwood) |
| Jinnah Hospital | 1,500 | [government report via Dawn](https://www.dawn.com/news/1698721) |
| Shaikh Zayed Hospital | 1,030 | [Wikipedia](https://en.wikipedia.org/wiki/Shaikh_Zayed_Hospital,_Lahore) |
| Ittefaq Hospital | 435 | [directory](https://www.marham.pk/hospitals/lahore/ittefaq-hospital-trust/model-town) |
| Hameed Latif Hospital | 250 | [property blog](https://www.graana.com/blog/hospitals-in-lahore/) |
| Lahore General Hospital | 1,600 | [Wikipedia](https://en.wikipedia.org/wiki/Lahore_General_Hospital) |
| Indus Hospital Kahna | 116 | [hospital website](https://indushospital.org.pk/tehsil-headquarter-hospital-kahna-nau-lahore/) |
| Omar Hospital & Cardiac | 110 | [directory](https://www.marham.pk/hospitals/lahore/omar-hospital-cardiac-centre/jail-road) |
| Services Hospital | 1,600 | [government report via Dawn](https://www.dawn.com/news/1698721) |
| Fatima Memorial Hospital | 510 | [Wikipedia](https://en.wikipedia.org/wiki/Fatima_Memorial_Hospital) |
| Sir Ganga Ram Hospital | 954 | [government report via Dawn](https://www.dawn.com/news/1698721) |
| Mayo Hospital | 2,484 | [government report via Dawn](https://www.dawn.com/news/1698721) |
| CMH Lahore | 1,100 | [Wikipedia](https://en.wikipedia.org/wiki/Combined_Military_Hospital_Lahore) |
| National Hospital DHA | 250 | [directory (250+)](https://www.marham.pk/hospitals/lahore/national-hospital/dha-defence) |
| PKLI Hospital DHA Phase 6 | 800 | [Wikipedia (planned capacity)](https://en.wikipedia.org/wiki/Pakistan_Kidney_and_Liver_Institute) |
| Shalimar Hospital | 500 | [Wikipedia](https://en.wikipedia.org/wiki/Shalamar_Hospital) |
| Govt Hospital Shahdara | 203 | [official page (203 working of 300)](https://www.fjmu.edu.pk/govt-teaching-hospital-shahdara/) |

---

## Tests
**149 automated tests.** The AI engine has 132 in [`tests/test_ai.py`](tests/test_ai.py): priority score, A\* (shortest path, blocked roads, traffic, unreachable), triage (everyone counted for every type/severity; estimate vs caller vs confirmed), ambulance trips, the Hungarian algorithm checked against brute force, a case where optimal allocation beats greedy, one-team-per-incident, the bed waiting list, and plan stability (a committed team/hospital is kept for small gains, but replaced when it is much slower or unavailable).

[`tests/test_security.py`](tests/test_security.py) has 17 more, run on a throw-away database: no plain-text passwords, coordinators blocked from admin actions, admins can set but not read hospital passwords, logins expire, the wrong-password lockout, masked caller details on tracking, and the Vercel-safe parts (lockout stored in the database, one bed-turnover round per interval) and the one-time hospital bed upgrade.

```
venv\Scripts\python -m pip install -r requirements-dev.txt
venv\Scripts\python -m pytest
```

---

## Technology stack
| Part | Technology |
|---|---|
| Backend / API | Python, FastAPI, Uvicorn |
| AI engine | Pure Python (A\*, Hungarian algorithm, triage) — no external AI libraries |
| Frontend | React + Vite, Tailwind CSS, Leaflet map, Chart.js |
| Database | **MySQL** if a server is running, otherwise **SQLite** (`rescuemind.db`, created automatically) |

To use MySQL, set `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD` and `MYSQL_DB` (default database `rescuemind_ai`). The schema is in `schema_mysql.sql`, but the tables and demo data are created automatically on first start. Online hosts use an encrypted (SSL, certificate-checked) connection automatically (`MYSQL_SSL=false` turns it off). When `MYSQL_HOST` is set and the database cannot be reached, the app stops with a clear error instead of quietly using SQLite.

---

## Deploy online (Vercel + TiDB Cloud)
Vercel runs the API as serverless functions that sleep between requests, so data must live in an **online MySQL database** (SQLite on Vercel is wiped constantly).

1. **Database:** create a free *Serverless/Starter* cluster on [TiDB Cloud](https://tidbcloud.com) in **Singapore** → *Connect* → *General* → generate a password. Note host, port (4000), user and password.
2. **Vercel:** sign in at [vercel.com](https://vercel.com) with GitHub → *Add New → Project* → import this repository. Leave the build settings as they are (`vercel.json` handles them).
3. **Environment variables** (Project → Settings → Environment Variables): `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DB` = `rescuemind_ai`. Then *Deploy* (or *Redeploy* if you added them afterwards).
4. Open `https://<your-project>.vercel.app/api/health`: it must say `"db_engine":"mysql"`.

How it fits together: `vercel.json` serves the prebuilt website (`frontend/dist`) from Vercel's CDN and sends `/api/...` to [`api/index.py`](api/index.py), which loads the FastAPI app. The function runs in Singapore (`sin1`), next to the database. Bed turnover runs on request instead of in a background loop, and the wrong-password counter is stored in the database, so both work across Vercel's server copies.

To change the frontend you need Node.js: `cd frontend`, `npm install`, `npm run build` (or `npm run dev` while developing).

## Project files
```
run.bat / run.sh        start the project
requirements.txt        fastapi, uvicorn, pymysql, cryptography
requirements-dev.txt    + pytest
schema_mysql.sql        MySQL tables
backend/
  main.py               FastAPI web API, logins, replanning, bed turnover
api/index.py            Vercel entry point (loads backend.main)
vercel.json             Vercel settings: CDN for the website, Python function for /api, region sin1
  ai.py                 priority, A*, triage, Hungarian allocation, hospitals, plan comparison
  database.py           MySQL/SQLite layer + Lahore seed data (roads, 22 stations, 24 hospitals)
frontend/
  src/pages/            one page per portal (CommandCenter, PublicSOS, HospitalCommand, ...)
  src/components/       TacticalMap, TriageBar, AllocationCard, ...
  dist/                 built frontend served by FastAPI
tests/test_ai.py        tests for the AI engine
```

## Common problems
- **"Python was not found"**: install Python and tick *Add Python to PATH*, then run again.
- **Install fails**: check internet and run again; if it still fails, delete the `venv` folder first.
- **Port 8000 already in use**: close other copies of the project window.
- **Map is blank**: no internet connection (map tiles come from the web).
- **Want a fresh start**: click *Reset* in the Command Center, or delete `rescuemind.db`.
