"""Local 3D driving visualizer; serves the existing Python search algorithms."""

from dataclasses import dataclass, field
import gc
import json
from functools import partial
import statistics
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import threading
from time import perf_counter
from urllib.parse import parse_qs, urlencode, urlsplit
import webbrowser

from agent import Problem, SimpleProblemSolvingAgent
from environment import MapEnvironment, create_grid_environment, create_kufa_environment, create_romania_environment, load_kufa_campus

ASSETS = Path(__file__).parent / "driving"
ALGORITHMS = ("A*", "UCS", "BFS", "DFS")
# Gates you can choose to enter the university by (campus map only).
ENTRY_GATES = ("Main Gate", "West Gate", "East Gate")


def get_environment(name):
    if name == "romania":
        return create_romania_environment()
    if name == "grid":
        return create_grid_environment()
    if name == "kufa":
        return create_kufa_environment()
    raise ValueError("Unknown environment. Choose romania, grid, or kufa.")


def world_data(name):
    env = get_environment(name)
    data = {
        "id": name, "name": env.name, "nodes": env.nodes, "edges": env.edges,
        "start": env.default_start, "goal": env.default_goal,
        "unit": {"romania": "km", "kufa": "m"}.get(name, "steps"),
    }
    if name == "kufa":
        campus = load_kufa_campus()
        # Real-scale geometry: curved roads, their widths, and the world span in metres.
        data.update({
            "size": campus["size"], "junctionRadius": campus["junctionRadius"], "places": campus["places"],
            "roads": [{"a": r["a"], "b": r["b"], "halfWidth": r["halfWidth"], "points": r["points"]}
                      for r in campus["graph"]["roads"]],
        })
    return data


def _inside(point, polygon):
    x, y = point
    inside = False
    for i in range(len(polygon)):
        (xi, yi), (xj, yj) = polygon[i], polygon[i - 1]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            inside = not inside
    return inside


def campus_sides(env):
    """Campus nodes (inside the fence), outside nodes, and the gates on the fence."""
    data = load_kufa_campus()
    size, fence = data["size"], data["fence"]
    gates = {n for n in env.nodes if n.endswith("Gate")}
    inside = {n for n, (x, y) in env.nodes.items() if n not in gates and _inside(((x - .5) * size, (y - .5) * size), fence)}
    return inside, set(env.nodes) - inside - gates, gates


def sub_environment(env, keep):
    """The same map, restricted to the nodes in `keep` (and the roads between them)."""
    nodes = {n: env.nodes[n] for n in keep}
    edges = {n: {m: c for m, c in env.edges[n].items() if m in keep} for n in keep}
    return MapEnvironment(env.name, nodes, edges, env.default_start, env.default_goal)


def chain(first, second, via):
    """Join two legs (start → via, via → goal) per algorithm."""
    joined = []
    for a, b in zip(first, second):
        found = a["found"] and b["found"]
        path = a["path"] + b["path"][1:] if found else []
        entry = {
            "algorithm": a["algorithm"], "path": path, "cost": a["cost"] + b["cost"] if found else None,
            "hops": max(0, len(path) - 1), "expanded": a["expanded"] + b["expanded"],
            "milliseconds": round(a["milliseconds"] + b["milliseconds"], 3),
            "next": path[1] if len(path) > 1 else None, "found": found, "via": via,
        }
        if "expandedNodes" in a:
            entry["expandedNodes"] = a["expandedNodes"] + b["expandedNodes"]
            entry["reachedNodes"] = list(dict.fromkeys(a["reachedNodes"] + b["reachedNodes"]))
        joined.append(entry)
    return joined


def routed_results(env, start, goal, via=None, record=False):
    """
    The four algorithms from start to goal. With `via` (a gate), each one plans
    two legs: to that gate on the streets outside the fence (no other gate, no
    shortcut through campus), then from the gate through the campus to the goal.
    """
    if not via:
        return search_results(env, start, goal, record)
    inside, outside, gates = campus_sides(env)
    if start == via:
        return search_results(sub_environment(env, inside | {via}) if goal in inside else env, start, goal, record)
    if start not in outside:
        return search_results(env, start, goal, record)       # already inside: the gate choice is over
    first = search_results(sub_environment(env, outside | {via}), start, via, record)
    second = search_results(sub_environment(env, inside | {via}) if goal in inside else env, via, goal, record)
    return chain(first, second, via)


