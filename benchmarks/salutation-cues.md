# Sun Salutation cue work

Run `node benchmarks/salutation-cues.mjs 8185ea26` from Practice with both revisions in local Git history. [Raw counts](salutation-cues.jsonl) compare `65d7cba7` with `8185ea26`. Each input lists frame rate, starting and ending seconds per breath, and round count. The runner uses its real rules with a deterministic clock. The test compares the frame and arguments of every voice request and session completion. Each trace finished once at the expected frame.

| Hz | Tempo | Rounds | Cues | Runner String calls before → after | Narration breath progress calls before → after |
|---:|---|---:|---:|---:|---:|
| 58 | 8 to 6 | 2 | 29 | 45,936 → 3 | 10,220 → 0 |
| 60 | 3 to 3 | 2 | 29 | 31,320 → 3 | 6,852 → 0 |
| 120 | 12 to 3 | 12 | 149 | 284,400 → 3 | 69,252 → 0 |

The three remaining conversions select the three introduction cues. The breath bar still computes its progress independently. These are Node operation counts during clock updates. They do not measure render latency, audio output, device memory or phone frame rate.
