"""Chat with ONE running character from the terminal, over A2A, with memory (no game needed).

  uv run python world.py              # terminal 1: the world (MCP)
  uv run python npc.py tony           # terminal 2: the character (A2A server)
  uv run python chat.py tony          # terminal 3: you

This is exactly what the game does when you hold V: same A2A message, same context id = same memory.
"""

import asyncio
import sys
from uuid import uuid4

import httpx
from a2a.client import A2ACardResolver, ClientConfig, ClientFactory
from a2a.types import Message, Part, Role, TextPart
from strands.multiagent.a2a._converters import convert_response_to_agent_result

from characters import CHARACTERS, url

key = sys.argv[1] if len(sys.argv) > 1 else "rosa"
context_id = f"terminal-{uuid4().hex[:8]}"  # keep it for the whole chat = the character remembers you


async def main() -> None:
    async with httpx.AsyncClient(timeout=180) as h:
        card = await A2ACardResolver(h, url(key)).get_agent_card()  # "who are you, what can you do"
        client = ClientFactory(ClientConfig(httpx_client=h, streaming=False)).create(card)
        print(f"Talking to {card.name}: {card.description}\n(Ctrl+C to stop)")
        while True:
            text = input("\nYou: ")
            msg = Message(role=Role.user, parts=[Part(TextPart(text=text))], message_id=uuid4().hex, context_id=context_id)
            last = None
            async for event in client.send_message(msg):
                last = event
            print(f"{CHARACTERS[key]['name']}: {convert_response_to_agent_result(last)}")


asyncio.run(main())
