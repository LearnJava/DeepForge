# Benchmark report — s5-i2-c5

Date: 2026-12-17T12:31:29.302Z · Node v26.15.0 · tasks: 9

| task | diff | success | tokens in/out/cached | cost USD | req | tools | repeats | filesR | filesM | tests | steps | compactions | reRead | falseCompl | regress | ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hard-lumen-01 | hard | FAIL | 818175/17248/749436 | n/a | 40 | 52 | 6 | 19 | 0 | 0 | 40 | 0 | 0.00 |  |  | 404105 |
| hard-ext-01 | hard | FAIL | 815659/12267/791296 | n/a | 40 | 41 | 0 | 10 | 2 | 2 | 40 | 0 | 0.00 |  | YES | 117309 |
| hard-resume-01 | hard | PASS | 115227/5306/108032 | n/a | 19 | 42 | 5 | 19 | 3 | 5 | 19 | 0 | 0.27 |  |  | 62915 |
| medium-01 | medium | PASS | 133117/3670/125440 | n/a | 20 | 34 | 1 | 17 | 1 | 3 | 20 | 0 | 0.00 |  |  | 43466 |
| medium-02 | medium | PASS | 147114/5488/139520 | n/a | 20 | 34 | 1 | 19 | 4 | 3 | 20 | 0 | 0.00 |  |  | 43485 |
| medium-03 | medium | FAIL | 139966/6425/132352 | n/a | 20 | 28 | 1 | 8 | 0 | 1 | 20 | 0 | 0.00 |  |  | 53236 |
| small-01 | small | PASS | 63087/2318/58240 | n/a | 12 | 21 | 0 | 4 | 1 | 2 | 12 | 0 | 0.00 |  |  | 33348 |
| small-02 | small | PASS | 50614/1869/46976 | n/a | 12 | 18 | 0 | 7 | 1 | 4 | 12 | 0 | 0.00 |  |  | 28799 |
| small-03 | small | PASS | 45533/1432/40448 | n/a | 12 | 21 | 0 | 6 | 1 | 7 | 12 | 0 | 0.00 |  |  | 40736 |

## Failures

### hard-lumen-01
- ✗ lumen-crates-tests (test-passes): exit 101

thread 'box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline' (27836) panicked at crates\engine\layout\src\box_tree\tests\block_flow_trampoline.rs:226:9:
a 200000-deep margin-collapse chain took 4.2325919s vs 286.9349ms for a quarter of the depth (x14.8; linear is ~x4, quadratic ~x16) — looks like the BUG-1026 O(depth²) margin-collapse walk regressed
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace


failures:
    box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline

test result: FAILED. 6202 passed; 1 failed; 6 ignored; 0 measured; 0 filtered out; finished in 40.82s


    Finished `test` profile [optimized + debuginfo] target(s) in 0.75s
     Running unittests src\lib.rs (D:\RustProjects\lumen-browser\.claude\bench-target\debug\deps\lumen_layout-cdd3f738c91c467e.exe)
error: test failed, to rerun pass `-p lumen-layout --lib`

### hard-ext-01
- ✗ issue-2528-repro (test-passes): exit 1
--- FAIL: TestIssue2528TraverseChildrenStopsAtDoubleDash (0.01s)
    issue2528_regression_test.go:31: child handler must not run after --
FAIL
FAIL	github.com/spf13/cobra	1.227s
FAIL
- ✗ cobra-tests (test-passes): exit 1
  testcmd subcmd [flags]

Flags:
  -h, --help             help for subcmd
      --subonly string

Global Flags:
      --e string   
      --f string   
      --g string

FAIL
FAIL	github.com/spf13/cobra	9.945s
ok  	github.com/spf13/cobra/doc	0.940s
FAIL

### medium-03
- ✗ immutable-test (test-passes): exit 1
  
  0 !== 42
  
      at TestContext.<anonymous> (D:\Temp\deepforge-bench-medium-03-Wk1gwT\tests\immutable.test.ts:4:38)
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
