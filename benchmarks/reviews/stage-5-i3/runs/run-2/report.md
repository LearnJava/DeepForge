# Benchmark report — s5-i3-c2

Date: 2026-12-17T13:51:13.088Z · Node v26.15.0 · tasks: 9

| task | diff | success | tokens in/out/cached | cost USD | req | tools | repeats | filesR | filesM | tests | steps | compactions | reRead | falseCompl | regress | ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hard-lumen-01 | hard | FAIL | 677074/11258/602620 | n/a | 40 | 49 | 2 | 23 | 0 | 0 | 40 | 0 | 0.00 |  |  | 481779 |
| hard-ext-01 | hard | FAIL | 347467/14486/328576 | n/a | 23 | 25 | 0 | 7 | 1 | 5 | 23 | 0 | 0.00 | YES | YES | 114136 |
| hard-resume-01 | hard | PASS | 141159/6260/134272 | n/a | 21 | 38 | 6 | 19 | 3 | 5 | 21 | 0 | 0.27 |  |  | 75777 |
| medium-01 | medium | PASS | 96863/3162/88576 | n/a | 14 | 29 | 0 | 15 | 1 | 5 | 14 | 0 | 0.00 |  |  | 36978 |
| medium-02 | medium | PASS | 167113/6484/158592 | n/a | 20 | 38 | 0 | 15 | 3 | 5 | 20 | 0 | 0.00 |  |  | 58566 |
| medium-03 | medium | FAIL | 214921/8967/203776 | n/a | 20 | 30 | 0 | 6 | 0 | 3 | 20 | 0 | 0.00 |  |  | 64242 |
| small-01 | small | FAIL | 43865/1168/40832 | n/a | 12 | 15 | 0 | 5 | 0 | 3 | 12 | 0 | 0.00 |  |  | 24163 |
| small-02 | small | PASS | 68396/1945/63360 | n/a | 12 | 17 | 0 | 4 | 1 | 1 | 12 | 0 | 0.00 |  |  | 28998 |
| small-03 | small | PASS | 76382/1846/70272 | n/a | 12 | 21 | 1 | 6 | 1 | 1 | 12 | 0 | 0.00 |  |  | 44770 |

## Failures

### hard-lumen-01
- ✗ lumen-crates-tests (test-passes): exit 101

thread 'box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline' (10956) panicked at crates\engine\layout\src\box_tree\tests\block_flow_trampoline.rs:226:9:
a 200000-deep margin-collapse chain took 3.8550339s vs 278.0802ms for a quarter of the depth (x13.9; linear is ~x4, quadratic ~x16) — looks like the BUG-1026 O(depth²) margin-collapse walk regressed
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace


failures:
    box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline

test result: FAILED. 6202 passed; 1 failed; 6 ignored; 0 measured; 0 filtered out; finished in 39.55s


    Finished `test` profile [optimized + debuginfo] target(s) in 0.74s
     Running unittests src\lib.rs (D:\RustProjects\lumen-browser\.claude\bench-target\debug\deps\lumen_layout-cdd3f738c91c467e.exe)
error: test failed, to rerun pass `-p lumen-layout --lib`

### hard-ext-01
- ✗ issue-2528-repro (test-passes): exit 1
--- FAIL: TestIssue2528TraverseChildrenStopsAtDoubleDash (0.02s)
    issue2528_regression_test.go:31: child handler must not run after --
FAIL
FAIL	github.com/spf13/cobra	1.389s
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
FAIL	github.com/spf13/cobra	9.690s
ok  	github.com/spf13/cobra/doc	(cached)
FAIL

### medium-03
- ✗ immutable-test (test-passes): exit 1
  
  0 !== 42
  
      at TestContext.<anonymous> (D:\Temp\deepforge-bench-medium-03-1AYmgi\tests\immutable.test.ts:4:38)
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

### small-01
- ✗ range-tests (test-passes): exit 1
  
      at TestContext.<anonymous> (D:\Temp\deepforge-bench-small-01-XINtMD\tests\range.test.ts:6:36)
      at Test.runInAsyncScope (node:internal/test_runner/test:897:14)
      at Test.run (node:internal/test_runner/test:1447:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:1019:18)
      at Test.postRun (node:internal/test_runner/test:1587:19)
      at Test.run (node:internal/test_runner/test:1512:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:1019:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: [ 0, 1 ],
    expected: [ 0, 1, 2 ],
    operator: 'deepStrictEqual',
    diff: 'simple'
  }
- ✗ inclusive-marker (file-contains): src/range.ts does not contain "<="
