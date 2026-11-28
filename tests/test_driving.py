import heapq
import json
import threading
import unittest
from urllib.error import HTTPError
from urllib.request import urlopen

import sys
from unittest import mock

from driving_server import compare_routes, get_environment, make_server, run_desktop_window, world_data


def shortest_costs(env, start):
    """Independent Dijkstra oracle for the comparison API."""
    costs = {start: 0}
    queue = [(0, start)]
    while queue:
        cost, node = heapq.heappop(queue)
        if cost != costs[node]:
            continue
        for child, weight in env.edges[node].items():
            candidate = cost + weight
            if candidate < costs.get(child, float("inf")):
                costs[child] = candidate
                heapq.heappush(queue, (candidate, child))
    return costs


class ComparisonTests(unittest.TestCase):
    def test_known_romania_results(self):
        results = compare_routes("romania", "Arad", "Bucharest")["results"]
        self.assertEqual([r["cost"] for r in results], [418, 418, 450, 607])
        self.assertEqual(results[0]["path"], ["Arad", "Sibiu", "Rimnicu Vilcea", "Pitesti", "Bucharest"])
        self.assertEqual(results[2]["hops"], 3)

    def test_all_destinations_on_every_map(self):
        for name in ("romania", "grid", "kufa"):
            env = get_environment(name)
            for start in env.nodes:
                optimal = shortest_costs(env, start)
                for goal in env.nodes:
                    with self.subTest(env=name, start=start, goal=goal):
                        results = compare_routes(name, start, goal)["results"]
                        for result in results:
                            path = result["path"]
                            self.assertTrue(result["found"])
                            self.assertEqual((path[0], path[-1]), (start, goal))
                            self.assertEqual(result["cost"], sum(env.edges[a][b] for a, b in zip(path, path[1:])))
                            self.assertEqual(result["hops"], len(path) - 1)
                        self.assertEqual(results[0]["cost"], optimal[goal])
                        self.assertEqual(results[1]["cost"], optimal[goal])
                        self.assertLessEqual(results[2]["hops"], min(r["hops"] for r in results))

    def test_arrival_and_replanning(self):
        results = compare_routes("romania", "Sibiu", "Bucharest")["results"]
        self.assertEqual(results[0]["cost"], 278)
        self.assertEqual(results[0]["next"], "Rimnicu Vilcea")
        for result in compare_routes("romania", "Bucharest", "Bucharest")["results"]:
            self.assertEqual(result["cost"], 0)
            self.assertEqual(result["expanded"], 0)
            self.assertIsNone(result["next"])

    def test_bad_inputs(self):
        for args in [("missing", "Arad", "Bucharest"), ("romania", "missing", "Bucharest"), ("grid", "(0,0)", "(1,2)")]:
            with self.assertRaises(ValueError):
                compare_routes(*args)

    def test_each_exit_has_four_honest_previews(self):
        for name in ("romania", "grid", "kufa"):
            env = get_environment(name)
            for city in env.nodes:
                data = compare_routes(name, city, env.default_goal)
                self.assertEqual({o["city"] for o in data["options"]}, set(env.edges[city]))
                for option in data["options"]:
                    neighbor = option["city"]
                    self.assertEqual(option["road_cost"], env.edges[city][neighbor])
                    self.assertEqual(option["recommended_by"], [r["algorithm"] for r in data["results"] if r["next"] == neighbor])
                    self.assertEqual(len(option["results"]), 4)
                    suffixes = compare_routes(name, neighbor, env.default_goal)["results"]
                    for route, suffix in zip(option["results"], suffixes):
                        self.assertEqual(route["path"], [city] + suffix["path"])
                        self.assertEqual(route["cost"], option["road_cost"] + suffix["cost"])
                        self.assertEqual(route["hops"], suffix["hops"] + 1)
                        self.assertEqual(route["next"], neighbor)

    def test_detour_revisit_and_destination_keep_all_exits_open(self):
        for city in ["Arad", "Timisoara", "Lugoj", "Timisoara", "Arad", "Bucharest"]:
            data = compare_routes("romania", city, "Bucharest")
            self.assertEqual(data["start"], city)
            self.assertEqual({o["city"] for o in data["options"]}, set(get_environment("romania").edges[city]))
            for result in data["results"]:
                self.assertEqual(result["path"][0], city)
            if city == "Bucharest":
                self.assertTrue(all(r["next"] is None for r in data["results"]))
                self.assertTrue(all(r["cost"] > 0 for o in data["options"] for r in o["results"]))


