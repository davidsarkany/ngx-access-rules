# Benchmark results

Run `npm run build:lib` then `npm run benchmark`. Median elapsed milliseconds over five samples after one warm-up, Node v24.22.0 on win32 x64, Angular production mode, JIT with jsdom. Async callbacks return resolved promises. These are local measurements, not browser latency guarantees.

| Operation | Median (ms) |
|---|---:|
| Replace 100 direct grants | 0.13 |
| 1000 checks against 100 grants | 1.07 |
| Replace 1000 direct grants | 0.22 |
| 1000 checks against 1000 grants | 1.20 |
| Replace 10000 direct grants | 1.53 |
| 1000 checks against 10000 grants | 0.53 |
| 100 checks, 50 nested operators | 10.00 |
| 100 parallel async checks | 3.72 |
| 100 directives: logout, restore and render | 22.29 |
| 1000 directives: logout, restore and render | 109.94 |
