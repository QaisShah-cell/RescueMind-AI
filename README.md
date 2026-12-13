# RescueMind AI
Intelligent Disaster Response Decision Support System (AI course project)

## How to run (Windows)
1. Install **Python 3.9 or newer** from python.org. **Tick "Add Python to PATH"** during installation.
2. Unzip this folder.
3. **Double-click `run.bat`.**
   - First time only: it installs 2 small packages (needs internet, about 1 minute).
   - Your browser opens automatically at http://127.0.0.1:8000
4. To stop the project, close the black window.

Mac/Linux: run `bash run.sh`.

> Internet is needed while using the project too, because the map (Leaflet + OpenStreetMap) and the styling (Tailwind CSS) are loaded from the web.

## 2-minute demo script
1. Go to **Coordinator Dashboard** and click **Load demo reports** (3 approved, 2 pending).
2. **Response Plan** tab: incidents are ranked by priority score. Each shows the recommended team, A* route, and hospital. Click *Show on map* to see the blue (team) and green (hospital) routes.
3. **Reports** tab: approve the 2 pending reports - the plan updates.
4. **Roads** tab: block a road that is on a route (or click *Simulate road blockage*). A* finds a new route; the **Replan Log** explains what changed.
5. **Teams** tab: click *Mark unavailable* on a team that is assigned - another team is recommended.
6. **Hospitals** tab: set occupied beds equal to total beds - another hospital is recommended.
7. **Report Emergency** page: send a new report as a "public user", then approve it on the dashboard.

## How each slide is implemented
| Slide | Feature | Where |
|---|---|---|
| 4 | Emergency Reporting System | `frontend/` (Report page + Reports tab), `/api/reports` in `backend/main.py` |
| 5 | Incident Prioritization | `priority_score()` in `backend/ai.py` |
| 6 | Rescue Team Allocation | `build_plan()` in `backend/ai.py` |
| 7 | A* Pathfinding | `a_star()` in `backend/ai.py` |
| 8 | Hospital Management | `build_plan()` + Hospitals tab |
| 9 | Automatic Replanning | `compare_plans()` in `backend/ai.py` + `replan()` in `backend/main.py` |
| 10 | Technology stack | see below |

### The AI in simple words
- **Priority score (0-100)** = incident type weight (10-30) + severity x 10 + people affected (max 20 points).
  Example: Flood (20) + severity 5 (50) + 80 people (16) = 86.
- **Team allocation**: incidents are handled from highest to lowest priority. For each one, the system looks at all free teams that have the needed skill (Fire -> fire, Flood -> water, Collapse/Earthquake/Landslide -> rescue, Accident/Medical -> medical) and picks the one with the cheapest A* route. A team is used for only one incident. If no skilled team is free, the nearest free team is suggested.
- **A\* search**: `f(n) = g(n) + h(n)`. `g` = road distance x traffic factor from the start; `h` = straight-line distance to the goal. Blocked roads are removed from the graph, so A* automatically avoids them.
- **Hospitals**: about 30% of affected people are assumed to need a bed. The nearest hospital (by A* route) with enough free beds is chosen; beds are reserved in the plan so two incidents do not use the same beds.
- **Automatic replanning**: after every change (road blocked/reopened, team available/unavailable, hospital beds changed, incident approved/resolved) the plan is rebuilt and compared with the old plan. Differences are shown as notifications and stored in the Replan Log.

## Technology stack (and small differences from the slides)
| Slide says | This project uses | Why |
|---|---|---|
| Python + FastAPI | Python + FastAPI | same |
| Leaflet map | Leaflet map | same |
| Tailwind CSS | Tailwind CSS | same |
| React | Plain HTML + JavaScript | React needs Node.js and a build step; plain JS keeps "double-click and run" simple |
| MySQL | SQLite (file `rescuemind.db`) | SQLite needs no installation; the tables and SQL are the same style. You can say "SQLite is used for easy deployment; MySQL can replace it." |

If your teacher requires React or MySQL exactly, tell me and I can convert it.

## Project files
```
run.bat              <- double-click this
requirements.txt     (fastapi, uvicorn)
backend/
  main.py            web API (FastAPI) + replanning
  ai.py              priority, A*, team and hospital allocation, plan comparison
  database.py        SQLite tables + sample data (Lahore map, teams, hospitals)
frontend/
  index.html         pages (Tailwind + Leaflet)
  app.js             dashboard logic
rescuemind.db        created automatically on first run
```

## Common problems
- **"Python was not found"**: install Python and tick *Add Python to PATH*, then run again.
- **Install fails**: check internet and run again; if it still fails, delete the `venv` folder first.
- **Port 8000 already in use**: close other copies of the project window.
- **Map is blank**: no internet connection (map tiles come from OpenStreetMap).
- **Want a fresh start**: click *Reset everything* on the dashboard, or delete `rescuemind.db`.
