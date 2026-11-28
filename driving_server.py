"""Local 3D driving visualizer; serves the existing Python search algorithms."""

import json
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import threading
from time import perf_counter
from urllib.parse import parse_qs, urlencode, urlsplit
import webbrowser

from agent import Problem, SimpleProblemSolvingAgent
from environment import create_grid_environment, create_kufa_environment, create_romania_environment, load_kufa_campus

ASSETS = Path(__file__).parent / "driving"
ALGORITHMS = ("A*", "UCS", "BFS", "DFS")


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


def compare_routes(name, start, goal):
    env = get_environment(name)
    if start not in env.nodes or goal not in env.nodes:
        raise ValueError("Start and destination must be locations on this map.")
    results = search_results(env, start, goal)
    options = []
    for neighbor, road_cost in env.edges[start].items():
        # A preview commits only the first road. From its endpoint each algorithm
        # replans normally, including a return through the current city if needed.
        via_results = search_results(env, neighbor, goal)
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
    return {"start": start, "goal": goal, "results": results, "options": options}


def search_results(env, start, goal):
    results = []
    for algorithm in ALGORITHMS:
        agent = SimpleProblemSolvingAgent(env, goal, algorithm)
        before = perf_counter()
        agent.SEARCH(Problem(start, goal, env))
        elapsed = (perf_counter() - before) * 1000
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
    return results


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
                payload = compare_routes(value("env", "romania"), value("start"), value("goal"))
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
