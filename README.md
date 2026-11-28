# Route Lab — Drive the University of Kufa

Drive between the **colleges of the University of Kufa** at real scale, from behind the wheel, from a chase camera, or on foot. The car's screen compares **A\*, UCS, BFS, and DFS** at every junction using the project's Python algorithms. The places are the colleges, the Presidency, the Central Library, the dormitories and the campus gates, not cities.

## Start the driving game

Install the optional app-window dependency once, then run the game from this directory:

```bash
python3 -m pip install --user -r requirements.txt
```

```bash
python3 main.py
```

The game opens in **its own app window** (pywebview: the system WebKit on macOS, WebView2 on Windows). It does not open as a browser tab. Close the window to quit; the local server stops with it. If pywebview is not installed, the game opens in your browser instead and the terminal says how to install it. Requires Python 3.9+ and WebGL 2. Everything else uses only the Python standard library. No network connection is needed at runtime: Three.js 0.170.0 and its MIT license are included in `driving/vendor/`.

```bash
python3 main.py --start "Main Gate" --goal "Science College" --algo BFS
python3 main.py --browser                  # Same game in a browser tab instead of the app window
python3 main.py --no-browser --port 8765   # Server only; open the printed URL yourself
python3 main.py --classic  # Original Tkinter map and pseudocode view (AIMA Romania map)
python3 main.py --cli      # Original terminal demonstration (add --env kufa for the campus)
```

If the preferred port is busy, the server selects an available local port and prints its URL. It listens only on `127.0.0.1`.

| Control | Action |
| --- | --- |
| **W** / Up | Accelerate (driving) · walk forward (on foot) |
| **S** / Down | Brake, then reverse · walk back |
| **A / D** / Left / Right | Steer; low-speed steering assist helps with junctions · on foot, A/D side-step and ←/→ turn the camera |
| **Space** | Brake |
| **F** (or **E**) / **Exit car** button | Step out beside the driver's door; walk back to the door and press F again to drive |
| **C** / **Chase camera** button | Switch between the cockpit and a third-person chase camera |
| **Shift** | Run (on foot) |
| **Drag / scroll** in third person | Look around the car or the character / zoom the camera |
| **Esc** | Pause / resume |
| **R** | Reset to the selected start (and back into the car) |
| **Route settings** | Choose the start and destination: colleges, university places, gates |
| **A\*, UCS, BFS, DFS** on the dashboard | Choose the route drawn on the road and minimap |
| **Road buttons** on the dashboard | Preview taking any exit; this never steers the car |
| **All routes** | Return from a road preview to each algorithm's recommendation |
| **Destination dropdown** on the dashboard | Replan toward another college without resetting your car or trip |
| **Guidance on / off** | Show or hide the suggested route; all roads stay open |
| **3D map** | Orbit and zoom around the whole campus, with the places labelled |
| **CS & Math college** | Orbit the College of Computer Science & Mathematics |
| **Return to driving** / **Esc** in an inspection view | Restore your view at your existing position |

Touch devices also have on-screen driving buttons. Switching windows automatically pauses the game. Slow down before junctions and turn toward the next stop. You can take any connected road; reaching a new junction recalculates all four algorithms. Road boundaries prevent shortcuts.

### Colleges as stops

Every college and landmark has a stop on the road in front of its entrance:

- **Colleges:** Computer Science & Math, Engineering, Science, Pharmacy, Dentistry, Nursing, Medicine, Arts, Languages and Jurisprudence.
- **University places:** the Presidency, the Central Library, Postgraduate Studies, the Engineering Deanship, the Science Halls, the Dentistry Clinics, the Guest House, the Student Dormitories, the University Restaurant and the Sports Stadium.
- **Gates:** the Main, West, East and South gates.

The start and destination lists contain only these places. Junctions between them are named after the nearest place ("Science junction", "Main Gate roundabout (south)"). Costs are real road lengths in metres. A typical trip passes several colleges, so the algorithms' choices are visible on the campus streets.

### Third person and walking

The car is always a 3D object in the world: a pearl-white sedan with clear-coat paint, rolling and steering alloy wheels, brake lights and a visible interior. Press **C** for the chase camera, or stop and press **F** to get out. On foot you are a student in the Iraqi university uniform: white shirt, dark trousers and a backpack. You walk or run with knees and elbows animating, and buildings, walls, the fence, trees, parked cars, buses, other students, campus traffic and your own car are solid. The camera slides in front of walls instead of passing through them. The minimap and the navigation panel show where your car is; walk back to the driver's door and press **F** to continue. The route recommendations resume from the last junction the car reached.

### Life on campus

About fifty students walk the campus footpaths around you, in the white-shirt uniform with trousers or long skirts and headscarves. Some carry bags or books, and they pause for passing cars. Campus cars drive the real roads in the right-hand lane, choose turns at junctions, and slow and stop for your car, for you and for each other; bump into one and your car stops. University buses wait at the three bus stations. All of it is simulated only near you and respawns as you move, so it stays light.

### Realism and performance

