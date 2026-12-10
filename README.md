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

**A bigger map: the campus and the streets around it.** The road graph has **190 junctions and 249 roads (30.6 km)**, three times the campus alone. It covers the campus roads, Kufa Street, and the neighbourhood streets up to 650 m beyond the fence on every side, all from OpenStreetMap. These include the grid of residential streets to the west and south-west, the dual-carriageway road along the west fence, and the streets east and north-east of the campus. The campus gates connect them to the campus roads. Kufa Street junctions are named by their distance from the Main Gate ("Kufa Street, 260 m east"). Neighbourhood junctions are named by their side of the campus and numbered outward ("West neighbourhood junction 23").

**Start in the west.** The drive starts at **West neighbourhood road end 24**, in the grid of streets west of the campus, 2,256 m by road from the CS & Math College. You can drive in through the **West Gate** (1,417 m away), or along Kufa Street to the **Main Gate** (2,253 m), without passing any other gate. The builder picks the start automatically: on the west side of the campus, the point where the four algorithms' routes have the most different lengths, most clearly apart, then the farthest. From there:

- A\* and UCS take the 2,256 m shortest route. A\* expands 78 nodes and UCS 112.
- BFS takes 2,712 m, with the fewest roads.
- DFS takes 5,257 m.

The map data's Kufa Street stops 240 m west of the Main Gate forecourt, so the builder carries its centre line on west to the dual-carriageway road along the west fence. The **Outside the university** group in the start list has the farthest point on each side, both ends of Kufa Street and the Main Gate forecourt.

**Choose your gate.** You can enter the university by the **Main Gate**, the **West Gate** or the **East Gate**, or leave it to the algorithms (**Any gate**). Choose in the dashboard, next to the destination, or in **Route settings**. With a gate chosen, every algorithm plans two legs:

1. From where you are to that gate, on the streets outside the fence, without passing another gate.
2. From the gate through the campus to the destination.

From the west start:

| Gate | A\* and UCS | BFS | DFS |
| --- | --- | --- | --- |
| West Gate | 2,256 m | 2,712 m | 5,257 m |
| Main Gate | 3,881 m | 4,485 m | 5,119 m |
| East Gate | 4,764 m | 5,453 m | 5,736 m |

Once you are inside the university the choice no longer applies. The game's address also accepts `?gate=East+Gate`.

**Drive anywhere.** The car is not held to the roads: you can drive across the sand, cut corners and take shortcuts between streets.
- Buildings, houses, walls, tree trunks, parked cars and the campus fence stay solid. Head-on you stop; grazing a wall you slide along it. Off-road you still enter the university only through a gate.
- Off the road, the navigation panel shows **OFF ROAD**, the nearest junction and how far it is.
- Reaching any junction counts as an arrival, and the dashboard replans from it. Following a road charges its length. A cross-country shortcut charges the distance you actually drove.

**Driving.** Hold **Shift** to boost: the top speed rises from about 80 km/h to about 140 km/h and the car pulls harder. Let go and it eases back to normal speed. Campus cars slow down behind you, but they never stop your car.

**Routes from the start.** The coloured routes on the road, the minimap, the 3D map and the node markers all show the plan made at the start. They stay in place as you drive, so you can compare where each algorithm wanted to go with where you actually go. The cockpit dashboard still recalculates at every junction, and clicking a road on it previews that road. A new destination makes a new plan from where you are, and **R** goes back to the start and its plan.

**Moving around the 3D map.**
- Mouse: drag to move, scroll to zoom toward the cursor, right-drag (or Shift-drag) to turn and tilt.
- Keyboard: WASD or the arrow keys move, **Q** and **E** turn, **+** and **−** zoom.
- The node markers grow when you zoom out and shrink when you zoom in.
- The same controls work in the CS & Math college view.

**Nodes on the road.** Every junction is marked on the ground with a white circle, like a node in the search lab. Each algorithm owns one quarter of the circle: an arc in its colour when its search has reached the node, and a filled wedge when it has expanded it. When the plan is made, the marks light up in the order each algorithm expanded the nodes, so you can watch A\* head straight for the goal while BFS and UCS spread out. In the 3D map view the marks are larger, to read from above. **Guidance off** clears the colours and leaves the outlines.

**Opening shot.** The game opens on the whole Main Gate. The camera starts 55 m above Kufa Street, looking down the palm-lined approach, and cranes down to eye level to frame both white arches, the gatehouses, the flags and the welcome screen. Press **Enter**, **W**, or **Start driving**: the camera rises in an arc and glides to the car at the start, landing behind it on the chase camera, where the coloured routes are easiest to follow. **C** switches to the cockpit. Add `?intro=0` to the game's address to skip the opening shot.

