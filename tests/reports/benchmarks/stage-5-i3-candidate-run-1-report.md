# Benchmark report — s5-i3-c1

Date: 2026-12-17T13:35:36.110Z · Node v26.15.0 · tasks: 9

| task | diff | success | tokens in/out/cached | cost USD | req | tools | repeats | filesR | filesM | tests | steps | compactions | reRead | falseCompl | regress | ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hard-lumen-01 | hard | FAIL | 827744/13711/741116 | n/a | 40 | 57 | 1 | 21 | 0 | 0 | 40 | 0 | 0.00 |  |  | 285523 |
| hard-ext-01 | hard | PASS | 902191/20409/880000 | n/a | 40 | 47 | 0 | 11 | 3 | 10 | 40 | 0 | 0.00 |  |  | 180387 |
| hard-resume-01 | hard | PASS | 100365/3873/93568 | n/a | 19 | 35 | 5 | 20 | 3 | 4 | 19 | 0 | 0.44 |  |  | 53592 |
| medium-01 | medium | PASS | 156942/6798/147328 | n/a | 20 | 33 | 0 | 15 | 2 | 5 | 20 | 0 | 0.00 |  |  | 50093 |
| medium-02 | medium | PASS | 141363/5719/133888 | n/a | 20 | 34 | 0 | 16 | 4 | 4 | 20 | 0 | 0.00 |  |  | 44149 |
| medium-03 | medium | FAIL | 90723/4642/85632 | n/a | 17 | 24 | 0 | 5 | 0 | 5 | 17 | 0 | 0.00 | YES |  | 50495 |
| small-01 | small | PASS | 49256/2671/42880 | n/a | 9 | 14 | 0 | 3 | 1 | 4 | 9 | 0 | 0.00 |  |  | 30550 |
| small-02 | small | PASS | 64891/2268/58880 | n/a | 12 | 18 | 0 | 8 | 1 | 4 | 12 | 0 | 0.00 |  |  | 33401 |
| small-03 | small | FAIL | 76088/1700/69888 | n/a | 12 | 22 | 0 | 10 | 0 | 2 | 12 | 0 | 0.00 |  |  | 36715 |

## Failures

### hard-lumen-01
- ✗ lumen-crates-tests (test-passes): exit 101

thread 'box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline' (26600) panicked at crates\engine\layout\src\box_tree\tests\block_flow_trampoline.rs:226:9:
a 200000-deep margin-collapse chain took 4.729743s vs 284.3956ms for a quarter of the depth (x16.6; linear is ~x4, quadratic ~x16) — looks like the BUG-1026 O(depth²) margin-collapse walk regressed
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace


failures:
    box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline

test result: FAILED. 6202 passed; 1 failed; 6 ignored; 0 measured; 0 filtered out; finished in 46.97s


    Finished `test` profile [optimized + debuginfo] target(s) in 0.65s
     Running unittests src\lib.rs (D:\RustProjects\lumen-browser\.claude\bench-target\debug\deps\lumen_layout-cdd3f738c91c467e.exe)
error: test failed, to rerun pass `-p lumen-layout --lib`

### medium-03
- ✗ immutable-test (test-passes): exit 1
  
  0 !== 42
  
      at TestContext.<anonymous> (D:\Temp\deepforge-bench-medium-03-TuXbDd\tests\immutable.test.ts:4:38)
      at Test.runInAsyncScope (node:internal/test_runner/test:897:14)
      at Test.run (node:internal/test_runner/test:1447:25)
      at Test.start (node:internal/test_runner/test:1307:17)
      at startSubtestAfterBootstrap (node:internal/test_runner/harness:358:17) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: 0,
    expected: 42,
    operator: 'strictEqual',
    diff: 'simple'
  }

### small-03
- ✗ index-tests (test-passes): exit 1
✖ tests\index.test.ts (138.2638ms)
ℹ tests 1
ℹ suites 0
ℹ pass 0
ℹ fail 1
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 146.9771

✖ failing tests:

test at tests\index.test.ts:1:1
✖ tests\index.test.ts (138.2638ms)
  'test failed'
- ✗ typecheck (command-exits-zero): exit 2
> sample-ts-project@0.1.0 typecheck
> tsc --noEmit -p tsconfig.json

tests/index.test.ts(3,10): error TS2724: '"../src/index.js"' has no exported member named 'parseAge'. Did you mean 'parseAgr'?
