
import {
  type AppSettings,
  type AutomationState,
  type BrowserMonitoringState,
  type BrowserMonitoringSnapshot,
} from '../../../shared/types';
import { type IClock, systemClock } from '../../lib/clock/clock';


import { type SettingsService } from '../settings';
import { type VpnService } from '../vpn';

const RETRY_DELAY_MS = 15_000;

const MAX_SNAPSHOT_AGE_MS = 10_000;

type AutomationVpnService = Pick<
  VpnService,
  'list' | 'connect' | 'disconnect' | 'getStatus'
>;

const createInitialState = (): AutomationState => ({
  status: 'disabled',
  ownership: 'none',
  primaryVpnId: null,
  ownedVpnId: null,
  matchedDomainCount: 0,
  disconnectRemainingSeconds: null,
  error: null,
  updatedAt: null,
});

export class AutomationEngine {
  private state = createInitialState();

  private pendingEvaluation:
    Promise<AutomationState> | null = null;

  private suspendedVpnId: string | null = null;

  private noMatchSince: number | null = null;

  private lastScanTimestamp: number | null = null;

  private retryNotBefore = 0;

  private generation = 0;

  constructor(
    private readonly settingsService: Pick<SettingsService, 'get'>,
    private readonly vpnService: AutomationVpnService,
    private readonly clock: IClock = systemClock,
  ) {}

  getState(): AutomationState {
    return structuredClone(this.state);
  }

  evaluate(
    monitoring: BrowserMonitoringState,
  ): Promise<AutomationState> {
    if (this.pendingEvaluation !== null) {
      return this.pendingEvaluation;
    }

    const generation = this.generation;

    this.pendingEvaluation = this.performEvaluation(
      structuredClone(monitoring),
      generation,
    ).finally(() => {
      this.pendingEvaluation = null;
    });

    return this.pendingEvaluation;
  }

  async waitForIdle(): Promise<void> {
    await this.pendingEvaluation;
  }

  reset(): AutomationState {
    this.generation += 1;

    this.suspendedVpnId = null;
    this.noMatchSince = null;
    this.lastScanTimestamp = null;
    this.retryNotBefore = 0;

    this.state = createInitialState();

    this.updateState({});

    return this.getState();
  }

  suspend(vpnId: string): AutomationState {
    this.generation += 1;

    this.suspendedVpnId = vpnId;

    this.cancelDisconnection();
    this.releaseOwnership();

    this.updateState({
      status: 'suspended',
      error: null,
    });

    return this.getState();
  }

