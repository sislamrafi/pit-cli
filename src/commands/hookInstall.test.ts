import { describe, expect, test } from 'bun:test';
import {
  mergeStopHook,
  isPitStopHookCommand,
  STOP_HOOK_COMMAND,
  type ClaudeSettings,
} from './hookInstall.js';

describe('isPitStopHookCommand', () => {
  test('matches the bare command', () => {
    expect(isPitStopHookCommand('pit run-stop-check')).toBe(true);
  });

  test('matches an absolute-path command', () => {
    expect(isPitStopHookCommand('/Users/x/.bun/bin/pit run-stop-check')).toBe(true);
    expect(isPitStopHookCommand('C:\\tools\\pit.exe run-stop-check')).toBe(true);
  });

  test('does not match other tools', () => {
    expect(isPitStopHookCommand('some-other-tool check')).toBe(false);
    expect(isPitStopHookCommand('cockpit run-stop-check')).toBe(false);
  });
});

describe('mergeStopHook', () => {
  test('adds a Stop hook entry to empty settings', () => {
    const result = mergeStopHook({});
    expect(result.hooks?.Stop).toEqual([
      { hooks: [{ type: 'command', command: STOP_HOOK_COMMAND }] },
    ]);
  });

  test('preserves unrelated existing settings and hook types', () => {
    const existing: ClaudeSettings = {
      someOtherSetting: true,
      hooks: {
        PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo hi' }] }],
      },
    };
    const result = mergeStopHook(existing);
    expect(result.someOtherSetting).toBe(true);
    expect(result.hooks?.PreToolUse).toEqual(existing.hooks?.PreToolUse);
    expect(result.hooks?.Stop).toEqual([
      { hooks: [{ type: 'command', command: STOP_HOOK_COMMAND }] },
    ]);
  });

  test('is idempotent — running twice does not duplicate the entry', () => {
    const once = mergeStopHook({});
    const twice = mergeStopHook(once);
    expect(twice.hooks?.Stop).toHaveLength(1);
  });

  test('replaces a stale pit entry (e.g. old binary path) instead of duplicating', () => {
    const existing: ClaudeSettings = {
      hooks: {
        Stop: [{ hooks: [{ type: 'command', command: '/old/location/pit run-stop-check' }] }],
      },
    };
    const result = mergeStopHook(existing, '/new/location/pit run-stop-check');
    expect(result.hooks?.Stop).toEqual([
      { hooks: [{ type: 'command', command: '/new/location/pit run-stop-check' }] },
    ]);
  });

  test("preserves other tools' existing Stop hooks alongside pit's", () => {
    const existing: ClaudeSettings = {
      hooks: {
        Stop: [{ hooks: [{ type: 'command', command: 'some-other-tool check' }] }],
      },
    };
    const result = mergeStopHook(existing);
    expect(result.hooks?.Stop).toHaveLength(2);
    expect(result.hooks?.Stop?.[0]?.hooks[0]?.command).toBe('some-other-tool check');
  });
});
