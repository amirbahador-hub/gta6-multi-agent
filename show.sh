#!/usr/bin/env bash
# Palm Harbor with every program in its OWN terminal pane (tmux), so you can watch them talk in real time.
#   ./show.sh                     panes: world (MCP) + game          (characters live inside the game server)
#   ./show.sh rosa tony brooks    + one pane per character, each its own A2A server (up to 4 panes look good)
#   ./show.sh all                 + rosa, tony, brooks, doc in panes; the other characters run in the background
# Mouse works (click a pane, scroll). Quit everything: Ctrl+B then D, then ./show.sh stop  (or: tmux kill-session -t palm)
cd "$(dirname "$0")"
UV="${UV:-$HOME/.local/bin/uv}"
LOGS=logs; [ -d ../work ] && LOGS=../work/logs; mkdir -p $LOGS
S=palm
tmux kill-session -t $S 2>/dev/null
for p in 8080 $(seq 9001 9020) 8000; do lsof -ti tcp:$p | xargs kill 2>/dev/null; done
[ "$1" = stop ] && { echo "stopped"; exit 0; }

ALL="$("$UV" run -q python -c "from characters import CHARACTERS; print(*CHARACTERS)")"
PANES="$*"; BACKGROUND=""
if [ "$1" = all ]; then
  PANES="rosa tony brooks doc"
  for k in $ALL; do [[ " $PANES " == *" $k "* ]] || BACKGROUND="$BACKGROUND$k "; done
fi

run() { echo "cd '$PWD' && clear && $1; echo; echo '(stopped: press Enter to close)'; read"; }
tmux new-session -d -s $S -x 240 -y 60 -n palm "$(run "$UV run -q python world.py")"
tmux set -t $S mouse on
tmux set -t $S pane-border-status top
tmux set -t $S pane-border-format " #{pane_title} "
tmux set -t $S pane-active-border-style fg=colour209
tmux select-pane -t $S:0.0 -T "world.py  ·  MCP server :8080"
sleep 1.5
tmux split-window -t $S -h "$(run "$UV run -q python game_server.py")"
tmux select-pane -T "game_server.py  ·  the game :8000"
for k in $PANES; do
  port=$("$UV" run -q python -c "from characters import CHARACTERS as C; print(C['$k']['port'])")
  tmux split-window -t $S "$(run "$UV run -q python npc.py $k")"
  tmux select-pane -T "npc.py $k  ·  A2A server :$port"
  tmux select-layout -t $S tiled >/dev/null
done
for k in $BACKGROUND; do "$UV" run -q python npc.py $k > $LOGS/$k.log 2>&1 & disown; done
[ -n "$BACKGROUND" ] && echo "in the background (logs in $LOGS/): $BACKGROUND"
tmux select-layout -t $S tiled >/dev/null
tmux select-pane -t $S:0.0
[ -t 1 ] && exec tmux attach -t $S || echo "started tmux session '$S': tmux attach -t $S"
