# Benchmark report — baseline-run1-lumen

Date: 2026-12-16T14:07:09.678Z · Node v26.13.0 · tasks: 1

| task | diff | success | tokens in/out/cached | cost USD | req | tools | repeats | filesR | filesM | tests | steps | compactions | reRead | falseCompl | regress | ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hard-lumen-01 | hard | FAIL | 2009151/10809/1938048 | n/a | 37 | 45 | 0 | 15 | 0 | 5 | 37 | 0 | 0.00 |  |  | 1450733 |

## Failures

### hard-lumen-01
- ✗ lumen-crates-tests (test-passes): exit 101
collapse model ignores empty-cells: empty cell bg stays
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace


failures:
    display_list::text_and_images::empty_cells_hide_ignored_under_border_collapse

test result: FAILED. 1547 passed; 1 failed; 4 ignored; 0 measured; 0 filtered out; finished in 41.18s


    Finished `test` profile [optimized + debuginfo] target(s) in 0.88s
     Running unittests src\lib.rs (target\debug\deps\lumen_layout-cdd3f738c91c467e.exe)
     Running tests\all.rs (target\debug\deps\all-e74da2451fc7850f.exe)
     Running unittests src\lib.rs (target\debug\deps\lumen_paint-33e06f8037571aec.exe)
error: test failed, to rerun pass `-p lumen-paint --lib`
