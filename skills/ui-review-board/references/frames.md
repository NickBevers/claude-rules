# Apps that draw their own frames (TV, embedded, games)

Prefer the app's own off-screen backend over photographing a screen. If the
app can render into memory or to an image (a test backend, a development
window), capture from there at the real output size, usually 1920 by 1080 for
a TV.

- If no capture command exists yet, add a small one in the project, kept out
  of the shipped build or behind a development flag. It starts the app with
  the image backend and fake services, plays a list of input actions (up,
  down, ok, back) and writes a PNG after each named step. Follow the project's
  rules for this: its own branch and PR, or a script outside the repo if the
  person prefers.
- Use fake or recorded data that looks real: full rows, long titles, missing
  posters, an empty section.
- A capture from a real TV (HDMI grabber, phone photo) is a last resort. Say
  so, because colours and scaling will differ.
