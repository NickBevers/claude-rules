# Android capture

Read this when the device is a connected Android phone or an emulator.

```sh
export REVIEW_DIR=<workspace>/rounds/<date>   # see step 0
source "$SKILL"/scripts/android.sh
adb shell svc power stayon usb      # restore with: adb shell svc power stayon false
```

- Find labels with `labels`, then use `tap_text "<label>"`. Avoid raw
  coordinates except for swipes.
- Run `front` before each batch and after anything that could leave the app.
  If another app is in front, stop: either Back left the app, or the person
  picked up the phone. Never touch a phone the person is using. Tell them and
  wait.
- Back on a root screen leaves the app. Use the app's own close or collapse
  buttons where you can.
- Use `shot_new <name>` instead of `shot`. It refuses a capture that is
  identical to the previous one. A "scrolled" capture that matches the first
  one means the page was too short to scroll, or the swipe started on
  something that took the gesture. Find out which before moving on.
- Check captures as you go with `preview <name>` and look at the small copy.
  Delete any capture that shows the wrong screen, and redo it.
- Before opening the board, run `dupes` and remove every duplicate it lists.
- Check that each screen's content is realistic. A page that is empty or short
  because the test data is thin (no history, no playlists) hides layout
  issues. Say so, and offer to create safe test data first.
- Note small issues you notice while capturing. They go in your summary.
