# Palm Harbor: a city of AI agents

A small 3D open-world city where every main character is a **Claude agent written in Python**. Walk up to anyone,
**talk to them with your mic**, and they decide on their own what to say *and* what to do: follow you, run away,
call the cop, start a fight, call the doctor. Nothing is scripted with if/else.

Built with [Strands Agents](https://strandsagents.com), **MCP** (the shared world) and **A2A** (agents calling agents).

```
 browser (web/)  ──/api/talk──►  game_server.py  ──A2A──►  npc.py <character>  ×10   ──MCP──►  world.py
 3D street, mic,                 speech-to-text,            one Claude agent each,             money, shop, crimes,
 voices                          voices                     they call each other (A2A)         news, who does what
```

## Run it

You need [uv](https://docs.astral.sh/uv/), an Anthropic API key, and an OpenAI API key (voice only).

```bash
cp .env.example .env          # put your keys in .env
uv sync
./show.sh all                 # every program in its own terminal pane (needs tmux), or: ./run.sh
```
Open **http://127.0.0.1:8000** in Chrome. First load takes a while.

**Controls:** WASD move · Shift run · drag to look · **hold V to talk** · Enter to type · Q punch · F car ·
**Shift+R** = new take (the world resets and every character forgets everything).

## Watch the agents talk to each other

`./show.sh all` opens tmux with one pane per program: `world.py`, `game_server.py`, and `npc.py` for rosa, tony,
brooks and doc (the other characters run in the background, logs in `logs/`). Every message, tool call, MCP call and
A2A call is printed live:

```
ROSA     ← player   Give me everything in the register or else.
ROSA     MCP →      report_crime(description='Newcomer threatened me…', severity=2)
ROSA     A2A →      brooks: Brooks, it's Rosa! The new kid in the red jacket is robbing me!
BROOKS   ← A2A      rosa: Brooks, it's Rosa! …
BROOKS   MCP →      act(action='walk_to', target='rosa')
```

## Try this

Walk to **Tony** (Vitale Pawn & Loans, uptown) and say:
> "Tony, Rosa at the 24/7 is telling the whole street you're a cheap washed-up crook, and that she's done paying you."

Tony checks with Rosa over A2A, she says it to his face, and it goes from there. It plays out differently every time.

## The files

| File | What it is |
|---|---|
| `npc.py` | **the brain of every character**: a Strands `Agent` + tools + MCP + a `talk_to` tool over A2A |
| `world.py` | the world as an **MCP server**: wallet, shop, crimes, jobs, news, and `act` (the body) |
| `characters.py` | the cast: personality, rules, voice, port, and `prompt(me)` (the system prompt) |
| `game_server.py` | the game backend: serves `web/`, speech-to-text, voices, sends your words to the character |
| `terminal.py` | the readable, colored logs (Strands hooks) |
| `game.py` | small helpers between the agents and the game |
| `chat.py` | talk to one running character from the terminal: `uv run python chat.py tony` |
| `web/` | the 3D game (Three.js) |

Run pieces on their own: `uv run python world.py` (the world) · `uv run python npc.py tony` (one character, an A2A server
on port 9005) · `uv run python chat.py tony` (chat with it).

Change who someone is: edit their `personality` and `rules` in `characters.py`. Change the model: `NPC_MODEL` and
`NPC_EFFORT` in `.env` (default `claude-opus-5-5`, effort `low`).

## 3D people (optional)

Out of the box the characters are simple stand-in figures. For realistic people, download free characters and
animations from [Mixamo](https://www.mixamo.com) (they can't be redistributed in this repo):
see `web/assets/people/README.md` and `web/assets/anims/README.md`.

## Credits

City and cars: [Kenney](https://kenney.nl) City Kit + Car Kit (CC0). 3D engine: [Three.js](https://threejs.org).
