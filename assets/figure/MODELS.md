# The practice figures

`woman.vrm` (the default) and `man.vrm` are pixiv's VRoid Studio sample
models `HairSample_Female` and `HairSample_Male`, dressed for Practice.
Tai Chi, Sun Salutation and Workout open them by path with `ziran/assets` and draw them with
`SkinnedModel` from `ziran/three`; the natives in `figure/` pose them from
the course timeline or the Workout keyframes (`figure/vrm.c`).

- Licence: CC0 1.0. Each file's VRM metadata says `"licenseName": "CC0"`,
  `"commercialUssageName": "Allow"` and `"allowedUserName": "Everyone"`.
  pixiv's list of VRoid Studio sample models says of these: "The CC license
  for these models is CC0. This model can be edited and used freely.
  Copyright is waived, and there is no particular limit when using them."
  No attribution is needed.
- Source: pixiv's VRoid Studio sample models, mirrored unchanged at
  <https://github.com/madjin/vrm-samples> (`vroid/beta/HairSample_Female.vrm`
  and `vroid/beta/HairSample_Male.vrm`). Original SHA-256:
  - woman: `adfd242317aaabc773f31f7fff7b013979fbb5baa47e97427a78913d9cb4e979`
  - man: `7aeca142dabbc26ba0f5b9c998c8f3cb6df341287d67788427ac837223785a3f`
- Files here, SHA-256:
  - `woman.vrm`: `6395e121c2610e423ec2a715308812cd89850753083e632528b9ca6cdef27032`
  - `man.vrm`: `be8dd8ae2711206635633fca8b66a50da3376d0956802c9dd92508be60bb531f`
- Format: VRM 0.x (glTF 2.0 binary with the `VRM` extension), PNG
  textures and the VRM humanoid skeleton.
- Packaged apps get smaller copies from `figure/pack-models.py`. They hold only the
  textures that are drawn, and the body image at 1024 pixels
  (`figure/woman-body.png`, `figure/man-body.png`, averaged from the 2048 pixel ones).

## Wardrobe

Both figures retain their rig and bare feet with toes. The woman wears a
jade and gold lotus comb attached to the head joint. Matte linen meshes replace the sample clothes, and each practice
hides the meshes of the other wardrobe (`runners/figure.tsx`).

| Mesh | Woman | Man |
| --- | --- | --- |
| `PracticeClothing`, `PracticeWrapFacings` | Wrap top with crossed facings and sash | Cross-collar tunic and relaxed trousers |
| `PracticeSkirt` | Flared skirt | — |
| `PracticeTaiChiTrousers` | Ankle-length linen trousers | — |
| `PracticeTrainingBody` | Training top and leggings, with her body | T-shirt, with his body |
| `PracticeTrainingTrousers` | — | Tapered athletic trousers |

Tai Chi shows the wrap; the woman wears her trousers instead of the skirt.
Workout and Sun Salutation hide `Body.baked` and the wrap and show the training meshes.

The default model retains the three authored ponytail meshes. Four new joints
along the locks let them hang under gravity when the head tilts. The man's training trousers blend the centre seam into both thighs through a fold.
Reproduce both from the original dressed figures with
`python3 figure/refine-rig.py ORIGINAL_FIGURE_DIRECTORY assets/figure`.
Then run `python3 figure/style-guide.py` with NumPy once per file, passing
`assets/figure/woman.vrm` and `assets/figure/man.vrm` in turn.
It bakes the review’s expression, chestnut highlights, fabric folds and lotus
into portable glTF geometry. The man has a swept fringe, a blue jersey with
gold trim and a linen Tai Chi wrap. Scene lights stay live as the guides turn.
Both authoring steps check their input hashes before writing.

For Android, `figure/pack-models.py` copies each rig, mesh and sampled texture
into an application VRM. It excludes the gallery thumbnail, unused wardrobe
textures and shader maps that `SkinnedModel` never reads. The full authoring
files remain in `assets/figure`.
