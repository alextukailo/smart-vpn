
import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import {
  type AppSettings,
  type BrowserMonitoringState,
  type VpnConnection,
  type VpnOperationResult,
} from '../../../shared/types';

import {
  createDefaultSettings,
} from '../../../shared/lib/settings';

import { type IClock } from '../../lib/clock/clock';

import { type SettingsService } from '../settings';
import { type VpnService } from '../vpn';

import { AutomationEngine } from './automation.engine';

const VPN_ID = 'primary-vpn';

const BASE_TIME = Date.parse(
  '2026-01-01T12:00:00.000Z',
);

const CONNECTION: VpnConnection = {
  id: VPN_ID,
  name: 'Test VPN',
  protocol: 'VPN:test',
  status: 'disconnected',
  enabled: true,
};

const createEnabledSettings = (): AppSettings => {
  const settings = createDefaultSettings();

  settings.primaryVpnId = VPN_ID;

  settings.automation.enabled = true;
  settings.automation.autoDisconnect = true;
  settings.automation.disconnectDelaySeconds = 30;

  settings.domains = [
    {
      id: 'rule-1',
      domain: 'example.com',
      enabled: true,
      includeSubdomains: true,
    },
  ];

  return settings;
};

describe('AutomationEngine', () => {
  const settingsService = {
    get: vi.fn<SettingsService['get']>(),
  };

  const vpnService = {
    list: vi.fn<VpnService['list']>(),
    getStatus: vi.fn<VpnService['getStatus']>(),
    connect: vi.fn<VpnService['connect']>(),
    disconnect: vi.fn<VpnService['disconnect']>(),
  };

  let engine: AutomationEngine;

  let settings: AppSettings;

  let elapsed: number;

  let wallTimeOffset: number;

  const clock: IClock = {
    now: () => elapsed,

    wallNow: () =>
      BASE_TIME + elapsed + wallTimeOffset,
  };

  const advanceTime = (
    milliseconds: number,
  ): void => {
    elapsed += milliseconds;
  };

  const createMonitoring = (
    hasMatches = true,
    advanceMs = 1,
  ): BrowserMonitoringState => {
    advanceTime(advanceMs);

    return {
      status: 'running',

      snapshot: {
        browser: 'chrome',
        status: 'running',

        matchedRuleIds: hasMatches
          ? ['rule-1']
          : [],

        matchedDomains: hasMatches
          ? ['example.com']
          : [],

        checkedAt: new Date(
          clock.wallNow(),
        ).toISOString(),
      },

      error: null,
      pollingIntervalSeconds: 3,
    };
  };

  const createFailedMonitoring = (): BrowserMonitoringState => ({
    status: 'error',
    snapshot: null,
    error: 'Browser scan failed',
    pollingIntervalSeconds: 3,
  });

  const evaluate = (
    hasMatches = true,
    advanceMs = 1,
  ) => {
    return engine.evaluate(
      createMonitoring(hasMatches, advanceMs),
    );
  };

  const connectOwnedVpn = async (): Promise<void> => {
    await evaluate();

    expect(engine.getState()).toMatchObject({
      status: 'connected',
      ownership: 'automation',
      ownedVpnId: VPN_ID,
    });
  };

  const startDisconnectCountdown = async (): Promise<void> => {
    await connectOwnedVpn();

    await evaluate(false);

    expect(engine.getState()).toMatchObject({
      status: 'waiting-to-disconnect',
      disconnectRemainingSeconds: 30,
    });
  };

  beforeEach(() => {
    vi.resetAllMocks();

    elapsed = 0;
    wallTimeOffset = 0;

    settings = createEnabledSettings();

    settingsService.get.mockImplementation(
      async () => structuredClone(settings),
    );

    vpnService.list.mockResolvedValue([
      { ...CONNECTION },
    ]);

    vpnService.getStatus.mockResolvedValue(
      'disconnected',
    );

    vpnService.connect.mockImplementation(
      async (id) => {
        vpnService.getStatus.mockResolvedValue(
          'connected',
        );

        return {
          id,
          status: 'connected',
          changed: true,
        };
      },
    );

    vpnService.disconnect.mockImplementation(
      async (id) => {
        vpnService.getStatus.mockResolvedValue(
          'disconnected',
        );

        return {
          id,
          status: 'disconnected',
          changed: true,
        };
      },
    );

    engine = new AutomationEngine(
      settingsService,
      vpnService,
      clock,
    );
  });

  describe('Initial state and activation', () => {
    it('is disabled by default', () => {
      expect(engine.getState()).toMatchObject({
        status: 'disabled',
        ownership: 'none',
        ownedVpnId: null,
        disconnectRemainingSeconds: null,
      });
    });

    it('does not connect when automation is disabled', async () => {
      settings.automation.enabled = false;

      await expect(
        evaluate(),
      ).resolves.toMatchObject({
        status: 'disabled',
      });

      expect(vpnService.connect)
        .not.toHaveBeenCalled();
    });

    it('waits when no primary VPN is selected', async () => {
      settings.primaryVpnId = null;

      await expect(
        evaluate(),
      ).resolves.toMatchObject({
        status: 'waiting-for-vpn',
      });

      expect(vpnService.connect)
        .not.toHaveBeenCalled();
    });

    it('does not connect without matches', async () => {
      await expect(
        evaluate(false),
      ).resolves.toMatchObject({
        status: 'idle',
        matchedDomainCount: 0,
      });

      expect(vpnService.connect)
        .not.toHaveBeenCalled();
    });

    it('connects the primary VPN when a domain matches', async () => {
      await connectOwnedVpn();

      expect(vpnService.connect)
        .toHaveBeenCalledExactlyOnceWith(VPN_ID);
    });

    it('recognizes an externally connected VPN', async () => {
      vpnService.getStatus.mockResolvedValue(
        'connected',
      );

      await expect(
        evaluate(),
      ).resolves.toMatchObject({
        status: 'connected',
        ownership: 'external',
        ownedVpnId: null,
      });

      expect(vpnService.connect)
        .not.toHaveBeenCalled();
    });

    it('does not claim ownership of an unchanged connection', async () => {
      vpnService.connect.mockResolvedValue({
        id: VPN_ID,
        status: 'connected',
        changed: false,
      });

      await expect(
        evaluate(),
      ).resolves.toMatchObject({
        status: 'connected',
        ownership: 'external',
        ownedVpnId: null,
      });
    });

    it('preserves ownership across successful scans', async () => {
      await connectOwnedVpn();

      await expect(
        evaluate(),
      ).resolves.toMatchObject({
        status: 'connected',
        ownership: 'automation',
        ownedVpnId: VPN_ID,
      });

      expect(vpnService.connect)
        .toHaveBeenCalledTimes(1);
    });

    it('does not connect when another VPN is active', async () => {
      vpnService.list.mockResolvedValue([
        CONNECTION,
        {
          ...CONNECTION,
          id: 'another-vpn',
          name: 'Another VPN',
          status: 'connected',
        },
      ]);

      await expect(
        evaluate(),
      ).resolves.toMatchObject({
        status: 'blocked',
      });

      expect(vpnService.connect)
        .not.toHaveBeenCalled();
    });

    it('handles a missing primary VPN', async () => {
      vpnService.list.mockResolvedValue([]);

      await expect(
        evaluate(),
      ).resolves.toMatchObject({
        status: 'waiting-for-vpn',
      });
    });

    it('handles a disabled primary VPN', async () => {
      vpnService.list.mockResolvedValue([
        {
          ...CONNECTION,
          enabled: false,
        },
      ]);

      await expect(
        evaluate(),
      ).resolves.toMatchObject({
        status: 'waiting-for-vpn',
      });
    });

    it.each([
      'connecting',
      'disconnecting',
      'unknown',
    ] as const)('blocks activation with status %s', async (status) => {
      vpnService.getStatus.mockResolvedValue(
        status,
      );

      await expect(
        evaluate(),
      ).resolves.toMatchObject({
        status: 'blocked',
      });

      expect(vpnService.connect)
        .not.toHaveBeenCalled();
    });
  });

  describe('Delayed disconnection', () => {
    it('starts a countdown when all matches disappear', async () => {
      await startDisconnectCountdown();

      expect(vpnService.disconnect)
        .not.toHaveBeenCalled();
    });

    it('updates the remaining countdown time', async () => {
      await startDisconnectCountdown();

      await expect(
        evaluate(false, 10_000),
      ).resolves.toMatchObject({
        status: 'waiting-to-disconnect',
        disconnectRemainingSeconds: 20,
      });
    });

    it('does not disconnect before the deadline', async () => {
      await startDisconnectCountdown();

      await expect(
        evaluate(false, 29_999),
      ).resolves.toMatchObject({
        status: 'waiting-to-disconnect',
        disconnectRemainingSeconds: 1,
      });

      expect(vpnService.disconnect)
        .not.toHaveBeenCalled();
    });

    it('disconnects the owned VPN after the delay', async () => {
      await startDisconnectCountdown();

      await expect(
        evaluate(false, 30_000),
      ).resolves.toMatchObject({
        status: 'idle',
        ownership: 'none',
        ownedVpnId: null,
        disconnectRemainingSeconds: null,
      });

      expect(vpnService.disconnect)
        .toHaveBeenCalledExactlyOnceWith(VPN_ID);
    });

    it('supports a zero-second delay', async () => {
      settings.automation.disconnectDelaySeconds = 0;

      await connectOwnedVpn();

      await expect(
        evaluate(false),
      ).resolves.toMatchObject({
        status: 'idle',
        ownership: 'none',
      });

      expect(vpnService.disconnect)
        .toHaveBeenCalledExactlyOnceWith(VPN_ID);
    });

    it('supports a custom disconnect delay', async () => {
      settings.automation.disconnectDelaySeconds = 60;

      await connectOwnedVpn();

      await expect(
        evaluate(false),
      ).resolves.toMatchObject({
        status: 'waiting-to-disconnect',
        disconnectRemainingSeconds: 60,
      });

      await evaluate(false, 59_999);

      expect(vpnService.disconnect)
        .not.toHaveBeenCalled();

      await evaluate(false, 1);

      expect(vpnService.disconnect)
        .toHaveBeenCalledTimes(1);
    });

    it('cancels disconnection when a new match appears', async () => {
      await startDisconnectCountdown();

      await expect(
        evaluate(true, 29_000),
      ).resolves.toMatchObject({
        status: 'connected',
        ownership: 'automation',
        disconnectRemainingSeconds: null,
      });

      expect(vpnService.disconnect)
        .not.toHaveBeenCalled();
    });

    it('starts a new countdown after matches reappear', async () => {
      await startDisconnectCountdown();

      await evaluate(true, 20_000);

      await expect(
        evaluate(false),
      ).resolves.toMatchObject({
        disconnectRemainingSeconds: 30,
      });

      await evaluate(false, 15_000);

      expect(vpnService.disconnect)
        .not.toHaveBeenCalled();
    });

    it('keeps the owned VPN when auto-disconnect is disabled', async () => {
      settings.automation.autoDisconnect = false;

      await connectOwnedVpn();

      await expect(
        evaluate(false, 60_000),
      ).resolves.toMatchObject({
        status: 'connected',
        ownership: 'automation',
        disconnectRemainingSeconds: null,
      });

      expect(vpnService.disconnect)
        .not.toHaveBeenCalled();
    });

    it('cancels the countdown when auto-disconnect is disabled', async () => {
      await startDisconnectCountdown();

      settings.automation.autoDisconnect = false;

      await expect(
        evaluate(false, 30_000),
      ).resolves.toMatchObject({
        status: 'connected',
        disconnectRemainingSeconds: null,
      });

      expect(vpnService.disconnect)
        .not.toHaveBeenCalled();
    });

    it('never disconnects an external VPN', async () => {
      vpnService.getStatus.mockResolvedValue(
        'connected',
      );

      await evaluate();

      await expect(
        evaluate(false, 120_000),
      ).resolves.toMatchObject({
        status: 'connected',
        ownership: 'external',
        disconnectRemainingSeconds: null,
      });

      expect(vpnService.disconnect)
        .not.toHaveBeenCalled();
    });

    it('does not disconnect after automation is disabled', async () => {
      await startDisconnectCountdown();

      settings.automation.enabled = false;

      await expect(
        evaluate(false, 30_000),
      ).resolves.toMatchObject({
        status: 'disabled',
        ownership: 'none',
        disconnectRemainingSeconds: null,
      });

      expect(vpnService.disconnect)
        .not.toHaveBeenCalled();
    });

    it('does not disconnect the old VPN when primary changes', async () => {
      await startDisconnectCountdown();

      settings.primaryVpnId = 'another-vpn';

      settings.automation.enabled = false;

      await expect(
        evaluate(false, 30_000),
      ).resolves.toMatchObject({
        status: 'disabled',
        ownedVpnId: null,
        primaryVpnId: 'another-vpn',
      });

      expect(vpnService.disconnect)
        .not.toHaveBeenCalled();
    });

    it('handles a closed browser as a successful empty scan', async () => {
      await connectOwnedVpn();

      const monitoring = createMonitoring(false);

      if (monitoring.snapshot) {
        monitoring.snapshot.status = 'not-running';
      }

      await expect(
        engine.evaluate(monitoring),
      ).resolves.toMatchObject({
        status: 'waiting-to-disconnect',
        disconnectRemainingSeconds: 30,
      });
    });

    it('uses elapsed time rather than wall clock time', async () => {
      await startDisconnectCountdown();

      wallTimeOffset = 3_600_000;

      await expect(
        evaluate(false, 10_000),
      ).resolves.toMatchObject({
        status: 'waiting-to-disconnect',
        disconnectRemainingSeconds: 20,
      });

      expect(vpnService.disconnect)
        .not.toHaveBeenCalled();
    });
  });

  describe('Browser scan safety', () => {
    it('does not connect after a failed browser scan', async () => {
      await expect(
        engine.evaluate(createFailedMonitoring()),
      ).resolves.toMatchObject({
        status: 'suspended',
      });

      expect(vpnService.connect)
        .not.toHaveBeenCalled();
    });

    it('cancels the countdown after a scan failure', async () => {
      await startDisconnectCountdown();

      advanceTime(30_000);

      await expect(
        engine.evaluate(createFailedMonitoring()),
      ).resolves.toMatchObject({
        status: 'suspended',
        ownership: 'automation',
        disconnectRemainingSeconds: null,
      });

      expect(vpnService.disconnect)
        .not.toHaveBeenCalled();
    });

    it('starts a fresh countdown after scan recovery', async () => {
      await startDisconnectCountdown();

      await engine.evaluate(
        createFailedMonitoring(),
      );

      await expect(
        evaluate(false, 60_000),
      ).resolves.toMatchObject({
        status: 'waiting-to-disconnect',
        disconnectRemainingSeconds: 30,
      });

      expect(vpnService.disconnect)
        .not.toHaveBeenCalled();
    });

    it('cancels the countdown when monitoring stops', async () => {
      await startDisconnectCountdown();

      await expect(
        engine.evaluate({
          status: 'stopped',
          snapshot: null,
          error: null,
          pollingIntervalSeconds: 3,
        }),
      ).resolves.toMatchObject({
        status: 'suspended',
        disconnectRemainingSeconds: null,
      });

      expect(vpnService.disconnect)
        .not.toHaveBeenCalled();
    });

    it('rejects an outdated browser snapshot', async () => {
      const monitoring = createMonitoring();

      advanceTime(10_001);

      await expect(
        engine.evaluate(monitoring),
      ).resolves.toMatchObject({
        status: 'suspended',
      });

      expect(vpnService.connect)
        .not.toHaveBeenCalled();
    });

    it('rejects a snapshot from the future', async () => {
      const monitoring = createMonitoring();

      wallTimeOffset = -60_000;

      await expect(
        engine.evaluate(monitoring),
      ).resolves.toMatchObject({
        status: 'suspended',
      });

      expect(vpnService.connect)
        .not.toHaveBeenCalled();
    });

    it('rejects an invalid snapshot timestamp', async () => {
      const monitoring = createMonitoring();

      if (monitoring.snapshot) {
        monitoring.snapshot.checkedAt = 'invalid';
      }

      await expect(
        engine.evaluate(monitoring),
      ).resolves.toMatchObject({
        status: 'suspended',
      });
    });

    it('does not disconnect using a repeated snapshot', async () => {
      settings.automation.disconnectDelaySeconds = 5;

      await connectOwnedVpn();

      const monitoring = createMonitoring(false);

      await engine.evaluate(monitoring);

      advanceTime(5_000);

      await engine.evaluate(monitoring);

      expect(vpnService.disconnect)
        .not.toHaveBeenCalled();

      await evaluate(false);

      expect(vpnService.disconnect)
        .toHaveBeenCalledTimes(1);
    });

    it('ignores out-of-order snapshots', async () => {
      const previous = createMonitoring();

      await evaluate(false);

      await engine.evaluate(previous);

      expect(vpnService.connect)
        .not.toHaveBeenCalled();
    });

    it('cancels disconnection if a snapshot expires during native status checks', async () => {
      await startDisconnectCountdown();

      vpnService.getStatus.mockImplementationOnce(
        async () => {
          advanceTime(10_001);

          return 'connected';
        },
      );

      await expect(
        evaluate(false, 30_000),
      ).resolves.toMatchObject({
        status: 'suspended',
        disconnectRemainingSeconds: null,
      });

      expect(vpnService.disconnect)
        .not.toHaveBeenCalled();
    });
  });

  describe('Manual override', () => {
    it('does not reconnect an owned VPN after manual disconnection', async () => {
      await connectOwnedVpn();

      vpnService.getStatus.mockResolvedValue(
        'disconnected',
      );

      await expect(
        evaluate(),
      ).resolves.toMatchObject({
        status: 'suspended',
        ownership: 'none',
      });

      expect(vpnService.connect)
        .toHaveBeenCalledTimes(1);
    });

    it('does not reconnect an external VPN after manual disconnection', async () => {
      vpnService.getStatus.mockResolvedValue(
        'connected',
      );

      await evaluate();

      vpnService.getStatus.mockResolvedValue(
        'disconnected',
      );

      await expect(
        evaluate(),
      ).resolves.toMatchObject({
        status: 'suspended',
      });

      expect(vpnService.connect)
        .not.toHaveBeenCalled();
    });

    it('clears suspension when matching tabs disappear', async () => {
      await connectOwnedVpn();

      vpnService.getStatus.mockResolvedValue(
        'disconnected',
      );

      await evaluate();

      await evaluate(false);

      await expect(
        evaluate(),
      ).resolves.toMatchObject({
        status: 'connected',
        ownership: 'automation',
      });

      expect(vpnService.connect)
        .toHaveBeenCalledTimes(2);
    });

    it('supports explicit manual suspension', async () => {
      await connectOwnedVpn();

      engine.suspend(VPN_ID);

      vpnService.getStatus.mockResolvedValue(
        'disconnected',
      );

      await expect(
        evaluate(),
      ).resolves.toMatchObject({
        status: 'suspended',
        ownership: 'none',
      });

      expect(vpnService.connect)
        .toHaveBeenCalledTimes(1);
    });

    it('supports suspension before the first evaluation', async () => {
      engine.suspend(VPN_ID);

      await expect(
        evaluate(),
      ).resolves.toMatchObject({
        status: 'suspended',
      });

      expect(vpnService.connect)
        .not.toHaveBeenCalled();
    });

    it('releases ownership and cancels an active countdown', async () => {
      await startDisconnectCountdown();

      expect(
        engine.suspend(VPN_ID),
      ).toMatchObject({
        status: 'suspended',
        ownership: 'none',
        disconnectRemainingSeconds: null,
      });

      await evaluate(false, 30_000);

      expect(vpnService.disconnect)
        .not.toHaveBeenCalled();
    });
  });

  describe('Error handling and retry', () => {
    it('handles native connection failures', async () => {
      vpnService.connect.mockRejectedValueOnce(
        new Error('Native connection failed'),
      );

      await expect(
        evaluate(),
      ).resolves.toMatchObject({
        status: 'error',
        ownership: 'none',
        error: 'Automatic VPN activation failed.',
      });
    });

    it('does not claim ownership of an unconfirmed connection', async () => {
      vpnService.connect.mockResolvedValueOnce({
        id: VPN_ID,
        status: 'connecting',
        changed: true,
      });

      await expect(
        evaluate(),
      ).resolves.toMatchObject({
        status: 'error',
        ownedVpnId: null,
      });
    });

    it('does not retry a connection during the cooldown', async () => {
      vpnService.connect.mockRejectedValueOnce(
        new Error('Connection failed'),
      );

      await evaluate();

      await evaluate(true, 14_999);

      expect(vpnService.connect)
        .toHaveBeenCalledTimes(1);
    });

    it('retries after the cooldown expires', async () => {
      vpnService.connect.mockRejectedValueOnce(
        new Error('Temporary connection failure'),
      );

      await evaluate();

      await expect(
        evaluate(true, 15_000),
      ).resolves.toMatchObject({
        status: 'connected',
        ownership: 'automation',
        error: null,
      });

      expect(vpnService.connect)
        .toHaveBeenCalledTimes(2);
    });

    it('treats a late native connection as external', async () => {
      vpnService.connect.mockRejectedValueOnce(
        new Error('Connection timed out'),
      );

      await evaluate();

      vpnService.getStatus.mockResolvedValue(
        'connected',
      );

      await expect(
        evaluate(),
      ).resolves.toMatchObject({
        status: 'connected',
        ownership: 'external',
        ownedVpnId: null,
      });
    });

    it('releases ownership after a failed disconnection', async () => {
      await startDisconnectCountdown();

      vpnService.disconnect.mockRejectedValueOnce(
        new Error('Native disconnection failed'),
      );

      await expect(
        evaluate(false, 30_000),
      ).resolves.toMatchObject({
        status: 'error',
        ownership: 'none',
        ownedVpnId: null,
        disconnectRemainingSeconds: null,
      });
    });

    it('does not repeat a failed disconnection automatically', async () => {
      await startDisconnectCountdown();

      vpnService.disconnect.mockRejectedValueOnce(
        new Error('Disconnection failed'),
      );

      await evaluate(false, 30_000);

      await expect(
        evaluate(false, 60_000),
      ).resolves.toMatchObject({
        status: 'connected',
        ownership: 'external',
      });

      expect(vpnService.disconnect)
        .toHaveBeenCalledTimes(1);
    });

    it('handles settings retrieval errors', async () => {
      settingsService.get.mockRejectedValueOnce(
        new Error('Settings unavailable'),
      );

      await expect(
        evaluate(),
      ).resolves.toMatchObject({
        status: 'error',
        error: 'Automatic VPN evaluation failed.',
      });
    });
  });

  describe('Configuration and concurrency', () => {
    it('revalidates settings before connecting', async () => {
      const disabledSettings = createEnabledSettings();

      disabledSettings.automation.enabled = false;

      settingsService.get
        .mockResolvedValueOnce(createEnabledSettings())
        .mockResolvedValueOnce(disabledSettings);

      await expect(
        evaluate(),
      ).resolves.toMatchObject({
        status: 'suspended',
      });

      expect(vpnService.connect)
        .not.toHaveBeenCalled();
    });

    it('does not connect after domain configuration changes', async () => {
      const updatedSettings = createEnabledSettings();

      updatedSettings.domains = [];

      settingsService.get
        .mockResolvedValueOnce(createEnabledSettings())
        .mockResolvedValueOnce(updatedSettings);

      await expect(
        evaluate(),
      ).resolves.toMatchObject({
        status: 'suspended',
      });

      expect(vpnService.connect)
        .not.toHaveBeenCalled();
    });

    it('revalidates settings before disconnecting', async () => {
      await startDisconnectCountdown();

      const updatedSettings = structuredClone(
        settings,
      );

      updatedSettings.automation.autoDisconnect = false;

      settingsService.get
        .mockResolvedValueOnce(settings)
        .mockResolvedValueOnce(updatedSettings);

      await expect(
        evaluate(false, 30_000),
      ).resolves.toMatchObject({
        status: 'suspended',
        disconnectRemainingSeconds: null,
      });

      expect(vpnService.disconnect)
        .not.toHaveBeenCalled();
    });

    it('deduplicates concurrent evaluations', async () => {
      const monitoring = createMonitoring();

      const first = engine.evaluate(monitoring);
      const second = engine.evaluate(monitoring);

      expect(first).toBe(second);

      await Promise.all([
        first,
        second,
      ]);

      expect(vpnService.connect)
        .toHaveBeenCalledTimes(1);
    });

    it('resets the automation state', async () => {
      await startDisconnectCountdown();

      expect(engine.reset()).toMatchObject({
        status: 'disabled',
        ownership: 'none',
        primaryVpnId: null,
        ownedVpnId: null,
        matchedDomainCount: 0,
        disconnectRemainingSeconds: null,
      });
    });

    it('discards a connection result after reset', async () => {
      let resolveConnection:
      (result: VpnOperationResult) => void = () => undefined;

      vpnService.connect.mockImplementationOnce(
        () => new Promise<VpnOperationResult>((resolve) => {
          resolveConnection = resolve;
        }),
      );

      const evaluation = evaluate();

      await vi.waitFor(() => {
        expect(vpnService.connect)
          .toHaveBeenCalledTimes(1);
      });

      engine.reset();

      resolveConnection({
        id: VPN_ID,
        status: 'connected',
        changed: true,
      });

      await expect(evaluation).resolves.toMatchObject({
        status: 'disabled',
        ownedVpnId: null,
        ownership: 'none',
      });
    });

    it('waits for pending automation operations', async () => {
      let resolveConnection:
      (result: VpnOperationResult) => void = () => undefined;

      vpnService.connect.mockImplementationOnce(
        () => new Promise<VpnOperationResult>((resolve) => {
          resolveConnection = resolve;
        }),
      );

      const evaluation = evaluate();

      await vi.waitFor(() => {
        expect(vpnService.connect)
          .toHaveBeenCalledTimes(1);
      });

      engine.suspend(VPN_ID);

      const onIdle = vi.fn();

      const idle = engine.waitForIdle()
        .then(onIdle);

      expect(onIdle)
        .not.toHaveBeenCalled();

      resolveConnection({
        id: VPN_ID,
        status: 'connected',
        changed: true,
      });

      await Promise.all([
        evaluation,
        idle,
      ]);

      expect(onIdle)
        .toHaveBeenCalledTimes(1);

      expect(engine.getState()).toMatchObject({
        status: 'suspended',
        ownership: 'none',
      });
    });

    it('protects internal state from external mutation', () => {
      const state = engine.getState();

      state.status = 'connected';

      expect(engine.getState().status)
        .toBe('disabled');
    });
  });
});
