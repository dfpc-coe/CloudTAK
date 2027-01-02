/**
 * Preloaded by the test scripts: keep results from being lost with --test-force-exit
 *
 * Each test file is a process which reports to the runner over a pipe. --test-force-exit ends it while results can still be
 * queued for a runner that is busy, and they are dropped without a word: fewer tests are counted and the run can still pass
 * (https://github.com/nodejs/node/issues/64833). A blocking pipe has everything written before the exit. The flag stays,
 * as test files which leave a handle open never end without it.
 *
 * Seen with Node 24.24.0 and 26.15.0, not with 26.15.1. Remove this once every Node in use is free of it
 */
if (process.env.NODE_TEST_CONTEXT === 'child-v8') process.stdout._handle?.setBlocking?.(true);
