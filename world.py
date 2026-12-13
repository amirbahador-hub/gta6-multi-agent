"""The world of Palm Harbor, as an MCP server: one shared truth every character reads and changes.

Run: uv run python world.py   (MCP on http://127.0.0.1:8080/mcp)
"""

import time

from mcp.server.mcpserver import MCPServer
from starlette.requests import Request
from starlette.responses import JSONResponse

from terminal import line

world = MCPServer("palm-harbor-world", log_level="WARNING")

player = {"wallet": 100, "wanted_level": 0, "inventory": [], "crimes": [], "missions": [], "health": 100}
shop = {"soda": 2, "sandwich": 6, "lottery ticket": 5, "flashlight": 12, "duct tape": 4, "flowers": 9}
news: list[str] = []
actions: dict[str, dict] = {}  # what each character is physically doing (the game makes them do it)
positions: dict[str, list[float]] = {}  # where everyone is, reported by the game every second

ACTIONS = {
    "stay": "stand where you are (default)",
    "follow_player": "walk after the player and keep following them",
    "walk_to": "walk to another character (target = their key) or back home (target = 'home')",
    "flee": "run away from the player, scared",
    "attack": "run at someone and beat them up (target = a character key, or 'player')",
    "walk_away": "turn your back and walk away, ignoring the player",
    "treat": "run to a hurt person and give them first aid (target = their key)",
}
health: dict[str, str] = {}  # who is hurt right now: "knocked out", "shot", "dead" (the game reports it)
feed: list[dict] = []  # everything that happens, for the on-screen A2A / MCP log


def log(kind: str, who: str, text: str) -> None:
    feed.append({"t": time.time(), "kind": kind, "who": who, "text": text})
    del feed[:-200]
    if kind in ("mcp", "act", "mission", "text"):  # this terminal shows what the world is asked to do
        line("world", "MCP ←" if kind == "mcp" else kind, f"{who}: {text}" if who != "world" else text)


def set_action(character: str, action: str, target: str = "") -> str:
    """What someone's body does now. The game reads it and moves them."""
    if action not in ACTIONS:
        return f"Unknown action. Use one of: {', '.join(ACTIONS)}."
    actions[character] = {"action": action, "target": target, "t": time.time()}
    log("act", character, f"{action}{' -> ' + target if target else ''}")
    return f"You now: {ACTIONS[action]}{' (' + target + ')' if target else ''}."


@world.tool()
def get_player() -> dict:
    """Get the player's current state: wallet (dollars), wanted_level (0-5), inventory and crimes on record.

    Check this before deciding how to treat the player."""
    log("mcp", "world", "get_player")
    return player


@world.tool()
def get_shop_items() -> dict:
    """Get the items for sale in Rosa's 24/7 and their prices in dollars."""
    log("mcp", "world", "get_shop_items")
    return shop


@world.tool()
def sell_item(item: str) -> str:
    """Sell one shop item to the player: takes the price from their wallet and adds the item to their inventory.

    Args:
        item: Exact item name from get_shop_items.
    """
    if item not in shop:
        return f"'{item}' is not sold here."
    if player["wallet"] < shop[item]:
        return f"Player can't afford {item} (${shop[item]}), they only have ${player['wallet']}."
    player["wallet"] -= shop[item]
    player["inventory"].append(item)
    log("mcp", "world", f"sell_item({item}) -> wallet ${player['wallet']}")
    return f"Sold {item} for ${shop[item]}. Player now has ${player['wallet']}."


@world.tool()
def charge_player(amount: int, reason: str, by: str) -> str:
    """Take money from the player (a fare, a fine, a payment).

    Args:
        amount: Dollars to take.
        reason: Why, e.g. "taxi ride" or "fine for shoplifting".
        by: Your name.
    """
    if player["wallet"] < amount:
        return f"Player only has ${player['wallet']}, can't pay ${amount}."
    player["wallet"] -= amount
    log("mcp", by, f"charge_player(${amount}, {reason}) -> wallet ${player['wallet']}")
    return f"Charged ${amount} for {reason}. Player has ${player['wallet']} left."