class KufaCampusTests(unittest.TestCase):
    def test_campus_graph_uses_real_road_lengths(self):
        env = get_environment("kufa")
        data = world_data("kufa")
        self.assertEqual((env.default_start, env.default_goal), ("Main Gate", "Computer Science & Math College"))
        self.assertTrue(set(data["places"]) <= set(env.nodes))
        self.assertEqual(data["unit"], "m")
        self.assertGreater(data["size"], 2000)
        self.assertEqual(len(data["roads"]), sum(len(n) for n in env.edges.values()) // 2)
        for road in data["roads"]:
            self.assertEqual(road["points"][0], list(env.nodes[road["a"]]))
            self.assertEqual(road["points"][-1], list(env.nodes[road["b"]]))
        # Every junction is reachable from the Main Gate.
        self.assertEqual(set(shortest_costs(env, "Main Gate")), set(env.nodes))

    def test_main_gate_to_cs_and_math(self):
        results = compare_routes("kufa", "Main Gate", "Computer Science & Math College")["results"]
        optimal = shortest_costs(get_environment("kufa"), "Main Gate")["Computer Science & Math College"]
        self.assertEqual(results[0]["cost"], optimal)
        self.assertEqual(results[1]["cost"], optimal)
        self.assertGreater(optimal, 1000)
        for result in results:
            self.assertEqual(result["path"][0], "Main Gate")
            self.assertEqual(result["path"][-1], "Computer Science & Math College")

    def test_heuristic_is_admissible_on_campus(self):
        env = get_environment("kufa")
        for goal in env.nodes:
            costs = shortest_costs(env, goal)
            for state in env.nodes:
                self.assertLessEqual(env.heuristic(state, goal), costs[state] + 1e-6)


class DesktopWindowTests(unittest.TestCase):
    def test_without_pywebview_the_browser_fallback_is_used(self):
        server = make_server(0)
        try:
            with mock.patch.dict(sys.modules, {"webview": None}):
                self.assertFalse(run_desktop_window(server, "http://127.0.0.1/"))
        finally:
            server.server_close()

    def test_window_serves_the_game_and_stops_the_server_on_close(self):
        server = make_server(0)
        fake = mock.MagicMock()

        def start(*args):
            # While the window is open, the game is served on the background thread.
            with urlopen(f"http://127.0.0.1:{server.server_port}/api/world?env=kufa") as response:
                fake.seen = json.load(response)["start"]

        fake.start.side_effect = start
        with mock.patch.dict(sys.modules, {"webview": fake}):
            self.assertTrue(run_desktop_window(server, "http://127.0.0.1/"))
        self.assertEqual(fake.seen, "Main Gate")
        self.assertEqual(fake.create_window.call_args.args[1], "http://127.0.0.1/")
        with self.assertRaises(OSError):
            urlopen(f"http://127.0.0.1:{server.server_port}/", timeout=1)


class ServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = make_server(0)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base = f"http://127.0.0.1:{cls.server.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()

    def test_assets_and_world(self):
        for path in ("/", "/game.mjs", "/scene.mjs", "/physics.mjs", "/walker.mjs", "/actors.mjs", "/kufa-campus.mjs",
                     "/kufa-landmarks.mjs", "/campus-materials.mjs", "/campus-geometry.mjs", "/assets/kufa-campus.json",
                     "/style.css", "/vendor/three.module.min.js"):
            with urlopen(self.base + path) as response:
                self.assertEqual(response.status, 200)
                self.assertTrue(response.read())
                if path.endswith(".mjs"):
                    self.assertEqual(response.headers.get_content_type(), "text/javascript")
        with urlopen(self.base + "/api/world?env=grid") as response:
            data = json.load(response)
        self.assertEqual(data, json.loads(json.dumps(world_data("grid"))))
        with urlopen(self.base + "/api/world?env=kufa") as response:
            self.assertEqual(json.load(response)["start"], "Main Gate")

    def test_comparison_and_errors(self):
        with urlopen(self.base + "/api/compare?env=romania&start=Arad&goal=Bucharest") as response:
            self.assertEqual(json.load(response)["results"][0]["cost"], 418)
        with self.assertRaises(HTTPError) as error:
            urlopen(self.base + "/api/compare?start=bad&goal=bad")
        self.assertEqual(error.exception.code, 400)
        self.assertIn("error", json.load(error.exception))


if __name__ == "__main__":
    unittest.main()
