/* eslint-disable jsx-a11y/label-has-associated-control */

import {
  useId,
  useState,
  type FormEvent,
  type ReactElement,
} from 'react';

import {
  Check,
  Info,
  LoaderCircle,
} from 'lucide-react';

import {
  type AutomationSettings,
} from '@shared/types';

import {
  isValidAutomationSettings,
} from '@shared/lib/settings';

import { Button } from '@renderer/shared/ui/button';

interface AutomationSettingsFormProps {
  settings: AutomationSettings;
  canEnable: boolean;
  disabled: boolean;
  isSaving: boolean;
  onSave: (settings: AutomationSettings) => void;
}

const INPUT_CLASS_NAME =
  'w-28 rounded-md border border-border bg-surface px-3 py-2 text-sm text-primary';

export const AutomationSettingsForm = ({
  settings,
  canEnable,
  disabled,
  isSaving,
  onSave,
}: AutomationSettingsFormProps): ReactElement => {
  const delayId = useId();
  const intervalId = useId();

  const [enabled, setEnabled] = useState(
    settings.enabled,
  );

  const [autoDisconnect, setAutoDisconnect] = useState(
    settings.autoDisconnect,
  );

  const [disconnectDelay, setDisconnectDelay] = useState(
    String(settings.disconnectDelaySeconds),
  );

  const [pollingInterval, setPollingInterval] = useState(
    String(settings.pollingIntervalSeconds),
  );

  const draft: AutomationSettings = {
    enabled,
    autoDisconnect,

    disconnectDelaySeconds:
      disconnectDelay.trim() === ''
        ? Number.NaN
        : Number(disconnectDelay),

    pollingIntervalSeconds:
      pollingInterval.trim() === ''
        ? Number.NaN
        : Number(pollingInterval),
  };

  const isValid =
    isValidAutomationSettings(draft);

  const isDirty =
    draft.enabled !== settings.enabled ||
    draft.autoDisconnect !== settings.autoDisconnect ||
    draft.disconnectDelaySeconds !== settings.disconnectDelaySeconds ||
    draft.pollingIntervalSeconds !== settings.pollingIntervalSeconds;

  const isSaveDisabled =
    disabled ||
    !isDirty ||
    !isValid ||
    (enabled && !canEnable);

  const handleSubmit = (
    event: FormEvent<HTMLFormElement>,
  ): void => {
    event.preventDefault();

    if (isSaveDisabled) {
      return;
    }

    onSave(draft);
  };

  const handleReset = (): void => {
    setEnabled(settings.enabled);
    setAutoDisconnect(settings.autoDisconnect);

    setDisconnectDelay(
      String(settings.disconnectDelaySeconds),
    );

    setPollingInterval(
      String(settings.pollingIntervalSeconds),
    );
  };

  return (
    <form
      noValidate
      className="space-y-5"
      onSubmit={handleSubmit}
    >
      <fieldset
        disabled={disabled}
        className="space-y-5"
      >
        <legend className="sr-only">
          Automation preferences
        </legend>

        <label className="flex items-start justify-between gap-4">
          <span className="space-y-1">
            <span className="block text-sm font-semibold text-primary">
              Enable automation
            </span>

            <span className="block text-xs text-muted">
              Connect the primary VPN when a matching website is detected.
            </span>
          </span>

          <input
            type="checkbox"
            checked={enabled}
            disabled={!canEnable && !enabled}
            className="mt-1 size-5 shrink-0 accent-success"
            onChange={(event) => {
              setEnabled(event.target.checked);
            }}
          />
        </label>

        <div className="border-t border-border" />

        <label className="flex items-start justify-between gap-4">
          <span className="space-y-1">
            <span className="block text-sm font-semibold text-primary">
              Automatic disconnection
            </span>

            <span className="block text-xs text-muted">
              Disconnect eligible automation-owned VPN connections.
            </span>
          </span>

          <input
            type="checkbox"
            checked={autoDisconnect}
            className="mt-1 size-5 shrink-0 accent-success"
            onChange={(event) => {
              setAutoDisconnect(
                event.target.checked,
              );
            }}
          />
        </label>

        <div className="border-t border-border" />

        <div className="flex items-center justify-between gap-4">
          <div className="space-y-1">
            <label
              htmlFor={delayId}
              className="block text-sm font-semibold text-primary"
            >
              Disconnect delay
            </label>

            <p className="text-xs text-muted">
              Between 0 and 3600 seconds
            </p>
          </div>

          <input
            id={delayId}
            type="number"
            min={0}
            max={3600}
            step={1}
            value={disconnectDelay}
            disabled={!autoDisconnect}
            className={INPUT_CLASS_NAME}
            onChange={(event) => {
              setDisconnectDelay(
                event.target.value,
              );
            }}
          />
        </div>

        <div className="border-t border-border" />

        <div className="flex items-center justify-between gap-4">
          <div className="space-y-1">
            <label
              htmlFor={intervalId}
              className="block text-sm font-semibold text-primary"
            >
              Polling interval
            </label>

            <p className="text-xs text-muted">
              Between 1 and 60 seconds
            </p>
          </div>

          <input
            id={intervalId}
            type="number"
            min={1}
            max={60}
            step={1}
            value={pollingInterval}
            className={INPUT_CLASS_NAME}
            onChange={(event) => {
              setPollingInterval(
                event.target.value,
              );
            }}
          />
        </div>
      </fieldset>

      {!isValid && (
        <p
          role="alert"
          className="text-sm text-error"
        >
          Enter valid whole-number timing values.
        </p>
      )}

      {!canEnable && (
        <div className="flex items-start gap-2 rounded-md bg-surface-light p-3 text-xs text-muted">
          <Info
            aria-hidden="true"
            className="size-4 shrink-0"
          />

          <p>
            Select an available primary VPN and add at least one enabled domain rule.
          </p>
        </div>
      )}

      <div className="flex justify-end gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || !isDirty}
          onClick={handleReset}
        >
          Reset
        </Button>

        <Button
          type="submit"
          size="sm"
          disabled={isSaveDisabled}
        >
          {isSaving
            ? (
              <LoaderCircle
                aria-hidden="true"
                className="size-4 animate-spin"
              />
            )
            : (
              <Check
                aria-hidden="true"
                className="size-4"
              />
            )}

          Save settings
        </Button>
      </div>
    </form>
  );
};
