#!/system/bin/sh
# Inkweave's pen helper: runs on the tablet as adb's shell user and tells the
# plugin where the pen is during strokes made with the side button held.
#
# Why: Android's WebView takes such a stroke for text selection, and once the
# button is let go it reports nothing until the pen lifts (Chromium's
# StylusTextSelector, bug 40241490), so no page can go on erasing. The pen's
# driver does report it, and only the shell user may read that.
#
# What it can see is kept small on purpose:
# - it opens the pen only, never the keyboard or the touchscreen;
# - it passes on a stroke only if the button was held as the nib came down, so
#   ordinary handwriting in any app is never sent;
# - it listens on 127.0.0.1 only, and answers only a request with its token.
#
#   sh pen-helper.sh start TOKEN PORT [pen name]   replace any running helper
#   sh pen-helper.sh stop
#   sh pen-helper.sh serve TOKEN [pen name]        one connection, run by nc
#
# The stream, one line per report, numbers in hex as the driver gives them:
#   r MAXX MAXY MAXP      the pen's range, first
#   d X Y P | m X Y P     nib down, moved
#   u                     nib lifted (letting the button go is not reported: the stroke goes on)
ME=/data/local/tmp/inkweave-pen.sh
PIDS=/data/local/tmp/inkweave-pen.pid

stop() {
  [ -f "$PIDS" ] || return 0
  read -r old < "$PIDS"
  # Only ever our own process: the number may have been reused since.
  if [ -n "$old" ] && tr '\0' ' ' < "/proc/$old/cmdline" 2>/dev/null | grep -q "$ME serve"; then
    kids=$(pgrep -P "$old")
    kill "$old" 2>/dev/null
    # Each connection and what it started, or the pen would go on being read for nobody.
    for k in $kids; do pkill -P "$k" 2>/dev/null; kill "$k" 2>/dev/null; done
  fi
  rm -f "$PIDS"
}

case "$1" in
start)
  stop
  setsid nc -s 127.0.0.1 -p "$3" -L sh "$ME" serve "$2" "${4:-sec_e-pen}" < /dev/null > /dev/null 2>&1 &
  echo $! > "$PIDS"
  ;;
stop) stop ;;
serve)
  read -r method path _ || exit 0
  while read -r line; do [ "${#line}" -le 1 ] && break; done
  if [ "$method $path" != "GET /$2" ]; then
    printf 'HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n'
    exit 0
  fi
  dev=$(getevent -pl 2>/dev/null | awk -v want="\"$3\"" '/^add device/ { d = $NF } /^ *name:/ { sub(/^ *name: */, ""); if ($0 == want) { print d; exit } }')
  if [ -z "$dev" ]; then
    printf 'HTTP/1.1 404 Not Found\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: 0\r\nConnection: close\r\n\r\n'
    exit 0
  fi
  printf 'HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n'
  getevent -p "$dev" | awk '/0000 +: value/ && !x { x = $0 } /0001 +: value/ && !y { y = $0 } /0018 +: value/ { p = $0 }
    function max(s) { sub(/.*max /, "", s); sub(/,.*/, "", s); return s }
    END { printf "r %x %x %x\n", max(x), max(y), max(p) }'
  # EV_KEY 1: BTN_TOUCH 14a, BTN_STYLUS 14b. EV_ABS 3: X 0, Y 1, PRESSURE 18. EV_SYN 0 ends a report.
  getevent "$dev" | awk '
    $1 == "0003" { if ($2 == "0000") x = $3; else if ($2 == "0001") y = $3; else if ($2 == "0018") p = $3; moved = 1; next }
    $1 == "0001" && $2 == "014b" { held = $3 != "00000000"; next }
    $1 == "0001" && $2 == "014a" { touch = $3 != "00000000"; changed = 1; next }
    $1 == "0000" && $2 == "0000" {
      if (changed && touch && held) { on = 1; print "d", x, y, p; fflush() }
      else if (changed && !touch && on) { on = 0; print "u"; fflush() }
      else if (on && moved) { print "m", x, y, p; fflush() }
      changed = 0; moved = 0
    }' &
  # The plugin hangs up when its window is hidden or closed: stop reading the pen then.
  cat > /dev/null
  pkill -P $$
  ;;
*) echo "usage: start TOKEN PORT [pen name] | stop" ;;
esac
