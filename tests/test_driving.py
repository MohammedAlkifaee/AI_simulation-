import heapq
import json
import threading
import unittest
from urllib.error import HTTPError
from urllib.request import urlopen

import sys
from unittest import mock

from agent import Problem, SimpleProblemSolvingAgent
from environment import load_kufa_campus
from driving_server import (ALGORITHMS, RecordingProblem, benchmark, campus_sides, compare_routes, get_environment, make_server,
                            run_desktop_window, search_lab, search_results, world_data)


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


class SearchLabTests(unittest.TestCase):
    """The search lab records the real search without changing it, and times it separately."""

    PAIRS = [("kufa", "Main Gate", "Computer Science & Math College"), ("kufa", "Computer Science & Math College", "Main Gate"),
             ("romania", "Arad", "Bucharest"), ("grid", None, None)]

    def pairs(self):
        for name, start, goal in self.PAIRS:
            env = get_environment(name)
            yield name, env, start or env.default_start, goal or env.default_goal

    def test_recording_does_not_change_any_search(self):
        for name, env, start, goal in self.pairs():
            for algorithm in ALGORITHMS:
                plain, recorded = SimpleProblemSolvingAgent(env, goal, algorithm), SimpleProblemSolvingAgent(env, goal, algorithm)
                plain.SEARCH(Problem(start, goal, env))
                problem = RecordingProblem(start, goal, env)
                recorded.SEARCH(problem)
                self.assertEqual(recorded.planned_state_path, plain.planned_state_path, (name, algorithm))
                expansions = [event[1] for event in problem.events if event[0] == "expand"]
                trace = [step.current_node for step in plain.last_search_trace if step.current_node != goal]
                # ACTIONS(n) is called exactly for the nodes the existing trace expands, in order.
                self.assertEqual(expansions, trace, (name, algorithm))
                # Every RESULT(n, a) comes from the node being expanded at that moment.
                current = None
                for event in problem.events:
                    if event[0] == "expand":
                        current = event[1]
                    else:
                        self.assertEqual(event[1], current)
                        self.assertIn(event[2], env.edges[current])

    def test_metrics_are_consistent(self):
        for name, env, start, goal in self.pairs():
            data = search_lab(name, start, goal, rounds=3)
            best = min(a["cost"] for a in data["algorithms"] if a["found"])
            self.assertEqual(best, shortest_costs(env, start)[goal])
            for entry in data["algorithms"]:
                self.assertTrue(entry["found"])
                self.assertEqual(entry["pathLength"], len(entry["path"]) - 1)
                self.assertEqual(entry["cost"], sum(env.edges[a][b] for a, b in zip(entry["path"], entry["path"][1:])))
                self.assertGreaterEqual(entry["visited"], entry["expanded"])
                self.assertGreater(entry["milliseconds"], 0)
                self.assertEqual(entry["optimal"], entry["cost"] == best)
            by_name = {entry["algorithm"]: entry for entry in data["algorithms"]}
            self.assertTrue(by_name["A*"]["optimal"] and by_name["UCS"]["optimal"])
            self.assertLessEqual(by_name["A*"]["expanded"], by_name["UCS"]["expanded"])
            # The cockpit dashboard reports the same expansions.
            compared = {r["algorithm"]: r for r in compare_routes(name, start, goal)["results"]}
            for algorithm in ALGORITHMS:
                self.assertEqual(compared[algorithm]["expanded"], by_name[algorithm]["expanded"])

    def test_comparison_lists_the_expanded_and_reached_nodes(self):
        env = get_environment("kufa")
        start, goal = env.default_start, env.default_goal
        for result in compare_routes("kufa", start, goal)["results"]:
            self.assertEqual(len(result["expandedNodes"]), result["expanded"])
            self.assertEqual(len(set(result["expandedNodes"])), result["expanded"])
            self.assertEqual(result["reachedNodes"][0], start)
            self.assertEqual(len(set(result["reachedNodes"])), len(result["reachedNodes"]))
            self.assertTrue(set(result["expandedNodes"]) <= set(result["reachedNodes"]))
            self.assertTrue(set(result["path"]) <= set(result["reachedNodes"]))

    def test_entering_by_a_chosen_gate(self):
        env = get_environment("kufa")
        start, goal = env.default_start, env.default_goal
        inside, outside, gates = campus_sides(env)
        for gate in ("Main Gate", "West Gate", "East Gate"):
            results = compare_routes("kufa", start, goal, gate)["results"]
            for r in results:
                path = r["path"]
                self.assertTrue(r["found"], (gate, r["algorithm"]))
                self.assertEqual((path[0], path[-1]), (start, goal))
                self.assertEqual(r["cost"], sum(env.edges[a][b] for a, b in zip(path, path[1:])))
                # Outside the fence up to the chosen gate, inside after it, no other gate.
                at = path.index(gate)
                self.assertTrue(set(path[:at]) <= outside, (gate, r["algorithm"]))
                self.assertTrue(set(path[at + 1:]) <= inside, (gate, r["algorithm"]))
                self.assertEqual([n for n in path if n in gates], [gate])
                self.assertEqual(len(r["expandedNodes"]), r["expanded"])
            # A* and UCS still find the shortest such route.
            best = min(r["cost"] for r in results)
            self.assertEqual({r["algorithm"] for r in results if r["cost"] == best} >= {"A*", "UCS"}, True)
        with self.assertRaises(ValueError):
            compare_routes("kufa", start, goal, "South Gate")
        # Once inside the university the gate choice no longer applies.
        inside_start = "Presidency"
        self.assertEqual(compare_routes("kufa", inside_start, goal, "East Gate")["results"][0]["path"],
                         compare_routes("kufa", inside_start, goal)["results"][0]["path"])

    def test_timing_uses_plain_unrecorded_runs_in_rotating_order(self):
        env = get_environment("kufa")
        seen = []
        original = SimpleProblemSolvingAgent.SEARCH

        def spy(agent, problem):
            seen.append((agent.search_algorithm, type(problem)))
            return original(agent, problem)

        with mock.patch.object(SimpleProblemSolvingAgent, "SEARCH", spy):
            timing = benchmark(env, "Main Gate", "Computer Science & Math College", rounds=4)
        self.assertEqual(set(timing), set(ALGORITHMS))
        self.assertTrue(all(kind is Problem for _, kind in seen))
        self.assertEqual(len(seen), len(ALGORITHMS) * 5)                      # a warm-up plus four rounds
        firsts = [seen[len(ALGORITHMS) * (1 + r)][0] for r in range(4)]
        self.assertEqual(firsts, list(ALGORITHMS))                           # each algorithm leads one round


