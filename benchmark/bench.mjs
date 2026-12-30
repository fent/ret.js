import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withCodSpeed } from '@codspeed/tinybench-plugin';
import { Bench } from 'tinybench';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CASES = [
  { name: 'literal', pattern: 'walnuts' },
  { name: 'alternation', pattern: '(?:foo|bar|baz){1,3}(qux|quux)' },
  {
    name: 'named-group',
    pattern: '(?<year>\\d{4})-(?<month>\\d{2})-(?<day>\\d{2})',
  },
  {
    name: 'path-like',
    pattern: '^(?:\\/(?:[A-Za-z0-9._~-]|%[0-9A-Fa-f]{2}){1,64}){1,24}\\/?$',
  },
  {
    name: 'email-like',
    pattern:
      '^(?:[A-Za-z0-9_+.-]{1,64})@(?:[A-Za-z0-9-]{1,63}\\.){1,8}[A-Za-z]{2,24}$',
  },
  {
    name: 'class-heavy',
    pattern:
      '^(?:[A-Za-z0-9_./-]{3,32}|\\[(?:\\d{1,3}\\.){3}\\d{1,3}\\])(?:,(?:[A-Za-z0-9_./-]{3,32}|\\[(?:\\d{1,3}\\.){3}\\d{1,3}\\])){0,50}$',
  },
  {
    name: 'dense-sets',
    pattern: '^(?:[\\w.-]{1,16}:[^\\s\\]]{1,32};?){1,40}$',
  },
  {
    name: 'backrefs',
    pattern: '<(\\w+)>(?:[^<]|<(?!\\/\\1>))*<\\/\\1>',
  },
  {
    name: 'unicode',
    pattern: '^[\\p{Letter}\\P{Script=Greek}😀-🙏]+\\u{1F600}$',
    flags: 'u',
  },
];

// In CodSpeed simulation mode each task runs once under Valgrind, so batch fast
// sub-microsecond calls to reduce single-call JIT/syscall noise.
const CODSPEED_BATCH = 100;

const geoMean = (values) =>
  Math.exp(values.reduce((sum, v) => sum + Math.log(v), 0) / values.length);

const runBench = async (targetDir, useCodSpeed) => {
  const tokenizer = require(path.resolve(targetDir));
  const { reconstruct } = tokenizer;
  const parsed = CASES.map((c) => ({ ...c, tokens: tokenizer(c.pattern, c.flags) }));

  const bench = useCodSpeed
    ? withCodSpeed(new Bench())
    : new Bench({ time: 200 });

  const wrap = (fn) =>
    useCodSpeed
      ? () => {
          for (let i = 0; i < CODSPEED_BATCH; i++) fn();
        }
      : fn;

  for (const item of parsed) {
    bench.add(`tokenizer: ${item.name}`, wrap(() => tokenizer(item.pattern, item.flags)));
  }
  for (const item of parsed) {
    bench.add(`reconstruct: ${item.name}`, wrap(() => reconstruct(item.tokens)));
  }
  for (const item of parsed) {
    bench.add(
      `roundtrip: ${item.name}`,
      wrap(() => reconstruct(tokenizer(item.pattern, item.flags))),
    );
  }

  await bench.run();
  return bench;
};

const summarizeSuites = (bench) => {
  const bySuite = { tokenizer: [], reconstruct: [], roundtrip: [] };
  for (const task of bench.tasks) {
    const suite = task.name.split(':')[0];
    if (bySuite[suite] && task.result?.throughput?.mean) {
      bySuite[suite].push(task.result.throughput.mean);
    }
  }
  return {
    tokenizer: geoMean(bySuite.tokenizer),
    reconstruct: geoMean(bySuite.reconstruct),
    roundtrip: geoMean(bySuite.roundtrip),
  };
};

const resolveCommits = (repoDir, spec) => {
  const git = (args) =>
    execFileSync('git', args, { cwd: repoDir, encoding: 'utf8' }).trim();
  if (spec.includes('..')) {
    const baseSha = git(['rev-parse', spec.split('..')[0]]);
    const rangeShas = git(['rev-list', '--reverse', spec])
      .split('\n')
      .filter(Boolean);
    return [baseSha, ...rangeShas];
  }
  return spec.split(',').map((ref) => git(['rev-parse', ref.trim()]));
};

