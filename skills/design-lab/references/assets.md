# Assets

## Where to get what

| Need | Best source | If that fails |
|---|---|---|
| A real product, place or person | The client's own photos and video | Ask for a shoot list. Never fake it |
| A recognisable 3D object | A licensed model, or image-to-3D from a good reference photo | A photo or pre-rendered video |
| A hero 3D scene | Blender with baked lighting, exported as GLB | Pre-rendered loop or image sequence |
| Abstract depth | Shaders, particles, type in space, displaced photos | Works well in code |
| Icons, patterns, diagrams | SVG | |
| Sound | Licensed track or effect, off by default | Leave it out |

**Allowed as code:** abstract shapes, terrain, particles, light, smoke, fluid, text,
grids, and truly simple objects such as a cable, a record or a flight case.

**Not allowed as code:** people, animals, vehicles, umbrellas, furniture, instruments,
DJ gear, buildings, or anything a visitor compares with the real thing.

## The gate for each 3D object

1. Render it on a plain background from the front, three-quarter and side.
2. Give those images to a fresh agent with no context and ask only "What is this, and
   how professional does it look from 1 to 10?"
3. It passes when the agent names the object without help and scores it 7 or more. Then
   show it to the user, who decides.
4. After two failed tries, use the fallback. Do not keep tweaking geometry.

## 3D pipeline

Reference photo, model, clean up, bake light, compress, look at it on a phone.

- Compress with `npx -y @gltf-transform/cli optimize in.glb out.glb --compress draco
  --texture-compress webp`, then compare it with the original.
- Budget for a whole scene: about 3 MB on phones, 8 MB on desktop, 150k triangles.
  These are starting points, so measure.
- Light with an HDRI or baked light. Default lights on flat materials look cheap.
- Load WebGL after the first paint, pause it off screen, and cap the pixel ratio at 2.

## Sources and licences

Checked on 2026-12-29. Terms change, so open the page again before using something.

| Source | Good for | Terms |
|---|---|---|
| [Poly Haven](https://polyhaven.com/license) | HDRIs, textures, models | CC0. The API has separate terms |
| [Sketchfab](https://sketchfab.com/licenses) | Models | Differs per model. Editorial licences are not for commercial use |
| [Meshy](https://docs.meshy.ai/en) | Text or image to 3D | API needs a Pro plan. Output ownership not confirmed, so check first |
| [Tripo](https://developers.tripo3d.ai/en/terms) | Text or image to 3D | Free plan: Tripo keeps all rights. Paid plan: commercial use |
| [Pixabay](https://pixabay.com/service/license-summary/) | Photo, video, music | Commercial use without credit. Does not guarantee every right is cleared |
| [Freesound](https://freesound.org/help/faq/) | Sound effects | Per sound. Use CC0, or CC BY with credit. Avoid CC BY-NC |
| [Mixkit](https://mixkit.co/license/) | Video, music | A licence per type. Read the one that applies |

## Generating 3D locally

Read from the projects' own docs on 2026-12-29. Nothing here has been run yet, so test
one photo before planning a design around it. `lab.mjs doctor` shows the GPU and its memory.

| Machine | Use |
|---|---|
| NVIDIA with 12 GB, such as an RTX 4070 | Pixal3D in ComfyUI, through [Pixal3D-ComfyUI](https://github.com/Saganaki22/Pixal3D-ComfyUI), with the settings below |
| NVIDIA with 24 GB or more | [TRELLIS.2](https://github.com/microsoft/TRELLIS.2) on Linux, or [Pixal3D](https://github.com/TencentARC/Pixal3D) |
| Apple Silicon with 24 GB or more | TRELLIS.2 through [trellis-mac](https://github.com/shivampkumar/trellis-mac), a community port |

Pixal3D on 12 GB: `vram_mode=hybrid_low_vram`, `pipeline_type=1024_cascade`,
`load_moge=false`, `load_rembg=false`, `camera_mode=manual`, `background_mode=keep_alpha`
with a transparent PNG. If it still runs out of memory, use `naf_mode=fallback_if_missing`.
Its CUDA wheels must match the Python, PyTorch and CUDA versions exactly.

Licences to check before a commercial site uses the result:

- **Hunyuan3D, any version: do not use.** Its licence excludes the EU and the UK, and
  that includes showing its output there.
- **RMBG** background removal is non-commercial. Cut the object out another way and keep
  RMBG off.
- **nvdiffrast** is non-commercial. The official TRELLIS.2 install uses it, and so does
  Pixal3D's, which builds on it. Pixal3D-ComfyUI lists `drtk` for export and leaves
  nvdiffrast out of its required wheels. Do not install it there.
- **DINOv3**, used by both, has its own Meta licence. The user accepts it personally.

Text and logos come out garbled, and thin parts and holes need repair. Expect a base to
clean up in Blender, not a finished hero object. The asset gate still applies.

"No copyright" in a video title is not a licence. Save for every file the source URL,
author, licence and date in `ASSETS.md`, next to the assets.

## Sound

- Never play by itself. Browsers block it and visitors leave.
- Give it a visible button with a label, start muted, and remember the choice.
- Load the audio only after the visitor turns it on.
- Licensed music can still bring public performance fees in some countries. Tell the user
  to check that for a business site.
