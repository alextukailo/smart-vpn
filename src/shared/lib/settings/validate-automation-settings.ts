import { type AutomationSettings } from '../../types';

const isIntegerInRange = (
  value: unknown,
  min: number,
  max: number,
): value is number => {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
  );
};

export const isValidAutomationSettings = (
  value: unknown,
): value is AutomationSettings => {
  if (
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value)
  ) {
    return false;
  }

  const settings = value as Record<string, unknown>;

  return (
    typeof settings.enabled === 'boolean' &&
    typeof settings.autoDisconnect === 'boolean' &&
    isIntegerInRange(
      settings.disconnectDelaySeconds,
      0,
      3_600,
    ) &&
    isIntegerInRange(
      settings.pollingIntervalSeconds,
      1,
      60,
    )
  );
};