const runCommitComparison = (repoDir, spec) => {
  const commits = resolveCommits(repoDir, spec);
  const worktreeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ret-bench-wt-'));
  const nmCacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ret-bench-nm-'));
  const wtNm = path.join(worktreeDir, 'node_modules');
  const results = [];
  let activeLockHash = null;

  try {
    execFileSync(
      'git',
      ['worktree', 'add', '--detach', worktreeDir, commits[0]],
      { cwd: repoDir, stdio: 'pipe' },
    );

    for (const sha of commits) {
      const shortSha = sha.slice(0, 7);
      const subject = execFileSync('git', ['log', '-1', '--format=%s', sha], {
        cwd: repoDir,
        encoding: 'utf8',
      }).trim();

      process.stderr.write(`▶ Benchmarking ${shortSha} ${subject}...\n`);
      execFileSync('git', ['checkout', '--force', '--detach', sha], {
        cwd: worktreeDir,
        stdio: 'pipe',
      });

      const lockHash = crypto
        .createHash('sha1')
        .update(fs.readFileSync(path.join(worktreeDir, 'package-lock.json')))
        .digest('hex')
        .slice(0, 12);

      if (activeLockHash !== lockHash) {
        if (activeLockHash && fs.existsSync(wtNm)) {
          fs.renameSync(wtNm, path.join(nmCacheDir, activeLockHash));
        }
        const cachedNm = path.join(nmCacheDir, lockHash);
        if (fs.existsSync(cachedNm)) {
          fs.renameSync(cachedNm, wtNm);
        } else {
          execFileSync(
            'npm',
            ['ci', '--prefer-offline', '--no-audit', '--no-fund'],
            { cwd: worktreeDir, stdio: 'pipe' },
          );
        }
        activeLockHash = lockHash;
      }

      execFileSync('npm', ['run', 'build'], {
        cwd: worktreeDir,
        stdio: 'pipe',
      });

      const out = execFileSync(
        process.execPath,
        [__filename, `--target=${worktreeDir}`, '--json'],
        { cwd: repoDir, encoding: 'utf8' },
      );

      results.push({ sha: shortSha, subject, suites: JSON.parse(out) });
    }
  } finally {
    try {
      execFileSync('git', ['worktree', 'remove', '--force', worktreeDir], {
        cwd: repoDir,
        stdio: 'pipe',
      });
    } catch {
      fs.rmSync(worktreeDir, { recursive: true, force: true });
    }
    fs.rmSync(nmCacheDir, { recursive: true, force: true });
  }

  const fmt = (n) => Math.round(n).toLocaleString('en-US');
  const base = results[0];
  console.log(
    '\n| Commit | Tokenizer geomean (ops/s) | vs base | Reconstruct geomean | Roundtrip geomean | vs base | Subject |',
  );
  console.log('| --- | ---: | ---: | ---: | ---: | ---: | --- |');
  for (const r of results) {
    const tDelta =
      r === base
        ? 'base'
        : `${(r.suites.tokenizer / base.suites.tokenizer).toFixed(2)}x`;
    const rtDelta =
      r === base
        ? 'base'
        : `${(r.suites.roundtrip / base.suites.roundtrip).toFixed(2)}x`;
    console.log(
      `| ${r.sha} | ${fmt(r.suites.tokenizer)} | ${tDelta} | ${fmt(r.suites.reconstruct)} | ${fmt(r.suites.roundtrip)} | ${rtDelta} | ${r.subject} |`,
    );
  }
};

const main = async () => {
  const args = process.argv.slice(2);
  const repoDir = path.resolve(__dirname, '..');
  const commitsArg = args.find((a) => a.startsWith('--commits='));

  if (commitsArg) {
    runCommitComparison(repoDir, commitsArg.slice('--commits='.length));
    return;
  }

  const targetArg = args.find((a) => a.startsWith('--target='));
  const targetDir = targetArg ? targetArg.slice('--target='.length) : repoDir;
  const useCodSpeed = args.includes('--codspeed');
  const bench = await runBench(targetDir, useCodSpeed);

  if (args.includes('--json')) {
    console.log(JSON.stringify(summarizeSuites(bench)));
    return;
  }
  console.table(bench.table());
};

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
