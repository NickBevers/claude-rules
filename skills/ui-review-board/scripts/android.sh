# Helpers to drive an Android app over adb for the capture pass. Source this file:
#   export REVIEW_DIR=~/path/to/review; source android.sh
# Needs adb with one device. Uses uiautomator to find elements by text or
# content description, so taps don't depend on screen coordinates.
: "${REVIEW_DIR:?Set REVIEW_DIR to the review folder first}"
mkdir -p "$REVIEW_DIR/shots"

# Print the centre "x y" of the first node whose text or content-desc equals $1.
find_text() {
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
  adb exec-out cat /sdcard/ui.xml | python3 -c '
import html, re, sys
want = sys.argv[1]
for m in re.finditer(r"<node [^>]*>", sys.stdin.read()):
    n = m.group(0)
    t = html.unescape(re.search(r" text=\"([^\"]*)\"", n).group(1))
    d = html.unescape(re.search(r"content-desc=\"([^\"]*)\"", n).group(1))
    if want in (t, d):
        a, b, c, e = map(int, re.search(r"bounds=\"\[(\d+),(\d+)\]\[(\d+),(\d+)\]\"", n).groups())
        print((a + c) // 2, (b + e) // 2)
        break
' "$1"
}

# Tap the element labelled $1, retrying while the screen settles. $2 is the wait after.
tap_text() {
  local xy i
  for i in 1 2 3; do xy=$(find_text "$1"); [ -n "$xy" ] && break; sleep 1; done
  if [ -n "$xy" ]; then adb shell input tap $xy; sleep "${2:-2}"; else echo "NOT FOUND: $1"; return 1; fi
}

# List every text and content-desc on screen, to learn labels before tapping.
labels() {
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
  adb exec-out cat /sdcard/ui.xml | grep -o '\(text\|content-desc\)="[^"]\+"'
}

# Which app is in front. Check this before and after each batch: if it isn't
# the app under review, stop. The user may be using the phone, or Back left the app.
front() { adb shell dumpsys activity activities | grep -m1 topResumedActivity; }

shot() { adb exec-out screencap -p > "$REVIEW_DIR/shots/$1.png"; }
scroll_top() { adb shell input swipe 540 600 540 1800 300; sleep 1; }
scroll_down() { adb shell input swipe 540 1700 540 600 400; sleep 1.5; }
long_press() { adb shell input swipe $1 $2 $1 $2 800; sleep 2; }

# A small copy to look at, so checking a capture costs fewer tokens.
preview() { sips -Z 600 "$REVIEW_DIR/shots/$1.png" --out "${TMPDIR:-/tmp}/preview-$1.png" >/dev/null && echo "${TMPDIR:-/tmp}/preview-$1.png"; }

# Capture $1, but refuse it when it is identical to the previous capture. A
# scroll that didn't move, or a page too short to scroll, gives a duplicate.
shot_new() {
  local last; last=$(ls -t "$REVIEW_DIR/shots" 2>/dev/null | grep "\.png$" | head -1); [ -n "$last" ] && last="$REVIEW_DIR/shots/$last"
  shot "$1"
  if [ -n "$last" ] && [ "$(md5 -q "$last" 2>/dev/null || md5sum "$last" | cut -d' ' -f1)" = "$(md5 -q "$REVIEW_DIR/shots/$1.png" 2>/dev/null || md5sum "$REVIEW_DIR/shots/$1.png" | cut -d' ' -f1)" ]; then
    rm "$REVIEW_DIR/shots/$1.png"; echo "SAME AS $(basename "$last"): not kept: $1"
  fi
}

# List groups of identical captures, to clean up before opening the board.
dupes() {
  (cd "$REVIEW_DIR/shots" && for f in *.png; do echo "$( (md5 -q "$f" 2>/dev/null || md5sum "$f" | cut -d' ' -f1) ) $f"; done) \
    | sort | awk '$1==p {print "duplicate:", pf, "=", $2} {p=$1; pf=$2}'
}
