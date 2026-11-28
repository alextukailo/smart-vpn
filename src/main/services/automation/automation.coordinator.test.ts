
import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import {
  type AutomationState,
  type BrowserMonitoringState,
  type VpnOperationResult,
} from '../../../shared/types';

import { type VpnService } from '../vpn';

import {
  type AutomationEngine,
} from './automation.engine';

import {
  AutomationCoordinator,
} from './automation.coordinator';

const VPN_ID = 'primary-vpn';

const INITIAL_STATE: AutomationState = {
  status: 'disabled',
  ownership: 'none',
  primaryVpnId: null,
  ownedVpnId: null,
  matchedDomainCount: 0,
  disconnectRemainingSeconds: null,
  error: null,
  updatedAt: null,
};

const MONITORING: BrowserMonitoringState = {
  status: 'running',

  snapshot: {
    browser: 'chrome',
    status: 'running',
    matchedRuleIds: ['rule-1'],
    matchedDomains: ['example.com'],
    checkedAt: '2026-01-01T12:00:00.000Z',
  },

  error: null,
  pollingIntervalSeconds: 3,
};

const CONNECTED: VpnOperationResult = {
  id: VPN_ID,
  status: 'connected',
  changed: true,
};

const DISCONNECTED: VpnOperationResult = {
  id: VPN_ID,
  status: 'disconnected',
  changed: true,
};

const createDeferred = <T>() => {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: Error) => void = () => undefined;

  const promise = new Promise<T>(
    (resolvePromise, rejectPromise) => {
      resolve = resolvePromise;
      reject = rejectPromise;
    },
  );

  return {
    promise,
    resolve,
    reject,
  };
};

