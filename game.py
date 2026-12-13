"""Plumbing between the characters' code and the 3D game. Pre-written, not typed in the video."""

import httpx

WORLD_HTTP = "http://127.0.0.1:8080"  # world.py's plain HTTP routes (the game reads its state from there)


def do(character: str, action: str, target: str = "") -> str:
    """Make a character's body do something in the game (follow_player, flee, walk_to, attack, ...)."""
    r = httpx.post(f"{WORLD_HTTP}/act", json={"character": character, "action": action, "target": target}, timeout=5)
    return r.json()["result"]


def show_call(caller: str, callee: str, message: str, answer: str = "") -> None:
    """Show an agent-to-agent call in the game (the orange arc + the AGENT TRAFFIC panel)."""
    try:
        httpx.post(f"{WORLD_HTTP}/feed", json={"kind": "a2a", "who": caller, "text": f"{caller} -> {callee}: {message}"}, timeout=2)
        if answer:
            httpx.post(f"{WORLD_HTTP}/feed", json={"kind": "a2a", "who": callee, "text": f"{callee} -> {caller}: {answer}"}, timeout=2)
    except httpx.HTTPError:
        pass
