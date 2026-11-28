
import { type ReactElement } from 'react';

import { useIsMutating } from '@tanstack/react-query';

import {
  Zap,
  Info,
  LoaderCircle,
} from 'lucide-react';

import {
  type VpnConnection,
  type AutomationSettings,
} from '@shared/types';

import {
  useSettings,
  settingsKeys,
} from '@renderer/entities/settings';

import {
  useUpdateAutomation,
} from '@renderer/features/manage-automation';

import { Card } from '@renderer/shared/ui/card';
import { Button } from '@renderer/shared/ui/button';

import {
  StatusIndicator,
} from '@renderer/shared/ui/status-indicator';

import {
  AutomationSettingsForm,
} from './AutomationSettingsForm';

interface AutomationSettingsWidgetProps {
  connections: VpnConnection[];
  isVpnLoading: boolean;
  isVpnError: boolean;
  supported: boolean;
}

export const AutomationSettingsWidget = ({
  connections,
  isVpnLoading,
  isVpnError,
  supported,
}: AutomationSettingsWidgetProps): ReactElement => {
  const settingsQuery = useSettings();

  const automationMutation = useUpdateAutomation();

  const settingsMutations = useIsMutating({
    mutationKey: settingsKeys.all,
  });

  const settings = settingsQuery.data;

  const primaryVpn = connections.find(
    (connection) => connection.id === settings?.primaryVpnId,
  );

  const activeRules = settings?.domains.filter(
    (rule) => rule.enabled,
  ).length ?? 0;

  const canEnable =
    supported &&
    !isVpnLoading &&
    !isVpnError &&
    Boolean(primaryVpn?.enabled) &&
    activeRules > 0;

  const handleSave = (
    input: AutomationSettings,
  ): void => {
    automationMutation.mutate(input);
  };

  return (
    <Card className="space-y-5">
      <header className="flex items-center gap-3">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-md bg-accent">
          <Zap
            aria-hidden="true"
            className="size-5 text-primary"
          />
        </div>

        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold text-primary">
            Automation settings
          </h2>

          <p className="mt-1 text-xs text-muted">
            Configure automatic VPN management
          </p>
        </div>

        {settings && (
          <StatusIndicator
            label={
              settings.automation.enabled
                ? 'Configured'
                : 'Disabled'
            }
            variant={
              settings.automation.enabled
                ? 'success'
                : 'neutral'
            }
          />
        )}
      </header>

      {settingsQuery.isPending && (
        <div
          role="status"
          className="flex items-center gap-2 text-sm text-muted"
        >
          <LoaderCircle
            aria-hidden="true"
            className="size-4 animate-spin"
          />

          Loading automation settings...
        </div>
      )}

      {settingsQuery.isError && (
        <div
          role="alert"
          className="space-y-3 text-sm text-error"
        >
          <p>Unable to load automation settings.</p>

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void settingsQuery.refetch();
            }}
          >
            Retry
          </Button>
        </div>
      )}

      {settingsQuery.isSuccess && settings && (
        <>
          <dl className="space-y-3 rounded-lg bg-surface-light p-4 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-muted">
                Primary VPN
              </dt>

              <dd className="break-words text-right font-medium text-primary">
                {primaryVpn?.name ?? (
                  settings.primaryVpnId
                    ? 'Unavailable'
                    : 'Not selected'
                )}
              </dd>
            </div>

            <div className="flex justify-between gap-3">
              <dt className="text-muted">
                Active domain rules
              </dt>

              <dd className="font-medium text-primary">
                {activeRules}
              </dd>
            </div>
          </dl>

          <AutomationSettingsForm
            key={JSON.stringify(settings.automation)}
            settings={settings.automation}
            canEnable={canEnable}
            disabled={settingsMutations > 0}
            isSaving={automationMutation.isPending}
            onSave={handleSave}
          />

          {automationMutation.isError && (
            <p
              role="alert"
              className="rounded-md bg-error/10 p-3 text-sm text-error"
            >
              {automationMutation.error.message}
            </p>
          )}

          {automationMutation.isSuccess && (
            <p
              role="status"
              className="text-sm text-success"
            >
              Automation settings saved.
            </p>
          )}

          <div className="flex items-start gap-2 border-t border-border pt-4 text-xs text-muted">
            <Info
              aria-hidden="true"
              className="size-4 shrink-0"
            />

            <p>
              Preferences are saved locally. Live automatic VPN control is not available yet.
            </p>
          </div>
        </>
      )}
    </Card>
  );
};