class ComparisonTests(unittest.TestCase):
    def test_known_romania_results(self):
        results = compare_routes("romania", "Arad", "Bucharest")["results"]
        self.assertEqual([r["cost"] for r in results], [418, 418, 450, 607])
        self.assertEqual(results[0]["path"], ["Arad", "Sibiu", "Rimnicu Vilcea", "Pitesti", "Bucharest"])
        self.assertEqual(results[2]["hops"], 3)

    # Every pair on every map: this checks routes and costs, not times, so the
    # repeated timing runs are skipped here (test_timing_* covers them).
    @mock.patch("driving_server.benchmark", lambda env, start, goal, rounds=3: dict.fromkeys(ALGORITHMS, 0.0))
    def test_all_destinations_on_every_map(self):
        # Romania and the grid: every pair. The campus with its neighbourhood
        # streets (about 190 nodes): every node as a start, every place as a goal.
        for name in ("romania", "grid", "kufa"):
            env = get_environment(name)
            goals = load_kufa_campus()["places"] if name == "kufa" else list(env.nodes)
            for start in env.nodes:
                optimal = shortest_costs(env, start)
                for goal in goals:
                    with self.subTest(env=name, start=start, goal=goal):
                        results = (search_results(env, start, goal) if name == "kufa" else compare_routes(name, start, goal)["results"])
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
        self.assertEqual(env.default_goal, "Computer Science & Math College")
        # The drive starts in the neighbourhood west of the campus, where the
        # algorithms' routes have three clearly different lengths.
        self.assertTrue(env.default_start.split(" neighbourhood")[0] in ("West", "South-West", "North-West"), env.default_start)
        self.assertIn(env.default_start, data["places"])
        lengths = sorted({r["cost"] for r in search_results(env, env.default_start, env.default_goal)})
        self.assertEqual(len(lengths), 3)
        self.assertGreaterEqual(min(b - a for a, b in zip(lengths, lengths[1:])), 200)
        # From there you can drive in through the West Gate, or along Kufa Street
        # to the Main Gate, without passing any other gate.
        gates = [n for n in env.nodes if n.endswith("Gate")]
        for gate in ("West Gate", "Main Gate"):
            banned = set(gates) - {gate}
            seen, stack = {env.default_start}, [env.default_start]
            while stack:
                for nxt in env.edges[stack.pop()]:
                    if nxt not in seen and nxt not in banned:
                        seen.add(nxt)
                        stack.append(nxt)
            self.assertIn(gate, seen)
        # The neighbourhood streets make the graph three times bigger than the campus alone.
        self.assertGreater(len(env.nodes), 150)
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
        self.assertEqual(fake.seen, load_kufa_campus()["start"])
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
                     "/kufa-landmarks.mjs", "/campus-materials.mjs", "/campus-geometry.mjs", "/algorithms.mjs", "/search-lab.mjs", "/assets/kufa-campus.json",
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
            self.assertEqual(json.load(response)["start"], load_kufa_campus()["start"])

    def test_search_lab_endpoint(self):
        query = "/api/search?env=kufa&start=Main+Gate&goal=Computer+Science+%26+Math+College"
        with urlopen(self.base + query) as response:
            data = json.load(response)
        self.assertEqual([a["algorithm"] for a in data["algorithms"]], list(ALGORITHMS))
        self.assertEqual(data["unit"], "m")
        with self.assertRaises(HTTPError) as error:
            urlopen(self.base + "/api/search?env=kufa&start=nowhere&goal=Main+Gate")
        self.assertEqual(error.exception.code, 400)

    def test_comparison_and_errors(self):
        with urlopen(self.base + "/api/compare?env=romania&start=Arad&goal=Bucharest") as response:
            self.assertEqual(json.load(response)["results"][0]["cost"], 418)
        with self.assertRaises(HTTPError) as error:
            urlopen(self.base + "/api/compare?start=bad&goal=bad")
        self.assertEqual(error.exception.code, 400)
        self.assertIn("error", json.load(error.exception))


if __name__ == "__main__":
    unittest.main()
