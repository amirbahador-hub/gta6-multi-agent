#!/bin/bash
# New take without restarting: the world back to the start + every character forgets everything.
# Then reload the browser tab (Shift+R in the game does both).
curl -s -X POST http://127.0.0.1:8000/api/reset && echo
