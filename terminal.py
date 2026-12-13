"""Readable, colored terminal logs, so you can SEE agents think, use tools and call each other. Pre-written, not typed.

  12:01:07  ROSA     ← player   Give me everything in the register or else.
  12:01:08  ROSA     … thinking
  12:01:09  ROSA     MCP →      report_crime(description='Newcomer threatened me', severity=2)
  12:01:09  ROSA         ↳      Crime reported. Wanted level now 2.
  12:01:10  ROSA     A2A →      brooks: Dale, get to my store right now!
  12:01:14  ROSA     ← A2A      brooks: I'm on my way, Rosa.
  12:01:15  ROSA     says       Or else what, mijo?
"""

import logging
import time
import warnings

from strands.hooks import (AfterInvocationEvent, AfterToolCallEvent, BeforeModelCallEvent, BeforeToolCallEvent,
                           HookProvider, HookRegistry, MessageAddedEvent)

from characters import CHARACTERS

WIDTH = 110  # cut long text so one event = one line


def _c256(hex_color: str) -> int:
    r, g, b = (int(hex_color.lstrip("#")[i:i + 2], 16) for i in (0, 2, 4))
    return 16 + 36 * round(r / 255 * 5) + 6 * round(g / 255 * 5) + round(b / 255 * 5)


def color(who: str) -> str:
    c = CHARACTERS.get(who, {}).get("color")
    return f"\033[38;5;{_c256(c)}m" if c else "\033[38;5;250m"


DIM, BOLD, RESET = "\033[2m", "\033[1m", "\033[0m"
KIND = {"←": "\033[38;5;215m", "MCP": "\033[38;5;79m", "A2A": "\033[38;5;209m", "says": "\033[38;5;255m",
        "tool": "\033[38;5;117m", "↳": DIM, "…": DIM}


def line(who: str, kind: str, text: str = "") -> None:
    """One log line: time, who (in their color), what kind of thing happened, the text."""
    text = " ".join(str(text).split())
    if len(text) > WIDTH:
        text = text[:WIDTH - 1] + "…"
    k = next((v for p, v in KIND.items() if kind.startswith(p)), "")
    print(f"{DIM}{time.strftime('%H:%M:%S')}{RESET}  {color(who)}{BOLD}{who.upper():<8}{RESET} {k}{kind:<10}{RESET} {text}",
          flush=True)


def _args(d: dict) -> str:
    return ", ".join(f"{k}={v!r}" for k, v in d.items() if k not in ("me", "character"))


class Watch(HookProvider):
    """Prints what one character's agent does: what it hears, every tool call (MCP / A2A / local), what it says."""

    def __init__(self, me: str):
        self.me = me

    def register_hooks(self, registry: HookRegistry, **kwargs) -> None:
        registry.add_callback(MessageAddedEvent, self.heard)
        registry.add_callback(BeforeModelCallEvent, lambda e: line(self.me, "… thinking"))
        registry.add_callback(BeforeToolCallEvent, self.tool)
        registry.add_callback(AfterToolCallEvent, self.result)
        registry.add_callback(AfterInvocationEvent, self.said)

    def heard(self, event: MessageAddedEvent) -> None:
        m = event.message
        texts = [b["text"] for b in m.get("content", []) if "text" in b]
        if m.get("role") != "user" or not texts:
            return  # tool results are printed by result()
        text = texts[0]
        if text.startswith("[from "):
            who, _, rest = text[6:].partition("]")
            key = next((k for k, c in CHARACTERS.items() if c["name"] == who), who)
            line(self.me, "← A2A", f"{key}: {rest}")
        elif text.startswith("[event]"):
            line(self.me, "← event", text[7:])
        else:
            line(self.me, "← player", text)

    def tool(self, event: BeforeToolCallEvent) -> None:
        name, args = event.tool_use["name"], event.tool_use.get("input", {})
        if name == "talk_to":
            line(self.me, "A2A →", f"{args.get('character')}: {args.get('message')}")
        elif "MCP" in type(event.selected_tool).__name__:
            line(self.me, "MCP →", f"{name}({_args(args)})")
        else:
            line(self.me, "tool", f"{name}({_args(args)})")

    def result(self, event: AfterToolCallEvent) -> None:
        text = " ".join(b.get("text", "") for b in event.result.get("content", []))
        if event.tool_use["name"] == "talk_to":
            line(self.me, "← A2A", f"{event.tool_use['input'].get('character')}: {text}")
        else:
            line(self.me, "  ↳", text)

    def said(self, event: AfterInvocationEvent) -> None:
        if event.result is not None:
            line(self.me, "says", str(event.result))


def watch(me: str) -> Watch:
    return Watch(me)


class _Quiet(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        return False


def quiet_http() -> None:
    """Hide the per-request web server logs (the game polls the world twice a second)."""
    for name in ("uvicorn.access", "httpx", "mcp.server.streamable_http_manager", "mcp.server.lowlevel.server"):
        logging.getLogger(name).addFilter(_Quiet())


quiet_http()
warnings.filterwarnings("ignore", message="The default A2A response stream")  # a library notice, not our code