describe('AutomationCoordinator', () => {
  const engine = {
    evaluate: vi.fn<AutomationEngine['evaluate']>(),
    getState: vi.fn<AutomationEngine['getState']>(),
    reset: vi.fn<AutomationEngine['reset']>(),
    suspend: vi.fn<AutomationEngine['suspend']>(),
    waitForIdle: vi.fn<AutomationEngine['waitForIdle']>(),
  };

  const vpnService = {
    connect: vi.fn<VpnService['connect']>(),
    disconnect: vi.fn<VpnService['disconnect']>(),
  };

  let coordinator: AutomationCoordinator;

  beforeEach(() => {
    vi.resetAllMocks();

    engine.getState.mockReturnValue(
      structuredClone(INITIAL_STATE),
    );

    engine.evaluate.mockResolvedValue(
      structuredClone(INITIAL_STATE),
    );

    engine.reset.mockReturnValue(
      structuredClone(INITIAL_STATE),
    );

    engine.suspend.mockReturnValue({
      ...INITIAL_STATE,
      status: 'suspended',
    });

    engine.waitForIdle.mockResolvedValue(
      undefined,
    );

    vpnService.connect.mockResolvedValue(
      CONNECTED,
    );

    vpnService.disconnect.mockResolvedValue(
      DISCONNECTED,
    );

    coordinator = new AutomationCoordinator(
      engine,
      vpnService,
    );
  });

  describe('Initial state', () => {
    it('is not busy by default', () => {
      expect(coordinator.isBusy())
        .toBe(false);
    });

    it('starts with revision zero', () => {
      expect(coordinator.getRevision())
        .toBe(0);
    });

    it('returns the current automation state', () => {
      expect(coordinator.getState())
        .toEqual(INITIAL_STATE);
    });
  });

  describe('Automatic evaluation', () => {
    it('delegates a valid evaluation to the engine', async () => {
      const revision = coordinator.getRevision();

      await coordinator.evaluate(
        MONITORING,
        revision,
      );

      expect(engine.evaluate)
        .toHaveBeenCalledExactlyOnceWith(
          MONITORING,
        );
    });

    it('rejects an outdated revision', async () => {
      await coordinator.evaluate(
        MONITORING,
        -1,
      );

      expect(engine.evaluate)
        .not.toHaveBeenCalled();
    });

    it('skips evaluation during a manual operation', async () => {
      const connection = createDeferred<VpnOperationResult>();

      vpnService.connect.mockReturnValueOnce(
        connection.promise,
      );

      const operation = coordinator.connect(
        VPN_ID,
      );

      expect(coordinator.isBusy())
        .toBe(true);

      await coordinator.evaluate(
        MONITORING,
        coordinator.getRevision(),
      );

      expect(engine.evaluate)
        .not.toHaveBeenCalled();

      connection.resolve(CONNECTED);

      await operation;
    });

    it('allows new evaluation after a manual operation finishes', async () => {
      await coordinator.connect(VPN_ID);

      await coordinator.evaluate(
        MONITORING,
        coordinator.getRevision(),
      );

      expect(engine.evaluate)
        .toHaveBeenCalledTimes(1);
    });
  });

  describe('Manual connection', () => {
    it('resets automatic ownership before connecting', async () => {
      await coordinator.connect(VPN_ID);

      expect(engine.reset)
        .toHaveBeenCalled();

      expect(engine.waitForIdle)
        .toHaveBeenCalledTimes(1);

      expect(vpnService.connect)
        .toHaveBeenCalledExactlyOnceWith(
          VPN_ID,
        );
    });

    it('returns the native connection result', async () => {
      await expect(
        coordinator.connect(VPN_ID),
      ).resolves.toEqual(CONNECTED);
    });

    it('waits for existing automation before connecting', async () => {
      const idle = createDeferred<void>();

      engine.waitForIdle.mockReturnValueOnce(
        idle.promise,
      );

      const operation = coordinator.connect(
        VPN_ID,
      );

      await Promise.resolve();

      expect(vpnService.connect)
        .not.toHaveBeenCalled();

      idle.resolve(undefined);

      await operation;

      expect(vpnService.connect)
        .toHaveBeenCalledTimes(1);
    });

    it('invalidates old browser scans', async () => {
      const revision = coordinator.getRevision();

      await coordinator.connect(VPN_ID);

      await coordinator.evaluate(
        MONITORING,
        revision,
      );

      expect(engine.evaluate)
        .not.toHaveBeenCalled();
    });

    it('clears the busy state after connection finishes', async () => {
      await coordinator.connect(VPN_ID);

      expect(coordinator.isBusy())
        .toBe(false);
    });
  });

  describe('Manual disconnection', () => {
    it('suspends automation immediately', async () => {
      const operation = coordinator.disconnect(
        VPN_ID,
      );

      expect(engine.suspend)
        .toHaveBeenCalledWith(VPN_ID);

      await operation;
    });

    it('returns the native disconnection result', async () => {
      await expect(
        coordinator.disconnect(VPN_ID),
      ).resolves.toEqual(DISCONNECTED);
    });

    it('waits for ongoing automation before disconnecting', async () => {
      const idle = createDeferred<void>();

      engine.waitForIdle.mockReturnValueOnce(
        idle.promise,
      );

      const operation = coordinator.disconnect(
        VPN_ID,
      );

      await Promise.resolve();

      expect(vpnService.disconnect)
        .not.toHaveBeenCalled();

      idle.resolve(undefined);

      await operation;

      expect(vpnService.disconnect)
        .toHaveBeenCalledExactlyOnceWith(
          VPN_ID,
        );
    });

    it('blocks evaluations until manual disconnection completes', async () => {
      const disconnection = createDeferred<VpnOperationResult>();

      vpnService.disconnect.mockReturnValueOnce(
        disconnection.promise,
      );

      const operation = coordinator.disconnect(
        VPN_ID,
      );

      await coordinator.evaluate(
        MONITORING,
        coordinator.getRevision(),
      );

      expect(engine.evaluate)
        .not.toHaveBeenCalled();

      disconnection.resolve(DISCONNECTED);

      await operation;

      expect(coordinator.isBusy())
        .toBe(false);
    });
  });

  describe('Operation serialization', () => {
    it('serializes manual connection and disconnection', async () => {
      const connection = createDeferred<VpnOperationResult>();

      vpnService.connect.mockReturnValueOnce(
        connection.promise,
      );

      const first = coordinator.connect(
        VPN_ID,
      );

      const second = coordinator.disconnect(
        VPN_ID,
      );

      await vi.waitFor(() => {
        expect(vpnService.connect)
          .toHaveBeenCalledTimes(1);
      });

      expect(vpnService.disconnect)
        .not.toHaveBeenCalled();

      connection.resolve(CONNECTED);

      await Promise.all([
        first,
        second,
      ]);

      expect(vpnService.disconnect)
        .toHaveBeenCalledTimes(1);

      expect(coordinator.isBusy())
        .toBe(false);
    });

    it('remains busy while queued operations exist', async () => {
      const connection = createDeferred<VpnOperationResult>();

      const disconnection = createDeferred<VpnOperationResult>();

      vpnService.connect.mockReturnValueOnce(
        connection.promise,
      );

      vpnService.disconnect.mockReturnValueOnce(
        disconnection.promise,
      );

      const first = coordinator.connect(
        VPN_ID,
      );

      const second = coordinator.disconnect(
        VPN_ID,
      );

      connection.resolve(CONNECTED);

      await first;

      expect(coordinator.isBusy())
        .toBe(true);

      disconnection.resolve(DISCONNECTED);

      await second;

      expect(coordinator.isBusy())
        .toBe(false);
    });

    it('rejects scans started while a manual operation is pending', async () => {
      const connection = createDeferred<VpnOperationResult>();

      vpnService.connect.mockReturnValueOnce(
        connection.promise,
      );

      const operation = coordinator.connect(
        VPN_ID,
      );

      const revision = coordinator.getRevision();

      connection.resolve(CONNECTED);

      await operation;

      await coordinator.evaluate(
        MONITORING,
        revision,
      );

      expect(engine.evaluate)
        .not.toHaveBeenCalled();
    });
  });

  describe('Configuration changes', () => {
    it('returns the result of a configuration operation', async () => {
      const operation = vi.fn()
        .mockResolvedValue('saved');

      await expect(
        coordinator.updateConfiguration(
          operation,
        ),
      ).resolves.toBe('saved');

      expect(operation)
        .toHaveBeenCalledTimes(1);
    });

    it('invalidates automation before modifying configuration', async () => {
      const operation = vi.fn(
        async () => {
          expect(engine.reset)
            .toHaveBeenCalled();

          return 'saved';
        },
      );

      await coordinator.updateConfiguration(
        operation,
      );

      expect(engine.reset)
        .toHaveBeenCalled();
    });

    it('waits for automation before changing configuration', async () => {
      const idle = createDeferred<void>();

      engine.waitForIdle.mockReturnValueOnce(
        idle.promise,
      );

      const operation = vi.fn()
        .mockResolvedValue('saved');

      const update = coordinator.updateConfiguration(
        operation,
      );

      await Promise.resolve();

      expect(operation)
        .not.toHaveBeenCalled();

      idle.resolve(undefined);

      await update;

      expect(operation)
        .toHaveBeenCalledTimes(1);
    });

    it('invalidates scans started before configuration changes', async () => {
      const revision = coordinator.getRevision();

      await coordinator.updateConfiguration(
        async () => 'saved',
      );

      await coordinator.evaluate(
        MONITORING,
        revision,
      );

      expect(engine.evaluate)
        .not.toHaveBeenCalled();
    });

    it('blocks automatic evaluation while configuration is saving', async () => {
      const saving = createDeferred<string>();

      const operation = coordinator.updateConfiguration(
        () => saving.promise,
      );

      await coordinator.evaluate(
        MONITORING,
        coordinator.getRevision(),
      );

      expect(engine.evaluate)
        .not.toHaveBeenCalled();

      saving.resolve('saved');

      await operation;
    });
  });

  describe('Stopping automation', () => {
    it('resets the automation engine', () => {
      coordinator.stopAutomation();

      expect(engine.reset)
        .toHaveBeenCalledTimes(1);
    });

    it('invalidates previous browser scans', async () => {
      const revision = coordinator.getRevision();

      coordinator.stopAutomation();

      await coordinator.evaluate(
        MONITORING,
        revision,
      );

      expect(engine.evaluate)
        .not.toHaveBeenCalled();
    });

    it('does not directly disconnect the VPN', () => {
      coordinator.stopAutomation();

      expect(vpnService.disconnect)
        .not.toHaveBeenCalled();
    });
  });

  describe('Error recovery', () => {
    it('propagates manual connection errors', async () => {
      vpnService.connect.mockRejectedValueOnce(
        new Error('Connection failed'),
      );

      await expect(
        coordinator.connect(VPN_ID),
      ).rejects.toThrow('Connection failed');

      expect(coordinator.isBusy())
        .toBe(false);
    });

    it('propagates manual disconnection errors', async () => {
      vpnService.disconnect.mockRejectedValueOnce(
        new Error('Disconnection failed'),
      );

      await expect(
        coordinator.disconnect(VPN_ID),
      ).rejects.toThrow('Disconnection failed');

      expect(coordinator.isBusy())
        .toBe(false);
    });

    it('allows queued operations after a failed operation', async () => {
      vpnService.connect.mockRejectedValueOnce(
        new Error('Connection failed'),
      );

      const first = coordinator.connect(
        VPN_ID,
      );

      const second = coordinator.disconnect(
        VPN_ID,
      );

      const results = await Promise.allSettled([
        first,
        second,
      ]);

      expect(results[0].status)
        .toBe('rejected');

      expect(results[1].status)
        .toBe('fulfilled');

      expect(vpnService.disconnect)
        .toHaveBeenCalledTimes(1);

      expect(coordinator.isBusy())
        .toBe(false);
    });

    it('recovers after configuration persistence fails', async () => {
      const operation = vi.fn()
        .mockRejectedValue(
          new Error('Storage unavailable'),
        );

      await expect(
        coordinator.updateConfiguration(operation),
      ).rejects.toThrow('Storage unavailable');

      expect(coordinator.isBusy())
        .toBe(false);

      await expect(
        coordinator.connect(VPN_ID),
      ).resolves.toEqual(CONNECTED);
    });
  });
});
