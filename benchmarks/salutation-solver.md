# Moto ARMv7 joint rotations

Use `benchmarks/salutation-solver.c` with NDK 28.2, API 23 and the physical
Moto e6 play. In a temporary output directory, compile a reference object
from the original implementation, then link both implementations into the
same process. From the Practice checkout with the NDK compiler on PATH and
`out` set to a temporary directory, run

```sh
cc=armv7a-linux-androideabi23-clang
flags='-std=c99 -O2 -fPIC -Ifigure'
rename='-Dtaichi_vrm_pose=reference -Dworkout_vrm_pose=ref_workout -Dtaichi_vrm_bone_names=ref_names -Dbanner_abdomen=ref_abdomen -Dbanner_vrm_pose=ref_banner'
git show 13bfd2bc:figure/vrm.c | "$cc" $flags $rename -x c -c - -o "$out/ref.o"
"$cc" $flags benchmarks/salutation-solver.c "$out/ref.o" figure/vrm.c figure/salutation.c figure/workout.c figure/solve.c figure/timeline.c figure/course.c -lm -o "$out/pair"
```

Run `pair` under the Moto reservation from a unique `/data/local/tmp` path
and remove it afterward. For the assembly-only comparison, compile the
reference from current `figure/vrm.c` with its Android VFP conditional
replaced by `#if 0`. Keep the same compiler flags for both objects.

The program first checks all bytes of 12,480 poses per guide, across both
sides of 12 steps, with an eight-second breath and double-length Plank.
Then it alternates execution order over 200 pairs of 128 solves per guide.
The timed part starts from solved joint positions. It excludes choreography,
JS bindings, rendering and presentation. Times are mean thread CPU µs/pose.

| Reference | Guide | Reference time | Updated time | Faster pairs |
| --- | --- | ---: | ---: | ---: |
| `13bfd2bc` | Default | 8.355 | 6.744 | 200/200 |
| `13bfd2bc` | Second | 7.063 | 5.783 | 200/200 |
| Cached C | Default | 6.989 | 6.759 | 197/200 |
| Cached C | Second | 5.907 | 5.768 | 196/200 |

All pose bytes matched in both comparisons. Linux C also matched the
original for both guides. These savings are too small to account for the
long presentation gaps in Breeze.

### ARMv7 limb composition

Use `555a2c51` for the reference object in the command above. The updated
solver also interleaves the four double-precision accumulators for the
moving arm, leg and hand frames. Each of the 24,960 output poses matched
byte for byte on the Moto. Default guide thread time went from 6.914 to
6.728 µs per solve (192 of 200 pairs faster). The second guide went from
5.906 to 5.742 µs (198 of 200 faster). These savings are less than one
microsecond per frame and cannot explain a 100 ms presentation gap.

### ARMv7 joint offsets

Against `ce0f3b14`, both Moto runs matched 12,480 poses per guide byte for
byte. Rotating moving offsets with three interleaved double accumulators
left constant axes available for C optimization. Thread times varied,
particularly in the first default-guide run. Compare within each pair.

| Run | Guide | Reference µs | Offset assembly µs | Faster pairs |
| --- | --- | ---: | ---: | ---: |
| 1 | Default | 12.932 | 12.639 | 194/200 |
| 1 | Second | 5.779 | 5.670 | 187/200 |
| 2 | Default | 6.752 | 6.734 | 179/200 |
| 2 | Second | 5.775 | 5.726 | 186/200 |