The afternoon sun stands high in the south-west, as it does at 32° N, over a dusty desert sky that fades into the haze. AgX tone mapping keeps the colours of sand, brick and sky natural. Facades have generated normal maps, so low sun picks out recessed mortar, window reveals and proud sills. Walls show dust and rain streaks, and buildings stand on stone plinths with soft contact shadows. Roads are worn asphalt with patches, cracks and oil stains; the ground is sand with drifts, pebbles and wind ripples. Glass and car paint reflect a desert environment. To keep this light, scenery is split into spatial chunks that are culled when out of view, trees and palms are single merged meshes, the haze limits the draw distance, and the resolution is capped on Retina screens.

**Every arrival updates the decision screen**, including detours and revisits. The road panel lists all neighboring junctions, road costs, directions relative to your steering, and badges identifying which algorithms recommend each road. You can ignore every recommendation and drive any exit, including the road you came from. Arrival at the destination does not stop the car or close its exits.

Clicking a road compares all four algorithms **after taking that first road**. The preview cost includes the first road plus the algorithm's route from the next junction. A return through the current junction is allowed and appears explicitly in the full route. Search time and expanded nodes describe that search from the next junction. Previews clear automatically at the next junction so its fresh recommendations are visible. Changing the dashboard destination preserves your car and trip.

The dashboard shows the **next stop, remaining route cost, number of roads (hops), expanded nodes, search time, and complete selected route**. Search time measures one Python search in milliseconds and will vary. Expanded nodes excludes the goal. A\* and UCS minimize road length, BFS minimizes hops, and DFS reports its first depth-first route. Results are calculated **from the last reached junction**. The original CLI/classic agent still executes an offline plan over the AIMA Romania map, while the interactive game replans after each junction.

## The University of Kufa campus (real scale)

The campus is the university's fenced main campus in Najaf, built at **1 unit = 1 metre** (about 1.5 × 2.9 km inside the fence):

- **Fence and gates.** The perimeter follows the university's OpenStreetMap boundary: brick piers with iron railings, broken only at gates. The **Main Gate** is modelled from a 2020 aerial photograph. It has the tall white double pointed arch over the road, sand-brick gatehouses with arched pedestrian doors, guard kiosks, flagpoles and a roof screen. A forecourt with car parks leads out to Kufa Street. The West, East and South gates have brick gate piers, an open sliding gate and a guard booth; the North Service Gate is locked.
- **Buildings.** 140 campus buildings come from OpenStreetMap footprints, with their names in Arabic and English where mapped. Each has its storeys, Kufa yellow-brick or cream-stone facades, parapets, rooftop water tanks and AC units, and an entrance with a bilingual sign on the facade facing a road. The **Presidency** has its fountain-side bowed portico, arched blue windows, glass dome and flags. The **Engineering Deanship** carries its blue glass dome. About 650 houses of the surrounding neighbourhoods frame the campus.
- **College of Computer Science & Mathematics.** OpenStreetMap only marks a point, so the building was measured from satellite imagery. A 76 m circular, two-storey **ring arcade** (pointed arches below, a windowed corridor above) threads **four radial arms**. Each arm has an inner block in the courtyard and a wider three-storey wing outside the ring. A passage through each wing has a **segmental brick arch** and the **coffered, rosette ceiling** seen in the college's photos. The main entrance faces the western road and car park. It carries the college banner (red Arabic name, blue English band, *Est. 2008*) between the university seals, the white **pointed-arch roof railing**, flags and a stone name monument. Yellow brick pilasters frame every window bay. The courtyard has a central fountain plaza, ring and radial paths, lawns, trees and benches. Outside are the small roundabout garden and the garden of concrete sun umbrellas to the east.
- **College of Engineering.** The CS & Math college's twin, 117 m to the south, with its own signage.
- **Roads and landscape.** The driving graph is the campus road network: 59 named junctions and stops over 10.5 km of curved roads, plus a stretch of Kufa Street. Palm-lined avenues, date-palm groves, gardens, sports grounds, car parks with parked cars, footpaths, street lamps and desert scrub fill the campus.

See [sources, attribution, and measurements](driving/assets/SOURCES.md). To rebuild the campus data from the stored OpenStreetMap extract, run `python3 tools/build_kufa_campus.py`.

## Validation

```bash
python3 -m unittest discover -s tests -v
node --test tests/*.test.mjs
```

Python tests check every map (the campus, plus the Romania and grid maps used by the CLI and classic modes) and all start–destination pairs against an independent shortest-path calculation. They also cover A\* admissibility on the campus, all exit previews, detours and revisits, API errors, and static assets. Node.js tests cover acceleration, braking, reversing, steering, road boundaries, curved roads, every exit at a junction, arrival in either lane, trip costs, and reset. On the campus, an autopilot drives **every campus road in both directions** and the full Main Gate → CS & Math College route. They also cover walking, running and collisions (sliding along walls, no tunnelling, resolving out of footprints), the camera's wall check, getting out of and back into the car, campus cars staying in their lane and stopping for you, and students keeping to the footpaths. Node.js is only needed for the JavaScript tests.