  private async performEvaluation(
    monitoring: BrowserMonitoringState,
    generation: number,
  ): Promise<AutomationState> {
    try {
      const settings = await this.settingsService.get();

      if (!this.isCurrentGeneration(generation)) {
        return this.getState();
      }

      const primaryVpnId = settings.primaryVpnId;

      this.handlePrimaryVpnChange(primaryVpnId);

      this.updateState({
        primaryVpnId,
        error: null,
      });

      if (!settings.automation.enabled) {
        this.cancelDisconnection();
        this.releaseOwnership();

        this.suspendedVpnId = null;
        this.retryNotBefore = 0;

        this.updateState({
          status: 'disabled',
          matchedDomainCount: 0,
        });

        return this.getState();
      }

      if (primaryVpnId === null) {
        this.cancelDisconnection();
        this.releaseOwnership();

        this.updateState({
          status: 'waiting-for-vpn',
          matchedDomainCount: 0,
        });

        return this.getState();
      }

      const snapshot = monitoring.snapshot;

      if (
        monitoring.status !== 'running' ||
        snapshot === null ||
        !this.isFreshSnapshot(snapshot)
      ) {
        this.cancelDisconnection();

        this.updateState({
          status: 'suspended',
          matchedDomainCount: 0,
        });

        return this.getState();
      }

      const scanTimestamp = Date.parse(
        snapshot.checkedAt,
      );

      if (
        this.lastScanTimestamp !== null &&
        scanTimestamp <= this.lastScanTimestamp
      ) {
        return this.getState();
      }

      this.lastScanTimestamp = scanTimestamp;

      const matchedDomainCount =
        snapshot.matchedDomains.length;

      const hasMatches = matchedDomainCount > 0;

      this.updateState({
        matchedDomainCount,
      });

      if (hasMatches) {
        this.cancelDisconnection();
      } else {
        this.suspendedVpnId = null;
      }

      const connections = await this.vpnService.list();

      if (!this.isCurrentGeneration(generation)) {
        return this.getState();
      }

      const primaryConnection = connections.find(
        (connection) => connection.id === primaryVpnId,
      );

      if (
        !primaryConnection ||
        !primaryConnection.enabled
      ) {
        this.cancelDisconnection();
        this.releaseOwnership();

        this.updateState({
          status: 'waiting-for-vpn',
        });

        return this.getState();
      }

      const currentStatus = await this.vpnService.getStatus(
        primaryVpnId,
      );

      if (!this.isCurrentGeneration(generation)) {
        return this.getState();
      }

      if (!this.isFreshSnapshot(snapshot)) {
        this.cancelDisconnection();

        this.updateState({
          status: 'suspended',
        });

        return this.getState();
      }

      if (currentStatus === 'connected') {
        await this.handleConnectedVpn(
          settings,
          snapshot,
          primaryVpnId,
          hasMatches,
          generation,
        );

        return this.getState();
      }

      this.cancelDisconnection();

      const wasConnected =
        this.state.ownership !== 'none';

      if (currentStatus === 'disconnected') {
        this.releaseOwnership();

        if (wasConnected && hasMatches) {
          this.suspendedVpnId = primaryVpnId;
        }
      }

      if (!hasMatches) {
        if (currentStatus !== 'disconnected') {
          this.releaseOwnership();
        }

        this.updateState({
          status: 'idle',
        });

        return this.getState();
      }

      if (this.suspendedVpnId === primaryVpnId) {
        this.updateState({
          status: 'suspended',
        });

        return this.getState();
      }

      if (currentStatus !== 'disconnected') {
        this.releaseOwnership();

        this.updateState({
          status: 'blocked',
          error: `Primary VPN status: ${currentStatus}`,
        });

        return this.getState();
      }

      const conflictingConnection = connections.find(
        (connection) =>
          connection.id !== primaryVpnId &&
          connection.status !== 'disconnected',
      );

      if (conflictingConnection) {
        this.updateState({
          status: 'blocked',
          error: `Another VPN is active or unavailable: ${conflictingConnection.name}`,
        });

        return this.getState();
      }

      if (this.clock.now() < this.retryNotBefore) {
        this.updateState({
          status: 'error',
          error: 'VPN activation failed. Waiting before retry.',
        });

        return this.getState();
      }

      await this.connectPrimaryVpn(
        settings,
        snapshot,
        primaryVpnId,
        generation,
      );
    } catch {
      if (this.isCurrentGeneration(generation)) {
        this.cancelDisconnection();

        this.updateState({
          status: 'error',
          error: 'Automatic VPN evaluation failed.',
        });
      }
    }

    return this.getState();
  }

  private async connectPrimaryVpn(
    settings: AppSettings,
    snapshot: BrowserMonitoringSnapshot,
    vpnId: string,
    generation: number,
  ): Promise<void> {
    const latestSettings = await this.settingsService.get();

    if (!this.isCurrentGeneration(generation)) {
      return;
    }

    if (
      !this.isConfigurationCurrent(settings, latestSettings) ||
      !this.isFreshSnapshot(snapshot)
    ) {
      this.updateState({
        status: 'suspended',
      });

      return;
    }

    this.updateState({
      status: 'connecting',
    });

    try {
      const result = await this.vpnService.connect(vpnId);

      if (!this.isCurrentGeneration(generation)) {
        return;
      }

      if (
        result.id !== vpnId ||
        result.status !== 'connected'
      ) {
        throw new Error('VPN connection was not confirmed');
      }

      this.retryNotBefore = 0;

      this.updateState({
        status: 'connected',

        ownership: result.changed
          ? 'automation'
          : 'external',

        ownedVpnId: result.changed
          ? vpnId
          : null,

        error: null,
      });
    } catch {
      if (!this.isCurrentGeneration(generation)) {
        return;
      }

      this.releaseOwnership();

      this.retryNotBefore =
        this.clock.now() + RETRY_DELAY_MS;

      this.updateState({
        status: 'error',
        error: 'Automatic VPN activation failed.',
      });
    }
  }