**Every algorithm's route on the road.** All four routes are drawn on the road at once, each in its own colour and lane, the same lanes as in the search lab: A\* green, UCS blue, BFS orange, DFS yellow. Where they share a road you see four parallel lines; where they split, each line goes its own way. The selected algorithm's line is wider and has direction arrows. On Kufa Street the lanes run in the right-hand carriageway, where the car drives, and campus traffic keeps to its carriageway too. The minimap and the 3D map show the same four routes, and the minimap key lists their colours. **Guidance on/off** hides or shows them.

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

The start and destination lists contain these places, plus the start points outside the university. Junctions between them are named after the nearest place ("Science junction", "Main Gate roundabout (south)"). Costs are real road lengths in metres. A typical trip passes several colleges, so the algorithms' choices are visible on the campus streets.

### Search lab: watch the four algorithms search

Press **L**, or the **Search lab** button, to open the search lab. A\*, UCS, BFS and DFS solve the same problem: by default, from the junction your car last reached to your destination, and you can pick any other start and goal. The campus road graph fills the screen, and the four recorded searches replay side by side, one expansion per step.

- **One colour per algorithm, everywhere in the game:** A\* green, UCS blue, BFS orange, DFS yellow. The same colours mark the cockpit dashboard, the exit badges and the route on the map. Colour is never the only cue: each algorithm also has its own quarter of every node, its own lane beside every road and its own dash pattern. The palette was checked for colour-blind separation on the dark screen.
- **Nodes:** every junction and stop is a circle with a visible outline. In its own quarter, an algorithm draws an arc when it **reaches** the node (the node waits in the frontier) and fills a wedge when it **expands** it. A pulsing arc marks the node being expanded now.
- **Explored roads and solutions:** roads an algorithm has examined are thin lines in its colour and dash, and they grow out of the node during its expansion. Once an algorithm finds the goal, its **solution path** appears as a thick solid line with a dark outline.
- **No hiding:** lanes are 3.6 px apart, and all outlines are drawn before any colour, so on a road all four use, all four lines stay visible. Use the checkboxes to hide or show algorithms; the colours never change.
- **Controls:** Play/Pause (Space), step forward and back (→ ←), Restart, Skip to results, and a speed slider. Scroll to zoom, drag to pan, double-click to reset. Hover over a node to see each algorithm's status there and the step at which it was expanded.
- **Comparison dashboard:** for each algorithm, its live progress (the node being expanded, and expansions done out of the total), then **execution time, visited nodes, expanded nodes, path length (roads), total cost**, and whether the route is optimal or how much longer it is. Bars compare each column; the best value has a ✓.

**Same conditions, honest timing.** All four algorithms solve the same environment, start, goal and problem class. The animation replays a record of the real search. `RecordingProblem` notes each `ACTIONS(n)` call (an expansion) and each `RESULT(n, a)` call (a generated successor) without changing the algorithms. Times come from separate runs that record and draw nothing: each algorithm gets one warm-up run, then 25 timed rounds whose order rotates so no algorithm always runs first. Garbage collection is paused while timing, and the median is reported. The animation speed has no effect on the measurements. The cockpit dashboard's times use the same method, with 3 rounds, because they are recalculated at every junction.

- **Visited** is the number of distinct nodes the search reached, including the start.
- **Expanded** is the number of nodes whose roads were explored. The goal is never expanded.

### Third person and walking

The car is always a 3D object in the world: a pearl-white sedan with clear-coat paint, rolling and steering alloy wheels, brake lights and a visible interior. Press **C** for the chase camera, or stop and press **F** to get out. On foot you are a student in the Iraqi university uniform: white shirt, dark trousers and a backpack. You walk or run with knees and elbows animating, and buildings, walls, the fence, trees, parked cars, buses, other students, campus traffic and your own car are solid. The camera slides in front of walls instead of passing through them. The minimap and the navigation panel show where your car is; walk back to the driver's door and press **F** to continue. The route recommendations resume from the last junction the car reached.

### Life on campus

About fifty students walk the campus footpaths around you, in the white-shirt uniform with trousers or long skirts and headscarves. Some carry bags or books, and they pause for passing cars. Campus cars drive the real roads in the right-hand lane, choose turns at junctions, and slow and stop for your car, for you and for each other; bump into one and your car stops. University buses wait at the three bus stations. All of it is simulated only near you and respawns as you move, so it stays light.

### Realism and performance

