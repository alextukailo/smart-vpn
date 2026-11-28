import {
  describe,
  expect,
  it,
} from 'vitest';

import {
  createDefaultSettings,
} from '../../shared/lib/settings';

import {
  validateAutomationInput,
} from './validate-arguments';

const automation =
  createDefaultSettings().automation;

describe('validateAutomationInput', () => {
  it('accepts valid automation preferences', () => {
    expect(
      validateAutomationInput(automation),
    ).toEqual(automation);
  });

  it('returns a new sanitized object', () => {
    const result = validateAutomationInput(
      automation,
    );

    expect(result).not.toBe(automation);
  });

  it('discards unexpected properties', () => {
    expect(
      validateAutomationInput({
        ...automation,
        primaryVpnId: 'unexpected',
        version: 999,
      }),
    ).toEqual(automation);
  });

  it.each([
    null,
    undefined,
    {},
    [],
    'invalid',
  ])('rejects invalid input %s', (value) => {
    expect(
      () => validateAutomationInput(value),
    ).toThrow('Invalid automation settings');
  });

  it('rejects out-of-range timing preferences', () => {
    expect(
      () => validateAutomationInput({
        ...automation,
        pollingIntervalSeconds: 61,
      }),
    ).toThrow('Invalid automation settings');
  });
});