  private async handleConnectedVpn(
    settings: AppSettings,
    snapshot: BrowserMonitoringSnapshot,
    vpnId: string,
    hasMatches: boolean,
    generation: number,
  ): Promise<void> {
    const owned =
      this.state.ownedVpnId === vpnId;

    this.updateState({
      status: 'connected',
      ownership: owned ? 'automation' : 'external',
      error: null,
    });

    if (
      !owned ||
      hasMatches ||
      !settings.automation.autoDisconnect
    ) {
      this.cancelDisconnection();

      return;
    }

    if (this.noMatchSince === null) {
      this.noMatchSince = this.clock.now();
    }

    const delayMs =
      settings.automation.disconnectDelaySeconds * 1_000;

    const elapsedMs =
      this.clock.now() - this.noMatchSince;

    const remainingMs = Math.max(
      0,
      delayMs - elapsedMs,
    );

    if (remainingMs > 0) {
      this.updateState({
        status: 'waiting-to-disconnect',

        disconnectRemainingSeconds:
          Math.ceil(remainingMs / 1_000),
      });

      return;
    }

    const latestSettings = await this.settingsService.get();

    if (!this.isCurrentGeneration(generation)) {
      return;
    }

    if (
      !this.isConfigurationCurrent(settings, latestSettings) ||
      !latestSettings.automation.autoDisconnect ||
      settings.automation.disconnectDelaySeconds !==
        latestSettings.automation.disconnectDelaySeconds ||
      !this.isFreshSnapshot(snapshot)
    ) {
      this.cancelDisconnection();

      this.updateState({
        status: 'suspended',
      });

      return;
    }

    await this.disconnectOwnedVpn(
      vpnId,
      generation,
    );
  }

  private async disconnectOwnedVpn(
    vpnId: string,
    generation: number,
  ): Promise<void> {
    if (
      !this.isCurrentGeneration(generation) ||
      this.state.ownedVpnId !== vpnId
    ) {
      return;
    }

    this.cancelDisconnection();

    this.updateState({
      status: 'disconnecting',
    });

    try {
      const result = await this.vpnService.disconnect(
        vpnId,
      );

      if (!this.isCurrentGeneration(generation)) {
        return;
      }

      if (
        result.id !== vpnId ||
        result.status !== 'disconnected'
      ) {
        throw new Error('VPN disconnection was not confirmed');
      }

      this.releaseOwnership();

      this.updateState({
        status: 'idle',
        error: null,
      });
    } catch {
      if (!this.isCurrentGeneration(generation)) {
        return;
      }

      // The native session is uncertain after a failed
      // disconnect operation. Do not retry automatically.
      this.releaseOwnership();

      this.updateState({
        status: 'error',
        error: 'Automatic VPN disconnection failed. Check the VPN connection manually.',
      });
    }
  }

  private handlePrimaryVpnChange(
    primaryVpnId: string | null,
  ): void {
    if (this.state.primaryVpnId === primaryVpnId) {
      return;
    }

    this.cancelDisconnection();
    this.releaseOwnership();

    this.retryNotBefore = 0;
    this.lastScanTimestamp = null;

    if (this.suspendedVpnId !== primaryVpnId) {
      this.suspendedVpnId = null;
    }
  }

  private isFreshSnapshot(
    snapshot: BrowserMonitoringSnapshot,
  ): boolean {
    const timestamp = Date.parse(
      snapshot.checkedAt,
    );

    const age = this.clock.wallNow() - timestamp;

    return (
      Number.isFinite(timestamp) &&
      age >= 0 &&
      age <= MAX_SNAPSHOT_AGE_MS
    );
  }

  private isConfigurationCurrent(
    previous: AppSettings,
    current: AppSettings,
  ): boolean {
    return (
      current.automation.enabled &&
      previous.primaryVpnId === current.primaryVpnId &&
      JSON.stringify(previous.domains) ===
        JSON.stringify(current.domains)
    );
  }

  private isCurrentGeneration(
    generation: number,
  ): boolean {
    return this.generation === generation;
  }

  private cancelDisconnection(): void {
    this.noMatchSince = null;

    this.updateState({
      disconnectRemainingSeconds: null,
    });
  }

  private releaseOwnership(): void {
    this.updateState({
      ownership: 'none',
      ownedVpnId: null,
    });
  }

  private updateState(
    state: Partial<AutomationState>,
  ): void {
    this.state = {
      ...this.state,
      ...state,

      updatedAt: new Date(
        this.clock.wallNow(),
      ).toISOString(),
    };
  }
}