The afternoon sun stands high in the south-west, as it does at 32° N, over a dusty desert sky that fades into the haze. AgX tone mapping keeps the colours of sand, brick and sky natural. Facades have generated normal maps, and every world-space brick surface is bump-mapped in the shader, so low sun picks out recessed mortar, window reveals and proud sills. Walls show dust and rain streaks, and buildings stand on stone plinths with soft contact shadows. Roads are worn asphalt with patches, cracks and oil stains; the ground is sand with drifts, pebbles and wind ripples. Trees, palms and scrub are drawn in spatial chunks that fade out beyond the haze. Glass and car paint reflect a desert environment. To keep this light, scenery is split into spatial chunks that are culled when out of view, trees and palms are single merged meshes, the haze limits the draw distance, and the resolution is capped on Retina screens.

**Every arrival updates the decision screen**, including detours and revisits. The road panel lists all neighboring junctions, road costs, directions relative to your steering, and badges identifying which algorithms recommend each road. You can ignore every recommendation and drive any exit, including the road you came from. Arrival at the destination does not stop the car or close its exits.

Clicking a road compares all four algorithms **after taking that first road**. The preview cost includes the first road plus the algorithm's route from the next junction. A return through the current junction is allowed and appears explicitly in the full route. Search time and expanded nodes describe that search from the next junction. Previews clear automatically at the next junction so its fresh recommendations are visible. Changing the dashboard destination preserves your car and trip.

The dashboard shows the **next stop, remaining route cost, number of roads (hops), expanded nodes, search time, and complete selected route**. Search time measures one Python search in milliseconds and will vary. Expanded nodes excludes the goal. A\* and UCS minimize road length, BFS minimizes hops, and DFS reports its first depth-first route. Results are calculated **from the last reached junction**. The original CLI/classic agent still executes an offline plan over the AIMA Romania map, while the interactive game replans after each junction.

## The University of Kufa campus (real scale)

The campus is the university's fenced main campus in Najaf, built at **1 unit = 1 metre** (about 1.5 × 2.9 km inside the fence):

- **Fence and gates.** The perimeter follows the university's OpenStreetMap boundary: brick piers with iron railings, broken only at gates. The **Main Gate** is modelled from a 2020 aerial photograph. It has the tall white double pointed arch over the road, sand-brick gatehouses with arched pedestrian doors, guard kiosks, flagpoles and a roof screen. A forecourt with car parks leads out to Kufa Street. The West, East and South gates have brick gate piers, an open sliding gate and a guard booth; the North Service Gate is locked.
- **Buildings.** 140 campus buildings come from OpenStreetMap footprints, with their names in Arabic and English where mapped. Each has its storeys, parapets, rooftop water tanks and AC units, and an entrance with a bilingual sign on the facade facing a road. Every roof has the colour measured on satellite imagery. About 650 houses of the surrounding neighbourhoods frame the campus.
- **A group of two: Mohammad and Hadi.** You play **Mohammad Abbas Shareef** or **Hadi Salah Hadi**. The one you play drives, and the other rides in the passenger seat. Press **F** and you both get out, one on each side of the car. On foot your friend walks beside you, keeps your pace, runs to catch up and finds his way around walls. Name tags show who is who: yours is mint and says "(you)". Press **Q**, or the **Play as …** button, to switch to the other student, and the one you leave follows you. When you get back in, the student you play takes the wheel.
- **Your teacher at CS & Math.** A teacher in black, with a blue patterned headscarf and glasses, waits at the main entrance of the College of Computer Science & Mathematics. Drive there, press **F** to get out and walk up to her together. She turns to you, holds out your group's marked paper with both your names and hands it over: **30/30, A++**.
- **Colleges from photographs.** Each photographed college has its own facade, storeys, entrance and sign colours:
  - **Arts:** a yellow-brick ground floor with round arched windows in cream surrounds, a white upper floor, white crenellations, a roof dome and a dark sign.
  - **Pharmacy:** two brick towers with small windows flank a white panel with a tall pointed-arch window, and the wings have arched windows.
  - **Medicine:** white render, wide dark-framed windows between brick piers, a columned porch and a blue sign.
  - **Nursing:** white render with tall pointed-arch arcades and a brown sign.
  - **Jurisprudence:** a fortress of ochre brick with round corner towers, crenellations and three nested white pointed arches at the entrance.
  - **Science:** paired tall arched windows in white frames, a row of round windows under a deep overhanging roof.
  - **Languages and the Engineering Deanship:** white pointed-arch panels rising through two floors between brick piers.
  - **Presidency:** a fountain-side bowed portico, arched blue windows, a glass dome and flags. The Engineering Deanship also carries a blue glass dome.