@world.tool()
def report_crime(reporter: str, description: str, severity: int, suspect: str = "player") -> str:
    """Report a crime to Palm Harbor PD. It goes on record and into the street news.

    If the suspect is the player, their wanted level goes up (that's what makes the police chase them).

    Args:
        reporter: Your name.
        description: What happened.
        severity: 1 (petty, e.g. shoplifting) to 5 (very serious, e.g. beating someone unconscious).
        suspect: Who did it: "player" (the newcomer in the red jacket) or a character key like "tony".
    """
    severity = max(1, min(5, severity))
    news.append(f"{reporter} reported {suspect}: {description}")
    if suspect != "player":
        log("mcp", reporter, f"report_crime ({suspect}): {description}")
        return f"Crime by {suspect} recorded and in the street news."
    player["wanted_level"] = min(5, player["wanted_level"] + min(severity, 2))  # one report never sends the whole PD
    player["crimes"].append(description)
    log("mcp", reporter, f"report_crime: {description} -> wanted {player['wanted_level']}")
    return f"Crime recorded. Player wanted level is now {player['wanted_level']}."


@world.tool()
def clear_wanted_level(officer: str, reason: str) -> str:
    """Police only: clear the player's wanted level (after a fine, an arrest or a warning).

    Args:
        officer: Your name.
        reason: Why it is cleared.
    """
    player["wanted_level"] = 0
    news.append(f"{officer} cleared the newcomer: {reason}")
    log("mcp", officer, f"clear_wanted_level: {reason}")
    return "Wanted level cleared."


@world.tool()
def get_street_news(limit: int = 10) -> list[str]:
    """Get the latest things that happened on Harbor Street today (crimes, rumors, news).

    Args:
        limit: How many of the newest entries to return.
    """
    log("mcp", "world", "get_street_news")
    return news[-limit:] or ["Quiet day. Nothing happened yet."]


@world.tool()
def add_rumor(by: str, text: str) -> str:
    """Add a rumor or a piece of news to the street news, so others can hear about it.

    Args:
        by: Your name.
        text: The rumor.
    """
    news.append(f"Rumor from {by}: {text}")
    log("mcp", by, f"add_rumor: {text}")
    return "Noted."


@world.tool()
def give_item_to_player(by: str, item: str) -> str:
    """Hand an item to the player (it goes into their inventory).

    Args:
        by: Your name.
        item: The item, e.g. "sealed envelope".
    """
    player["inventory"].append(item)
    log("mcp", by, f"give_item_to_player({item})")
    return f"Player now carries: {', '.join(player['inventory'])}."


@world.tool()
def take_item_from_player(by: str, item: str) -> str:
    """Take an item from the player. Fails if they don't actually carry it.

    Args:
        by: Your name.
        item: The item to take (must match what they carry).
    """
    match = next((i for i in player["inventory"] if item.lower() in i.lower()), None)
    if not match:
        log("mcp", by, f"take_item_from_player({item}) -> not carried")
        return f"The player does NOT have '{item}'. They carry: {player['inventory'] or 'nothing'}."
    player["inventory"].remove(match)
    log("mcp", by, f"take_item_from_player({match})")
    return f"Took {match} from the player."


@world.tool()
def start_mission(giver: str, title: str, deliver_to: str, reward: int) -> str:
    """Give the player a job.

    Args:
        giver: Your name.
        title: Short job title, e.g. "Deliver the envelope to Earl".
        deliver_to: Character key the job is for, e.g. "earl".
        reward: Dollars paid when complete_mission is called.
    """
    player["missions"].append({"title": title, "giver": giver, "deliver_to": deliver_to, "reward": reward, "done": False})
    log("mission", giver, f"NEW JOB: {title} (${reward})")
    return f"Mission started: {title}."


@world.tool()
def complete_mission(giver: str, title: str) -> str:
    """Mark the player's job as done and pay them the reward. Only the person who gave the job calls this.

    Args:
        giver: Your name.
        title: The job title (or part of it).
    """
    m = next((m for m in player["missions"] if not m["done"] and title.lower() in m["title"].lower()), None)
    if not m:
        return f"No open mission matching '{title}'. Open: {[m['title'] for m in player['missions'] if not m['done']]}"
    m["done"] = True
    player["wallet"] += m["reward"]
    news.append(f"The newcomer finished a job for {giver}")
    log("mission", giver, f"JOB DONE: {m['title']} (+${m['reward']}) -> wallet ${player['wallet']}")
    return f"Paid ${m['reward']}. Player has ${player['wallet']}."


