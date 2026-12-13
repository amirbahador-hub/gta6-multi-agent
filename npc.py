"""The brain of every character in Palm Harbor: a Claude agent with tools, MCP and A2A.

  In the game:   ./run.sh          (every character runs as its own A2A server)
  One alone:     uv run python npc.py tony
"""

import sys

from strands import Agent, tool
from strands.agent.a2a_agent import A2AAgent
from strands.multiagent.a2a import A2AServer
from strands.tools.mcp import MCPClient
from strands.vended_tools import http_request

from characters import CHARACTERS, WORLD_URL, claude, prompt, url
from game import show_call
from terminal import watch

world = MCPClient(url=WORLD_URL)  # step 4: the world's tools (money, crimes, jobs, act...) over MCP


@tool
async def talk_to(me: str, character: str, message: str) -> str:
    """Talk to another person in Palm Harbor and hear their answer.

    Args:
        me: Your own key.
        character: Who you talk to (their key).
        message: What you say.
    """
    answer = await A2AAgent(url(character)).invoke_async(f"[from {CHARACTERS[me]['name']}] {message}")
    show_call(CHARACTERS[me]["name"], CHARACTERS[character]["name"], message, str(answer))
    return str(answer)


def new_agent(me: str) -> Agent:
    return Agent(
        name=CHARACTERS[me]["name"],
        description=CHARACTERS[me]["description"],
        model=claude(),
        system_prompt=prompt(me),
        tools=[http_request, world, talk_to],
        callback_handler=None,
        hooks=[watch(me)],  # print what it hears, its tool calls and what it says
    )


agents = {}


def respond(me: str, message: str) -> str:
    """Used by the game when this character isn't running as its own server."""
    if me not in agents:
        agents[me] = new_agent(me)
    return str(agents[me](message))


if __name__ == "__main__":
    me = sys.argv[1]
    A2AServer(agent_factory=lambda context_id: new_agent(me), port=CHARACTERS[me]["port"]).serve(log_level="warning")