- **College of Computer Science & Mathematics.** OpenStreetMap only marks a point, so the building was rebuilt from 0.13 m-per-pixel satellite imagery and 2026 photographs (Google Maps, the faculty gallery). A 76 m circular **ring**, 4 m deep and about 12 m high, threads **four radial two-storey arms**; each arm has an inner block in the courtyard and a wider wing outside. The ring has three layers:
  - **Ground floor:** square yellow-brick piers with pale infill panels, windows and doors.
  - **Band:** a cream band between the floors.
  - **Upper floor and top:** an open, roofed **gallery of tall pointed arches** with cream trim and white pointed-arch balustrades on both faces, then a deep parapet with a row of rectangular recesses and a rounded coping.

  The **main entrance** is a passage through the ring on the west-south-west side, as photographed. It has a cream lintel, the light-blue bilingual faculty sign with the university seal, a coffered ceiling, and the Iraqi flag standing in the arch above. Three more passages lead into the courtyard; one carries the yellow sign. The wings have tall pointed-arch windows below, rectangular windows above, and roof light-wells. The courtyard is paved, with brick-edged garden beds, trees, a fountain plaza and benches. The paved approach has low yellow-brick planter edges and the double-globe lamp posts seen in the photos. Outside are the small roundabout garden and the garden of concrete sun umbrellas to the east.
- **College of Engineering.** The CS & Math college's twin, 117 m to the south, with its own signage.
- **Roads and landscape.** The driving graph has 190 named junctions and stops over 30.6 km of curved roads: the campus network (60 junctions), Kufa Street and the surrounding neighbourhood streets. Roads have kerbs, paved sidewalks, centre and edge lines, and zebra crossings with yellow-and-black speed bumps at every college stop.
- **Checked against satellite imagery.** Every part of the campus was compared with 0.25–0.5 m imagery:
  - Buildings OSM has only as multipolygon relations now use their exact footprints: the College of Arts' cross plan, the College of Languages and the Central Library.
  - About 45 buildings OSM lacks were traced: the 14 prefab halls and car park north of the Presidency, sheds and car-park canopies, a large hall near the Engineering college, and the new colleges in the north cluster.
  - The red-paved plaza around the College of Medicine and the Presidency's circular forecourt are paved.
  - About 9,000 trees stand where the imagery shows tree canopy (groves, orchards in rows, garden trees), alongside the palm-lined avenues and date-palm groves.

See [sources, attribution, and measurements](driving/assets/SOURCES.md). To rebuild the campus data from the stored OpenStreetMap extract, run `python3 tools/build_kufa_campus.py`.

## Validation

```bash
python3 -m unittest discover -s tests -v
node --test tests/*.test.mjs
```

Python tests check every map (the campus, plus the Romania and grid maps used by the CLI and classic modes) and all start–destination pairs against an independent shortest-path calculation. They also cover A\* admissibility on the campus, all exit previews, detours and revisits, API errors, and static assets. Node.js tests cover acceleration, braking, reversing, steering, road boundaries, curved roads, every exit at a junction, arrival in either lane, trip costs, and reset. On the campus, an autopilot drives **every campus road in both directions** and the full Main Gate → CS & Math College route. They also cover walking, running and collisions (sliding along walls, no tunnelling, resolving out of footprints), the camera's wall check, getting out of and back into the car, campus cars staying in their lane and stopping for you, and students keeping to the footpaths. The search lab tests check that recording never changes a search (same paths, same expansions in the same order as the existing trace), that every metric agrees with an independent shortest-path calculation and with the cockpit dashboard, that timing only runs plain unrecorded problems in rotating order, and that replaying a recording in the browser gives exactly the server's visited and expanded counts. Node.js is only needed for the JavaScript tests.

## Implementation

- `driving_server.py`: local HTTP server and comparison API using `agent.py`, the search lab API (`/api/search`: `RecordingProblem` and `benchmark`), and the pywebview app window.
- `requirements.txt`: the optional app-window dependency (pywebview).
- `driving/`: 3D scene (`scene.mjs`), game loop and HUD (`game.mjs`), the search lab (`search-lab.mjs`) and the algorithms' shared colours, lanes and replay (`algorithms.mjs`), road-constrained driving model (`physics.mjs`), walking and collisions (`walker.mjs`), the 3D car and student (`actors.mjs`), students, traffic and buses (`campus-life.mjs`), and the campus (`kufa-campus.mjs`, `kufa-landmarks.mjs`, `campus-materials.mjs`, `campus-geometry.mjs`, `assets/kufa-campus.json`), plus bundled Three.js.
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
