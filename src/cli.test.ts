import { describe, expect, test } from 'bun:test';
import { createProgram } from './cli.js';
import packageJson from '../package.json' with { type: 'json' };

describe('createProgram', () => {
  test('is named pit', () => {
    expect(createProgram().name()).toBe('pit');
  });

  test('reports the package.json version', () => {
    expect(createProgram().version()).toBe(packageJson.version);
  });
});