def compare_routes(name, start, goal, via=None):
    env = get_environment(name)
    if start not in env.nodes or goal not in env.nodes:
        raise ValueError("Start and destination must be locations on this map.")
    if via and (name != "kufa" or via not in ENTRY_GATES or via not in env.nodes):
        raise ValueError(f"Choose a gate to enter by: {', '.join(ENTRY_GATES)}.")
    results = routed_results(env, start, goal, via, record=True)
    options = []
    for neighbor, road_cost in env.edges[start].items():
        # A preview commits only the first road. From its endpoint each algorithm
        # replans normally, including a return through the current city if needed.
        via_results = routed_results(env, neighbor, goal, via)
        for result in via_results:
            result["path"] = [start] + result["path"] if result["found"] else []
            result["cost"] = road_cost + result["cost"] if result["found"] else None
            result["hops"] += 1 if result["found"] else 0
            result["next"] = neighbor if result["found"] else None
        options.append({
            "city": neighbor, "road_cost": road_cost,
            "recommended_by": [r["algorithm"] for r in results if r["next"] == neighbor],
            "results": via_results,
        })
    return {"start": start, "goal": goal, "via": via, "results": results, "options": options}


@dataclass
class RecordingProblem(Problem):
    """
    The same problem, observed. The algorithms call ACTIONS(n) exactly when they
    expand n and RESULT(n, a) for every successor they generate, so recording
    those two calls captures the real search process without touching the
    algorithms. Recorded runs are never timed.
    """
    events: list = field(default_factory=list)

    def actions(self, state):
        self.events.append(["expand", state])
        return super().actions(state)

    def result(self, state, action):
        child = super().result(state, action)
        self.events.append(["reach", state, child])
        return child


def benchmark(env, start, goal, rounds=5):
    """
    Median search time in milliseconds per algorithm under identical conditions:
    the same environment, start, goal and plain Problem; one warm-up run each;
    garbage collection paused; and rounds that rotate the order so no algorithm
    always runs first. Nothing is recorded or drawn while timing.
    """
    agents = {algorithm: SimpleProblemSolvingAgent(env, goal, algorithm) for algorithm in ALGORITHMS}
    problem = Problem(start, goal, env)
    for agent in agents.values():
        agent.SEARCH(problem)
    samples = {algorithm: [] for algorithm in ALGORITHMS}
    collecting = gc.isenabled()
    gc.disable()
    try:
        for round_index in range(rounds):
            shift = round_index % len(ALGORITHMS)
            for algorithm in ALGORITHMS[shift:] + ALGORITHMS[:shift]:
                before = perf_counter()
                agents[algorithm].SEARCH(problem)
                samples[algorithm].append(perf_counter() - before)
    finally:
        if collecting:
            gc.enable()
    return {algorithm: statistics.median(values) * 1000 for algorithm, values in samples.items()}


def search_results(env, start, goal, record=False):
    """
    The four algorithms on one problem. With `record`, each result also lists the
    nodes the search expanded and reached, in order (from a recorded run; times
    always come from separate unrecorded runs).
    """
    results = []
    # The cockpit compares at every junction (and for every exit), so it takes a
    # median of three runs; the search lab uses more.
    timing = benchmark(env, start, goal, rounds=3)
    for algorithm in ALGORITHMS:
        agent = SimpleProblemSolvingAgent(env, goal, algorithm)
        problem = RecordingProblem(start, goal, env) if record else Problem(start, goal, env)
        agent.SEARCH(problem)
        elapsed = timing[algorithm]
        path = agent.planned_state_path
        cost = sum(env.edges[a][b] for a, b in zip(path, path[1:])) if path else None
        results.append({
            "algorithm": algorithm, "path": path, "cost": cost,
            "hops": max(0, len(path) - 1),
            # The existing search traces include the goal visit. It is not expanded.
            "expanded": sum(step.current_node != goal for step in agent.last_search_trace),
            "milliseconds": round(elapsed, 3),
            "next": path[1] if len(path) > 1 else None,
            "found": bool(path),
        })
        if record:
            reached = list(dict.fromkeys([start] + [e[2] for e in problem.events if e[0] == "reach"]))
            results[-1]["expandedNodes"] = [e[1] for e in problem.events if e[0] == "expand"]
            results[-1]["reachedNodes"] = reached
    return results


