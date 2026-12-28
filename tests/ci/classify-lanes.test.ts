import { describe, expect, it } from 'vitest';
// @ts-expect-error -- the classifier is plain ESM outside the type-checked src/ tree, so it has no types.
import { classifyLanes, runCli } from '../../scripts/ci/classify-lanes.mjs';

type Lanes = { ui: boolean; mobile: boolean };
type ExecGit = (args: string[]) => string;

const classify = classifyLanes as (paths: string[]) => Lanes;
const cli = runCli as (options?: {
  env?: NodeJS.ProcessEnv;
  execGit?: ExecGit;
  write?: (chunk: string) => void;
}) => Lanes;

describe('classifyLanes', () => {
  const cases: Array<{
    name: string;
    paths: string[];
    expected: { ui: boolean; mobile: boolean };
  }> = [
    {
      name: 'a markdown-only documentation diff is unknown and selects both workspace lanes',
      paths: ['documents/specs/member-registrations-api.md', 'README.md'],
      expected: { ui: true, mobile: true },
    },
    {
      name: 'root markdown and policy markdown select both workspace lanes',
      paths: ['AGENTS.md', '.github/merge-policy.md', '.opencode/skills/mock-build/SKILL.md'],
      expected: { ui: true, mobile: true },
    },
    {
      name: 'a ui path requires the UI lane only',
      paths: ['ui/src/pages/Roster.tsx'],
      expected: { ui: true, mobile: false },
    },
    {
      name: 'a mobile path requires the mobile lane only',
      paths: ['mobile/src/features/give/GiveScreen.tsx'],
      expected: { ui: false, mobile: true },
    },
    {
      name: 'mobile/package.json selects the mobile lane only',
      paths: ['mobile/package.json'],
      expected: { ui: false, mobile: true },
    },
    {
      name: 'the mobile mock-claim catalogue selects the mobile lane without forcing UI lanes',
      paths: ['documents/mock-claims/mobile.json'],
      expected: { ui: false, mobile: true },
    },
    {
      name: 'mobile mockups select the mobile lane without forcing UI lanes',
      paths: ['mockups/mobile/home-populated.png'],
      expected: { ui: false, mobile: true },
    },
    {
      name: 'the USSD mock-claim catalogue keeps UI-lane behaviour',
      paths: ['documents/mock-claims/ussd.json'],
      expected: { ui: true, mobile: false },
    },
    {
      name: 'the lockfile is a shared input requiring both lanes',
      paths: ['package-lock.json'],
      expected: { ui: true, mobile: true },
    },
    {
      name: 'a root tsconfig and .nvmrc are shared inputs',
      paths: ['tsconfig.build.json', '.nvmrc'],
      expected: { ui: true, mobile: true },
    },
    {
      name: 'openapi.json is a shared input requiring both lanes',
      paths: ['openapi.json'],
      expected: { ui: true, mobile: true },
    },
    {
      name: 'a mixed docs-plus-ui diff selects both workspace lanes (docs path is unknown)',
      paths: ['documents/lessons.md', 'ui/src/main.tsx'],
      expected: { ui: true, mobile: true },
    },
    {
      name: 'a mixed mobile-plus-ui diff requires both lanes',
      paths: ['mobile/src/features/give/GiveScreen.tsx', 'ui/src/main.tsx'],
      expected: { ui: true, mobile: true },
    },
    {
      name: 'a server source path runs the full verify lane and skips both workspace lanes',
      paths: ['src/x.ts'],
      expected: { ui: false, mobile: false },
    },
    {
      name: 'an unknown path falls back to the full run (both workspace lanes)',
      paths: ['mystery/file.bin'],
      expected: { ui: true, mobile: true },
    },
    {
      name: 'an empty diff is a full run',
      paths: [],
      expected: { ui: true, mobile: true },
    },
    {
      name: 'a workflow file is a shared input requiring both lanes',
      paths: ['.github/workflows/ci.yml'],
      expected: { ui: true, mobile: true },
    },
    {
      name: 'a ui-local markdown file is a UI change',
      paths: ['ui/e2e/baseline/README.md'],
      expected: { ui: true, mobile: false },
    },
    {
      name: 'a desktop mock-claim catalogue runs the UI lane',
      paths: ['documents/mock-claims/x.json'],
      expected: { ui: true, mobile: false },
    },
    {
      name: 'a desktop mock-claim catalogue beside a ui path still selects the UI lane only',
      paths: ['documents/mock-claims/x.json', 'ui/src/app.tsx'],
      expected: { ui: true, mobile: false },
    },
    {
      name: 'the mobile catalogue beside the USSD catalogue selects both lanes',
      paths: ['documents/mock-claims/mobile.json', 'documents/mock-claims/ussd.json'],
      expected: { ui: true, mobile: true },
    },
    {
      name: 'process metadata under documents/agents is unknown and selects both workspace lanes',
      paths: ['documents/agents/seats.json'],
      expected: { ui: true, mobile: true },
    },
  ];

  it.each(cases)('$name', ({ paths, expected }) => {
    expect(classify(paths)).toEqual(expected);
  });
});

describe('runCli', () => {
  it('runs everything on a push event without consulting git', () => {
    const calls: string[][] = [];
    const output: string[] = [];

    const lanes = cli({
      env: { GITHUB_EVENT_NAME: 'push' },
      execGit: (args) => {
        calls.push(args);
        return '';
      },
      write: (chunk) => output.push(chunk),
    });

    expect(lanes).toEqual({ ui: true, mobile: true });
    expect(calls).toEqual([]);
    expect(output.join('')).toBe('ui=true\nmobile=true\n');
  });

  it('falls back to the full run when git cannot resolve the merge base', () => {
    const output: string[] = [];

    const lanes = cli({
      env: { GITHUB_EVENT_NAME: 'pull_request' },
      execGit: (args) => {
        throw new Error(`git ${args.join(' ')} failed`);
      },
      write: (chunk) => output.push(chunk),
    });

    expect(lanes).toEqual({ ui: true, mobile: true });
    expect(output.join('')).toBe('ui=true\nmobile=true\n');
  });

  it('diffs from the three-dot merge base and classifies the changed paths', () => {
    const calls: string[][] = [];
    const output: string[] = [];

    const lanes = cli({
      env: { GITHUB_EVENT_NAME: 'pull_request' },
      execGit: (args) => {
        calls.push(args);
        return args[0] === 'merge-base' ? 'base123\n' : 'src/x.ts\n';
      },
      write: (chunk) => output.push(chunk),
    });

    expect(calls).toEqual([
      ['merge-base', 'origin/main', 'HEAD'],
      ['diff', '--name-only', 'base123...HEAD'],
    ]);
    expect(lanes).toEqual({ ui: false, mobile: false });
    expect(output.join('')).toBe('ui=false\nmobile=false\n');
  });

  it('selects only the mobile lane for a mobile catalogue change', () => {
    const output: string[] = [];

    const lanes = cli({
      env: { GITHUB_EVENT_NAME: 'pull_request' },
      execGit: (args) => {
        return args[0] === 'merge-base' ? 'base123\n' : 'documents/mock-claims/mobile.json\n';
      },
      write: (chunk) => output.push(chunk),
    });

    expect(lanes).toEqual({ ui: false, mobile: true });
    expect(output.join('')).toBe('ui=false\nmobile=true\n');
  });
});
