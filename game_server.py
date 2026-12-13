"""The game's backend (pre-written plumbing): serves the 3D street and connects it to the characters.

  browser mic -> /api/stt (OpenAI transcribe) -> /api/talk -> the character's brain -> /api/tts (OpenAI voice)

Where /api/talk sends your words:
  - the character runs as its own A2A server (python npc.py tony)  -> an A2A message to it
  - otherwise                                                        -> npc.respond(key, text) right here,
    re-imported every time you save npc.py, so your edits are live without restarting anything.

Run: ./run.sh   then open http://127.0.0.1:8000
"""

import asyncio
import importlib
import time
from pathlib import Path
from uuid import uuid4

import httpx
import uvicorn
from a2a.client import A2ACardResolver, ClientConfig, ClientFactory
from a2a.types import Message, Part, Role, TextPart
from fastapi import FastAPI, File, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from openai import AsyncOpenAI
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool
from strands.multiagent.a2a._converters import convert_response_to_agent_result

from characters import CHARACTERS, GAME_PORT, url
from game import WORLD_HTTP
from terminal import line

HERE = Path(__file__).parent
WEB = HERE / "web" if (HERE / "web").exists() else HERE.parent / "web"  # the 3D game
app = FastAPI()


@app.middleware("http")
async def revalidate(request, call_next):
    """Dev convenience: the browser always checks for a newer file (unchanged big models still come from cache)."""
    response = await call_next(request)
    if request.url.path == "/" or request.url.path.startswith("/web"):
        response.headers["Cache-Control"] = "no-cache"
    return response
openai = AsyncOpenAI()
session = uuid4().hex[:8]  # new memory for every server start
started = uuid4().hex[:8]  # open browser tabs reload when the servers restart
brain = {"module": None, "mtime": 0.0}
locks: dict[str, asyncio.Lock] = {}


def npc_module():
    """npc.py, re-imported whenever the file changes (save in the editor -> the game uses the new code)."""
    mtime = (HERE / "npc.py").stat().st_mtime
    if brain["module"] is None or mtime != brain["mtime"]:
        brain["module"] = importlib.reload(brain["module"]) if brain["module"] else importlib.import_module("npc")
        brain["mtime"] = mtime
    return brain["module"]


async def ask_a2a(key: str, text: str) -> str | None:
    """Send the message to the character's own A2A server. None if it isn't running."""
    async with httpx.AsyncClient(timeout=httpx.Timeout(180, connect=0.5)) as h:
        try:
            await h.get(f"{url(key)}/.well-known/agent-card.json")
        except (httpx.ConnectError, httpx.ConnectTimeout):
            return None  # nobody listening on that port
        line("game", "A2A →", f"{key} at {url(key)}: {text}")
        card = await A2ACardResolver(h, url(key)).get_agent_card()
        client = ClientFactory(ClientConfig(httpx_client=h, streaming=False)).create(card)
        msg = Message(role=Role.user, parts=[Part(TextPart(text=text))], message_id=uuid4().hex, context_id=f"player-{session}-{key}")
        last = None
        async for event in client.send_message(msg):
            last = event
    return str(convert_response_to_agent_result(last)).strip() if last else "..."


class Talk(BaseModel):
    npc: str
    text: str


@app.get("/")
async def index() -> Response:
    # stamp game.js / style.css with their edit time so the browser never runs a stale copy
    html = (WEB / "index.html").read_text()
    for name in ("game.js", "style.css"):
        html = html.replace(f"/web/{name}\"", f"/web/{name}?v={int((WEB / name).stat().st_mtime)}\"")
    return Response(html, media_type="text/html", headers={"Cache-Control": "no-cache"})


@app.get("/api/characters")
async def characters() -> dict:
    keys = ("name", "role", "color", "pos")
    return {k: {f: c[f] for f in keys} for k, c in CHARACTERS.items()}


@app.get("/api/state")
async def state(since: float = 0) -> dict:
    async with httpx.AsyncClient() as h:
        return (await h.get(f"{WORLD_HTTP}/state", params={"since": since})).json() | {"server": started}


class Crime(BaseModel):
    description: str
    severity: int = 1


