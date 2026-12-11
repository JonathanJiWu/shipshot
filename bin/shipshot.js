#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { commandOf, main, wantsProxy } from '../src/cli.js';

const argv = process.argv.slice(2);

// Node's fetch ignores HTTPS_PROXY unless NODE_USE_ENV_PROXY=1 is set when Node starts, so the
// commands that call GitHub run again with it where a proxy is set (as in cloud sessions).
if (['check', 'mark', 'new'].includes(commandOf(argv) ?? '') && wantsProxy()) {
  const child = spawn(process.execPath, ['--disable-warning=UNDICI-EHPA', ...process.execArgv, process.argv[1], ...argv], {
    stdio: 'inherit',
    env: { ...process.env, NODE_USE_ENV_PROXY: '1' },
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
  child.on('exit', (code, signal) => {
    if (signal) {
      process.removeAllListeners(signal);
      process.kill(process.pid, signal);
    } else process.exitCode = code ?? 1;
  });
} else {
  main(argv).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(error);
      process.exitCode = 1;
    },
  );
}
