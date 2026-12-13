#!/usr/bin/env bash
# Start Palm Harbor. Ctrl+C stops everything.
#   ./run.sh               world (MCP) + game + every character as its own A2A server
#   ./run.sh none          world + game only: characters run inside the game server from npc.py
#   ./run.sh tony rosa     world + game + only these characters as A2A servers
cd "$(dirname "$0")"
DEFAULT=all
UV="${UV:-$HOME/.local/bin/uv}"
LOGS=logs; [ -d ../work ] && LOGS=../work/logs; mkdir -p $LOGS
for p in 8080 $(seq 9001 9020) 8000; do lsof -ti tcp:$p | xargs kill 2>/dev/null; done
trap 'kill $(jobs -p) 2>/dev/null' EXIT
"$UV" run -q python world.py > $LOGS/world.log 2>&1 &
sleep 2
WHO="${*:-$DEFAULT}"
[ "$WHO" = all ] && WHO="$("$UV" run -q python -c "from characters import CHARACTERS; print(*CHARACTERS)")"
[ "$WHO" = none ] && WHO=""
for npc in $WHO; do "$UV" run -q python npc.py $npc > $LOGS/$npc.log 2>&1 & done
[ -n "$WHO" ] && sleep 4
echo "Palm Harbor is open: http://127.0.0.1:8000   (A2A servers: ${WHO:-none}; logs in work/logs/)"
"$UV" run -q python game_server.py 2>&1 | tee $LOGS/game.log
