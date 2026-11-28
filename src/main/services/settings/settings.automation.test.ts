
import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import {
  type AppSettings,
  type VpnConnection,
} from '../../../shared/types';

import {
  createDefaultSettings,
} from '../../../shared/lib/settings';

import {
  type ISettingsRepository,
} from '../../repositories/settings';

import { type VpnService } from '../vpn';

import { SettingsService } from './settings.service';

const VPN_ID = 'primary-vpn';

const CONNECTION: VpnConnection = {
  id: VPN_ID,
  name: 'Test VPN',
  protocol: 'VPN:test',
  status: 'disconnected',
  enabled: true,
};

describe('SettingsService automation preferences', () => {
  const repository = {
    load: vi.fn<ISettingsRepository['load']>(),
    save: vi.fn<ISettingsRepository['save']>(),
  };

  const vpnService = {
    list: vi.fn<VpnService['list']>(),
  };

  let service: SettingsService;
  let settings: AppSettings;

  beforeEach(() => {
    vi.resetAllMocks();

    settings = createDefaultSettings();

    settings.primaryVpnId = VPN_ID;

    settings.domains = [
      {
        id: 'rule-1',
        domain: 'example.com',
        enabled: true,
        includeSubdomains: true,
      },
    ];

    repository.load.mockImplementation(
      async () => structuredClone(settings),
    );

    repository.save.mockResolvedValue(undefined);

    vpnService.list.mockResolvedValue([
      CONNECTION,
    ]);

    service = new SettingsService(
      repository,
      vpnService,
    );
  });

  it('enables automation with a valid configuration', async () => {
    await expect(
      service.updateAutomation({
        ...settings.automation,
        enabled: true,
      }),
    ).resolves.toMatchObject({
      automation: {
        enabled: true,
      },
    });

    expect(repository.save)
      .toHaveBeenCalledTimes(1);
  });

  it('persists updated timing preferences', async () => {
    const automation = {
      ...settings.automation,
      disconnectDelaySeconds: 60,
      pollingIntervalSeconds: 5,
    };

    await service.updateAutomation(automation);

    expect(
      (await service.get()).automation,
    ).toEqual(automation);
  });

  it('supports disabling auto-disconnect', async () => {
    await expect(
      service.updateAutomation({
        ...settings.automation,
        autoDisconnect: false,
      }),
    ).resolves.toMatchObject({
      automation: {
        autoDisconnect: false,
      },
    });
  });

  it('requires a primary VPN before enabling', async () => {
    settings.primaryVpnId = null;

    await expect(
      service.updateAutomation({
        ...settings.automation,
        enabled: true,
      }),
    ).rejects.toThrow(
      'Select a primary VPN before enabling automation',
    );

    expect(repository.save)
      .not.toHaveBeenCalled();
  });

  it('requires at least one enabled domain', async () => {
    settings.domains = [];

    await expect(
      service.updateAutomation({
        ...settings.automation,
        enabled: true,
      }),
    ).rejects.toThrow(
      'Add at least one enabled domain rule',
    );
  });

  it('does not accept only disabled domain rules', async () => {
    settings.domains[0].enabled = false;

    await expect(
      service.updateAutomation({
        ...settings.automation,
        enabled: true,
      }),
    ).rejects.toThrow(
      'Add at least one enabled domain rule',
    );
  });

  it('rejects an unavailable primary VPN', async () => {
    vpnService.list.mockResolvedValue([]);

    await expect(
      service.updateAutomation({
        ...settings.automation,
        enabled: true,
      }),
    ).rejects.toThrow(
      'VPN connection not found',
    );
  });

  it('rejects a disabled primary VPN', async () => {
    vpnService.list.mockResolvedValue([
      {
        ...CONNECTION,
        enabled: false,
      },
    ]);

    await expect(
      service.updateAutomation({
        ...settings.automation,
        enabled: true,
      }),
    ).rejects.toThrow(
      'VPN connection is disabled',
    );
  });

  it('can disable automation without an available VPN', async () => {
    settings.automation.enabled = true;

    vpnService.list.mockRejectedValue(
      new Error('Native adapter unavailable'),
    );

    await expect(
      service.updateAutomation({
        ...settings.automation,
        enabled: false,
      }),
    ).resolves.toMatchObject({
      automation: {
        enabled: false,
      },
    });

    expect(vpnService.list)
      .not.toHaveBeenCalled();
  });

  it('can save disabled preferences without a primary VPN', async () => {
    settings.primaryVpnId = null;
    settings.domains = [];

    await expect(
      service.updateAutomation({
        ...settings.automation,
        enabled: false,
        pollingIntervalSeconds: 10,
      }),
    ).resolves.toMatchObject({
      automation: {
        enabled: false,
        pollingIntervalSeconds: 10,
      },
    });
  });

  it('rejects invalid automation settings', async () => {
    await expect(
      service.updateAutomation({
        ...settings.automation,
        pollingIntervalSeconds: 0,
      }),
    ).rejects.toThrow(
      'Invalid automation settings',
    );

    expect(repository.save)
      .not.toHaveBeenCalled();
  });

  it('preserves the previous configuration after a save failure', async () => {
    repository.save.mockRejectedValueOnce(
      new Error('Storage unavailable'),
    );

    await expect(
      service.updateAutomation({
        ...settings.automation,
        enabled: true,
      }),
    ).rejects.toThrow(
      'Storage unavailable',
    );

    expect(
      (await service.get()).automation.enabled,
    ).toBe(false);
  });

  it('preserves existing primary VPN and domain rules', async () => {
    const result = await service.updateAutomation({
      ...settings.automation,
      enabled: true,
    });

    expect(result.primaryVpnId)
      .toBe(settings.primaryVpnId);

    expect(result.domains)
      .toEqual(settings.domains);
  });

  it('protects stored preferences from external mutation', async () => {
    const result = await service.updateAutomation({
      ...settings.automation,
      enabled: true,
    });

    result.automation.enabled = false;

    expect(
      (await service.get()).automation.enabled,
    ).toBe(true);
  });

  it('serializes domain and automation changes', async () => {
    await Promise.all([
      service.addDomain({
        domain: 'another.com',
        includeSubdomains: true,
      }),

      service.updateAutomation({
        ...settings.automation,
        enabled: true,
      }),
    ]);

    const result = await service.get();

    expect(result.domains).toHaveLength(2);

    expect(result.automation.enabled)
      .toBe(true);
  });
});
