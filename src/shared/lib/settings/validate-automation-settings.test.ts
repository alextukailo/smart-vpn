
import {
  describe,
  expect,
  it,
} from 'vitest';

import {
  createDefaultSettings,
} from './default-settings';

import {
  isValidAutomationSettings,
} from './validate-automation-settings';

const DEFAULT_AUTOMATION =
  createDefaultSettings().automation;

describe('isValidAutomationSettings', () => {
  it('accepts default automation settings', () => {
    expect(
      isValidAutomationSettings(
        DEFAULT_AUTOMATION,
      ),
    ).toBe(true);
  });

  it('accepts enabled automation', () => {
    expect(
      isValidAutomationSettings({
        ...DEFAULT_AUTOMATION,
        enabled: true,
      }),
    ).toBe(true);
  });

  it('accepts disabled automatic disconnection', () => {
    expect(
      isValidAutomationSettings({
        ...DEFAULT_AUTOMATION,
        autoDisconnect: false,
      }),
    ).toBe(true);
  });

  it.each([
    null,
    undefined,
    [],
    {},
    'invalid',
    true,
  ])('rejects invalid settings: %s', (value) => {
    expect(
      isValidAutomationSettings(value),
    ).toBe(false);
  });

  it.each([
    0,
    1,
    30,
    3600,
  ])('accepts disconnect delay %s', (value) => {
    expect(
      isValidAutomationSettings({
        ...DEFAULT_AUTOMATION,
        disconnectDelaySeconds: value,
      }),
    ).toBe(true);
  });

  it.each([
    -1,
    3601,
    1.5,
    Number.NaN,
    Infinity,
    '30',
    null,
  ])('rejects disconnect delay %s', (value) => {
    expect(
      isValidAutomationSettings({
        ...DEFAULT_AUTOMATION,
        disconnectDelaySeconds: value,
      }),
    ).toBe(false);
  });

  it.each([
    1,
    3,
    60,
  ])('accepts polling interval %s', (value) => {
    expect(
      isValidAutomationSettings({
        ...DEFAULT_AUTOMATION,
        pollingIntervalSeconds: value,
      }),
    ).toBe(true);
  });

  it.each([
    0,
    -1,
    61,
    1.5,
    Number.NaN,
    Infinity,
    '3',
    null,
  ])('rejects polling interval %s', (value) => {
    expect(
      isValidAutomationSettings({
        ...DEFAULT_AUTOMATION,
        pollingIntervalSeconds: value,
      }),
    ).toBe(false);
  });

  it('rejects non-boolean enabled values', () => {
    expect(
      isValidAutomationSettings({
        ...DEFAULT_AUTOMATION,
        enabled: 'true',
      }),
    ).toBe(false);
  });

  it('rejects non-boolean auto-disconnect values', () => {
    expect(
      isValidAutomationSettings({
        ...DEFAULT_AUTOMATION,
        autoDisconnect: 1,
      }),
    ).toBe(false);
  });
});