@app.post("/api/crime")
async def crime(body: Crime) -> dict:
    """Crimes the game sees by itself (car theft, hitting people) go straight into the world."""
    async with httpx.AsyncClient() as h:
        return (await h.post(f"{WORLD_HTTP}/crime", json=body.model_dump())).json()


@app.post("/api/positions")
async def positions(body: dict) -> dict:
    async with httpx.AsyncClient() as h:
        await h.post(f"{WORLD_HTTP}/positions", json=body)
    return {"ok": True}


@app.post("/api/health")
async def health(body: dict) -> dict:
    async with httpx.AsyncClient() as h:
        await h.post(f"{WORLD_HTTP}/health", json=body)
    return {"ok": True}


@app.post("/api/reset")
async def reset() -> dict:
    """New take: reset the world (MCP server) and give every character a fresh memory (new A2A contexts)."""
    global session
    session = uuid4().hex[:8]
    brain["mtime"] = 0.0  # re-import npc.py too: in-process characters forget everything
    async with httpx.AsyncClient() as h:
        await h.post(f"{WORLD_HTTP}/reset")
    return {"ok": True, "session": session}


@app.post("/api/hurt")
async def hurt(body: dict) -> dict:
    async with httpx.AsyncClient() as h:
        await h.post(f"{WORLD_HTTP}/hurt", json=body)
    return {"ok": True}


@app.post("/api/news")
async def add_news(body: dict) -> dict:
    async with httpx.AsyncClient() as h:
        await h.post(f"{WORLD_HTTP}/news", json=body)
        await h.post(f"{WORLD_HTTP}/feed", json={"kind": "event", "who": "game", "text": body["text"]})
    return {"ok": True}


@app.post("/api/talk")
async def talk(body: Talk) -> dict:
    """Send what the player said to the character, over A2A. One context per character keeps its memory."""
    npc = CHARACTERS[body.npc]
    if body.text.startswith("[event]"):
        await log("event", "game", f"{npc['name']}: {body.text[8:]}")
    else:
        await log("player", "You", f"to {npc['name']}: {body.text}")
    t0 = time.time()
    said = "event" if body.text.startswith("[event]") else "player"
    reply = await ask_a2a(body.npc, body.text)
    if reply is None:  # not running as a server: run npc.py's code right here (one message at a time per character)
        line("game", f"{said} →", f"{body.npc} (in this process): {body.text}")
        async with locks.setdefault(body.npc, asyncio.Lock()):
            reply = str(await run_in_threadpool(npc_module().respond, body.npc, body.text)).strip()
    line("game", f"← {body.npc}", reply)
    await log("reply", npc["name"], reply)
    return {"reply": reply, "seconds": round(time.time() - t0, 1)}


@app.post("/api/stt")
async def stt(audio: UploadFile = File(...)) -> dict:
    data = await audio.read()
    r = await openai.audio.transcriptions.create(
        model="gpt-4o-transcribe", file=(audio.filename or "speech.webm", data), language="en"
    )
    return {"text": r.text}


@app.post("/api/tts")
async def tts(body: Talk) -> Response:
    npc = CHARACTERS[body.npc]
    r = await openai.audio.speech.create(
        model="gpt-4o-mini-tts",
        voice=npc["voice"],
        input=body.text,
        instructions=npc["voice_style"],
        response_format="mp3",
    )
    return Response(r.content, media_type="audio/mpeg")


async def log(kind: str, who: str, text: str) -> None:
    async with httpx.AsyncClient() as h:
        await h.post(f"{WORLD_HTTP}/feed", json={"kind": kind, "who": who, "text": text})


@app.exception_handler(Exception)
async def error(_, exc: Exception) -> JSONResponse:
    return JSONResponse({"error": f"{type(exc).__name__}: {exc}"}, status_code=500)


app.mount("/web", StaticFiles(directory=WEB), name="web")

if __name__ == "__main__":
    line("game", "open", f"http://127.0.0.1:{GAME_PORT}")
    uvicorn.run(app, host="127.0.0.1", port=GAME_PORT, access_log=False, log_level="warning")
