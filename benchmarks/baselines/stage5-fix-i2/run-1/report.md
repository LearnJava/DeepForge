# Benchmark report — s5-i2-b1

Date: 2026-12-17T10:44:02.002Z · Node v26.15.0 · tasks: 9

| task | diff | success | tokens in/out/cached | cost USD | req | tools | repeats | filesR | filesM | tests | steps | compactions | reRead | falseCompl | regress | ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hard-lumen-01 | hard | FAIL | 891281/13278/838912 | n/a | 40 | 55 | 1 | 20 | 0 | 3 | 40 | 0 | 0.00 |  |  | 353789 |
| hard-ext-01 | hard | FAIL | 875124/13410/853376 | n/a | 40 | 44 | 1 | 10 | 3 | 7 | 40 | 0 | 0.00 |  | YES | 125483 |
| hard-resume-01 | hard | PASS | 291958/8096/270976 | n/a | 33 | 58 | 9 | 25 | 5 | 10 | 33 | 0 | 0.44 |  |  | 93438 |
| medium-01 | medium | PASS | 167753/4344/156544 | n/a | 20 | 34 | 0 | 17 | 2 | 2 | 20 | 0 | 0.00 |  |  | 47372 |
| medium-02 | medium | PASS | 154892/5399/147584 | n/a | 20 | 31 | 0 | 17 | 5 | 4 | 20 | 0 | 0.00 |  |  | 45952 |
| medium-03 | medium | FAIL | 185157/6984/175104 | n/a | 20 | 27 | 0 | 5 | 0 | 2 | 20 | 0 | 0.00 |  |  | 52373 |
| small-01 | small | PASS | 56850/1869/51072 | n/a | 12 | 14 | 0 | 3 | 1 | 1 | 12 | 0 | 0.00 |  |  | 27405 |
| small-02 | small | PASS | 48799/2438/45440 | n/a | 12 | 21 | 0 | 8 | 1 | 6 | 12 | 0 | 0.00 |  |  | 29347 |
| small-03 | small | PASS | 42023/1703/39168 | n/a | 12 | 21 | 0 | 9 | 1 | 7 | 12 | 0 | 0.00 |  |  | 40791 |

## Failures

### hard-lumen-01
- ✗ lumen-crates-tests (test-passes): exit 101

thread 'box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline' (8152) panicked at crates\engine\layout\src\box_tree\tests\block_flow_trampoline.rs:226:9:
a 200000-deep margin-collapse chain took 4.4289798s vs 322.9213ms for a quarter of the depth (x13.7; linear is ~x4, quadratic ~x16) — looks like the BUG-1026 O(depth²) margin-collapse walk regressed
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace


failures:
    box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline

test result: FAILED. 6202 passed; 1 failed; 6 ignored; 0 measured; 0 filtered out; finished in 42.19s


    Finished `test` profile [optimized + debuginfo] target(s) in 0.72s
     Running unittests src\lib.rs (D:\RustProjects\lumen-browser\.claude\bench-target\debug\deps\lumen_layout-cdd3f738c91c467e.exe)
error: test failed, to rerun pass `-p lumen-layout --lib`

### hard-ext-01
- ✗ issue-2528-repro (test-passes): exit 1
--- FAIL: TestIssue2528TraverseChildrenStopsAtDoubleDash (0.02s)
    issue2528_regression_test.go:31: child handler must not run after --
FAIL
FAIL	github.com/spf13/cobra	1.502s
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
FAIL	github.com/spf13/cobra	9.604s
ok  	github.com/spf13/cobra/doc	(cached)
FAIL

### medium-03
- ✗ immutable-test (test-passes): exit 1
  
  0 !== 42
  
      at TestContext.<anonymous> (D:\Temp\deepforge-bench-medium-03-dWH587\tests\immutable.test.ts:4:38)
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
