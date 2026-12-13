# The practice figures

`woman.vrm` (the default) and `man.vrm` are pixiv's VRoid Studio sample
models `HairSample_Female` and `HairSample_Male`, dressed for Practice.
Tai Chi and Workout open them by path with `ziran/assets` and draw them with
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
  - `woman.vrm`: `769a7d17869008830278c4b9339d94e00a7cde847eb12a76933e98ae4fe28496`
  - `man.vrm`: `bca20c02c97132fac67afe6e94015e12b85602576ac77a05bf59d746745c3086`
- Format: VRM 0.x (glTF 2.0 binary with the `VRM` extension), PNG
  textures and the VRM humanoid skeleton.

## Wardrobe

Both figures keep their original face, hair, skeleton and bare feet with
toes. Matte linen meshes replace the sample clothes, and each practice
hides the meshes of the other wardrobe (`runners/figure.tsx`).

| Mesh | Woman | Man |
| --- | --- | --- |
| `PracticeClothing`, `PracticeWrapFacings` | Wrap top with crossed facings and sash | Cross-collar tunic and relaxed trousers |
| `PracticeSkirt` | Flared skirt | — |
| `PracticeTaiChiTrousers` | Ankle-length linen trousers | — |
| `PracticeTrainingBody` | Training top and leggings, with her body | T-shirt, with his body |
| `PracticeTrainingTrousers` | — | Tapered athletic trousers |

Tai Chi shows the wrap; the woman wears her trousers instead of the skirt.
The Workout hides `Body.baked` and the wrap and shows the training meshes.
