

def test_trust_counts_every_agent_and_expert_and_never_the_person(tmp_path):
    from caos_harness import skill_eval
    from caos_harness.board import Board

    class D:
        def is_idle(self, a): return True
        def send(self, a, t): pass

    b = Board(tmp_path / "b.db")
    for skill, verdicts in ((None, ["ok"]), ("qa", ["redo", "ok"])):
        t = b.add("look", queue="codex", skill=skill)
        for v in verdicts:
            b.assign(t, "codex", D()); b.deliver(t, "r"); b.review(t, v, "why" if v == "redo" else "")
    b.add("approve", queue="person")
    rows = {(e.agent, e.skill): e for e in skill_eval.trust(b)}
    assert set(rows) == {("codex", ""), ("codex", "qa")}
    assert (rows["codex", ""].decided, rows["codex", ""].first_pass) == (1, 1)
    assert (rows["codex", "qa"].decided, rows["codex", "qa"].first_pass) == (1, 0)   # returned once is not first try
    assert 0 <= rows["codex", "qa"].lower <= rows["codex", "qa"].upper <= 1
