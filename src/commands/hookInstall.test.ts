import { describe, expect, test } from 'bun:test';
import { mergeStopHook, STOP_HOOK_COMMAND, type ClaudeSettings } from './hookInstall.js';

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

  test('does not duplicate when another Stop entry with the same command already exists', () => {
    const existing: ClaudeSettings = {
      hooks: {
        Stop: [{ hooks: [{ type: 'command', command: STOP_HOOK_COMMAND }] }],
      },
    };
    const result = mergeStopHook(existing);
    expect(result.hooks?.Stop).toHaveLength(1);
  });

  test('preserves other existing Stop hooks alongside the new one', () => {
    const existing: ClaudeSettings = {
      hooks: {
        Stop: [{ hooks: [{ type: 'command', command: 'some-other-tool check' }] }],
      },
    };
    const result = mergeStopHook(existing);
    expect(result.hooks?.Stop).toHaveLength(2);
  });
});