## Implementation

- `driving_server.py`: local HTTP server and comparison API using `agent.py`, and the pywebview app window.
- `requirements.txt`: the optional app-window dependency (pywebview).
- `driving/`: 3D scene (`scene.mjs`), game loop and HUD (`game.mjs`), road-constrained driving model (`physics.mjs`), walking and collisions (`walker.mjs`), the 3D car and student (`actors.mjs`), students, traffic and buses (`campus-life.mjs`), and the campus (`kufa-campus.mjs`, `kufa-landmarks.mjs`, `campus-materials.mjs`, `campus-geometry.mjs`, `assets/kufa-campus.json`), plus bundled Three.js.
- `tools/build_kufa_campus.py`: builds the campus data from `references/campus` (OpenStreetMap extract and satellite measurements).
- `tests/`: algorithm/API, driving, walking and campus regression checks.

The original teaching visualization and lecture notes follow.

This project implements the **Simple Problem-Solving Agent** from **Russell & Norvig (*Artificial Intelligence: A Modern Approach*, Chapter 3, Slide 19)** with an interactive **Map & Pseudocode Step-by-Step Visualizer**.

---

## 1. Lecture Slide Pseudocode & Mapping to Python Code

```text
function SIMPLE-PROBLEM-SOLVING-AGENT(percept) returns an action
  static: seq, an action sequence, initially empty
          state, some description of the current world state
          goal, a goal, initially null
          problem, a problem formulation

  state <- UPDATE-STATE(state, percept)
  if seq is empty then
    goal <- FORMULATE-GOAL(state)
    problem <- FORMULATE-PROBLEM(state, goal)
    seq <- SEARCH(problem)
  action <- FIRST(seq)
  seq <- REST(seq)
  return action

Note: this is offline problem solving; solution executed "eyes closed."
```

### Handwritten Lecture Notes Included in the Model:
- **عندما ينشأ سؤال لا يغير الـ state / نفرض الأحداث محددة**: The environment is **static** and **deterministic** (`MapEnvironment` in `environment.py`).
- **نبني نموذجاً / نكتب نموذج منه بالبايثون**: Formalized in `Problem` and `SimpleProblemSolvingAgent` in `agent.py`.
- **Offline Problem Solving ("Eyes Closed")**:
  - In **Cycle 1** (`seq` is empty `[]`), the agent executes `FORMULATE-GOAL`, `FORMULATE-PROBLEM`, and `SEARCH(problem)` to compute the full action sequence `seq`.
  - In **Cycles 2..N** (`seq` is NOT empty), the agent skips the `if seq is empty` block and directly executes `action <- FIRST(seq)` and `seq <- REST(seq)` while moving step-by-step across the map until reaching the goal.

---

## 2. Project Structure

| File | Description |
| :--- | :--- |
| `main.py` | Main entry point — launches the 3D game by default; `--classic` opens the original teaching GUI and `--cli` prints the terminal trace. |
| `agent.py` | Exact implementation of `SimpleProblemSolvingAgent`, `Problem`, and search algorithms (`A*`, `UCS`, `BFS`, `DFS`). |
| `environment.py` | World environments: **Romania Road Map (AIMA Ch. 3)** and **2D Grid Maze World**. |
| `visualizer_gui.py` | Interactive `tkinter` GUI that highlights each line of the slide's pseudocode, inspects static variables (`seq`, `state`, `goal`, `problem`, `action`), animates search expansion, and moves the agent along the map. |

---

## 3. How to Run

### Option A: Launch Original Interactive GUI + Terminal Trace
```bash
python3 main.py --classic
```

### Option B: Run Terminal Trace Only (CLI Mode)
```bash
python3 main.py --cli
python3 main.py --cli --algo BFS --start Arad --goal Bucharest
python3 main.py --cli --env grid --start "(0,0)" --goal "(5,7)"
```

---

## 4. Interactive GUI Controls

- **Map Environment**: Switch between **Romania Road Map (AIMA Ch. 3)** and **2D Grid Maze World**.
- **SEARCH Algorithm**: Switch between **A\***, **UCS (Uniform Cost Search)**, **BFS (Breadth-First Search)**, and **DFS (Depth-First Search)**.
- **Start / Goal Selection**: Choose from the dropdowns or **Left-Click** any node on the map to set `Start` and **Right-Click** any node to set `Goal`.
- **▶ Next Step (Line)**: Steps line-by-line through the slide's pseudocode (`UPDATE-STATE` $\rightarrow$ `if seq is empty` $\rightarrow$ `FORMULATE-GOAL` $\rightarrow$ `FORMULATE-PROBLEM` $\rightarrow$ `SEARCH` $\rightarrow$ `FIRST(seq)` $\rightarrow$ `REST(seq)` $\rightarrow$ `return action`).
- **⏭ Next Action (Move)**: Jumps directly to the next action execution and smoothly animates the agent moving across the map.
- **⏵ Auto Play / ⏸ Pause**: Automatically steps through the entire problem-solving lifecycle with adjustable speed.