@world.tool()
def text_player(by: str, message: str) -> str:
    """Send a text message to the player's phone (they see it even when you're far away).

    Args:
        by: Your name.
        message: The text, short like a real SMS.
    """
    log("text", by, message)
    return "Text delivered."


@world.tool()
def act(character: str, action: str, target: str = "") -> str:
    """Move your body in the game. Actions: stay, follow_player, walk_to (target = someone's key or "home"),
    flee, attack (target = someone's key or "player"), walk_away, treat (target = who is hurt).

    Args:
        character: Your own key.
    """
    return set_action(character, action, target)


@world.tool()
def look_around(character: str) -> dict:
    """See where everyone is right now: distance in meters from you to the player and to each other character,
    and who is hurt (knocked out, shot, dead).

    Args:
        character: Your own key.
    """
    me = positions.get(character)
    if not me:
        return {"note": "positions unknown right now"}
    d = lambda p: round(((p[0] - me[0]) ** 2 + (p[1] - me[1]) ** 2) ** 0.5)  # noqa: E731
    return {k: f"{d(p)} m away" + (f", {health[k]}" if k in health else "") for k, p in positions.items() if k != character}


# --- plain HTTP for the game UI (not MCP) ---
@world.custom_route("/state", methods=["GET"])
async def state(request: Request) -> JSONResponse:
    since = float(request.query_params.get("since", 0))
    return JSONResponse({"player": player, "actions": actions, "feed": [e for e in feed if e["t"] > since]})


@world.custom_route("/positions", methods=["POST"])
async def set_positions(request: Request) -> JSONResponse:
    positions.update(await request.json())
    return JSONResponse({"ok": True})


@world.custom_route("/health", methods=["POST"])
async def set_health(request: Request) -> JSONResponse:
    e = await request.json()
    player["health"] = e["health"]
    if e.get("busted"):
        fine = min(100, player["wallet"])
        player["wallet"] -= fine
        player["wanted_level"] = 0
        news.append(f"The newcomer got BUSTED by Palm Harbor PD and paid a ${fine} fine")
        log("mcp", "world", f"BUSTED: fine ${fine}")
    if e.get("wasted"):
        player["wallet"] = max(0, player["wallet"] - 50)
        player["wanted_level"] = 0
        news.append("The newcomer got beaten up and woke up in the hospital, $50 lighter")
        log("mcp", "world", "WASTED: hospital bill $50")
    return JSONResponse({"ok": True})


@world.custom_route("/feed", methods=["POST"])
async def add_feed(request: Request) -> JSONResponse:
    e = await request.json()
    log(e.get("kind", "a2a"), e.get("who", "?"), e.get("text", ""))
    return JSONResponse({"ok": True})


@world.custom_route("/act", methods=["POST"])
async def act_route(request: Request) -> JSONResponse:
    """For code that isn't connected over MCP yet (game.do)."""
    e = await request.json()
    return JSONResponse({"result": set_action(e["character"], e["action"], e.get("target", ""))})


@world.custom_route("/hurt", methods=["POST"])
async def set_hurt(request: Request) -> JSONResponse:
    """The game reports who is hurt (status "" = fine again)."""
    e = await request.json()
    if e.get("status"):
        health[e["key"]] = e["status"]
    else:
        health.pop(e["key"], None)
    return JSONResponse({"ok": True})


@world.custom_route("/news", methods=["POST"])
async def add_news(request: Request) -> JSONResponse:
    """Things the game itself sees happen between characters (fights, knockouts)."""
    news.append((await request.json())["text"])
    return JSONResponse({"ok": True})


@world.custom_route("/reset", methods=["POST"])
async def reset(request: Request) -> JSONResponse:
    """New take: money, wanted level, items, jobs, news and everyone's actions back to the start."""
    player.clear()
    player.update(wallet=100, wanted_level=0, inventory=[], crimes=[], missions=[], health=100)
    for state in (news, feed):
        state.clear()
    actions.clear()
    health.clear()
    log("event", "game", "New take: the world and everyone's memory were reset")
    return JSONResponse({"ok": True})


@world.custom_route("/crime", methods=["POST"])
async def crime(request: Request) -> JSONResponse:
    """Crimes the game itself sees (stealing a car, running people over)."""
    e = await request.json()
    return JSONResponse({"result": report_crime("Palm Harbor PD (911 call)", e["description"], int(e.get("severity", 1)))})


if __name__ == "__main__":
    world.run("streamable-http", host="127.0.0.1", port=8080)