def search_lab(name, start, goal, rounds=25):
    """
    Every algorithm on the same problem: its recorded search (expansions and the
    successors each one generates) for the animation, its solution, and metrics.
    Times are medians of `rounds` unrecorded runs (see `benchmark`).
    """
    env = get_environment(name)
    if start not in env.nodes or goal not in env.nodes:
        raise ValueError("Start and destination must be locations on this map.")
    timing = benchmark(env, start, goal, rounds)
    algorithms = []
    for algorithm in ALGORITHMS:
        agent = SimpleProblemSolvingAgent(env, goal, algorithm)
        problem = RecordingProblem(start, goal, env)
        agent.SEARCH(problem)
        path = agent.planned_state_path
        reached = [event[2] for event in problem.events if event[0] == "reach"]
        algorithms.append({
            "algorithm": algorithm,
            "events": problem.events,
            "path": path,
            "found": bool(path),
            "cost": sum(env.edges[a][b] for a, b in zip(path, path[1:])) if path else None,
            "pathLength": max(0, len(path) - 1),
            "expanded": sum(event[0] == "expand" for event in problem.events),
            "visited": len({start, *reached}),
            "generated": len(reached),
            "milliseconds": round(timing[algorithm], 4),
        })
    costs = [a["cost"] for a in algorithms if a["found"]]
    for entry in algorithms:
        entry["optimal"] = entry["found"] and entry["cost"] == min(costs)
    unit = {"romania": "km", "kufa": "m"}.get(name, "steps")
    return {"start": start, "goal": goal, "unit": unit, "rounds": rounds, "algorithms": algorithms}


class DrivingHandler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".mjs": "text/javascript"}

    def do_GET(self):
        url = urlsplit(self.path)
        if not url.path.startswith("/api/"):
            return super().do_GET()
        params = parse_qs(url.query)
        value = lambda key, default="": params.get(key, [default])[0]
        try:
            if url.path == "/api/world":
                payload = world_data(value("env", "romania"))
            elif url.path == "/api/compare":
                payload = compare_routes(value("env", "romania"), value("start"), value("goal"), value("via") or None)
            elif url.path == "/api/search":
                payload = search_lab(value("env", "romania"), value("start"), value("goal"))
            else:
                self.send_error(404)
                return
            self.send_json(payload)
        except ValueError as error:
            self.send_json({"error": str(error)}, status=400)

    def send_json(self, payload, status=200):
        data = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, format, *args):
        if args and str(args[1]) not in ("200", "304"):
            super().log_message(format, *args)


def make_server(port=8765):
    return ThreadingHTTPServer(("127.0.0.1", port), partial(DrivingHandler, directory=str(ASSETS)))


WINDOW_TITLE = "Route Lab — Drive the search"


def desktop_window_available():
    """True when pywebview (the optional desktop window) is installed."""
    try:
        import webview  # noqa: F401
    except ImportError:
        return False
    return True


def run_desktop_window(server, url, on_ready=None):
    """
    Show the game in its own native app window (pywebview: WKWebView on macOS,
    Edge WebView2 on Windows, GTK/Qt WebKit on Linux) instead of a browser tab.
    The local server runs on a background thread; closing the window stops it.
    Returns False if pywebview is not installed.
    """
    try:
        import webview
    except ImportError:
        return False
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    window = webview.create_window(WINDOW_TITLE, url, width=1440, height=900, min_size=(960, 620),
                                   background_color="#101d22", text_select=False)
    try:
        # The GUI loop must own the main thread on macOS; this blocks until the window closes.
        webview.start(on_ready, window) if on_ready else webview.start()
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)
    return True


def launch_driving(env="kufa", start=None, goal=None, algorithm="A*", port=8765, open_browser=True, window=True):
    try:
        server = make_server(port)
    except OSError:
        # Another local application may already use the preferred port.
        server = make_server(0)
    query = urlencode({key: value for key, value in {"env": env, "start": start, "goal": goal, "algo": algorithm}.items() if value})
    url = f"http://127.0.0.1:{server.server_port}/?{query}"
    print(f"\nRoute Lab 3D: {url}", flush=True)
    print("W/S: drive | A/D: steer | Space: brake | F: exit/enter car | C: camera | Shift: run | Esc: pause | R: reset")
    if window and open_browser:
        print("Opening the Route Lab app window. Close the window to quit.", flush=True)
        if run_desktop_window(server, url):
            print("Route Lab closed.")
            return
        print("The app window needs pywebview (python3 -m pip install --user -r requirements.txt). "
              "Opening your browser instead.", flush=True)
    print("Keep this terminal open. Press Ctrl+C to stop the local server.", flush=True)
    if open_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nDriving visualizer stopped.")
    finally:
        server.server_close()
