
import {
  type AutomationState,
  type BrowserMonitoringState,
  type VpnOperationResult,
} from '../../../shared/types';

import { type VpnService } from '../vpn';

import {
  type AutomationEngine,
} from './automation.engine';

type AutomationEnginePort = Pick<
  AutomationEngine,
  'evaluate' |
  'getState' |
  'reset' |
  'suspend' |
  'waitForIdle'
>;

type ManualVpnService = Pick<
  VpnService,
  'connect' |
  'disconnect'
>;

export class AutomationCoordinator {
  private queue: Promise<void> = Promise.resolve();

  private pendingOperations = 0;

  private revision = 0;

  constructor(
    private readonly engine: AutomationEnginePort,
    private readonly vpnService: ManualVpnService,
  ) {}

  getState(): AutomationState {
    return this.engine.getState();
  }

  getRevision(): number {
    return this.revision;
  }

  isBusy(): boolean {
    return this.pendingOperations > 0;
  }

  async evaluate(
    monitoring: BrowserMonitoringState,
    revision: number,
  ): Promise<AutomationState> {
    if (
      this.isBusy() ||
      revision !== this.revision
    ) {
      return this.getState();
    }

    return this.engine.evaluate(
      monitoring,
    );
  }

  connect(
    vpnId: string,
  ): Promise<VpnOperationResult> {
    return this.runExclusive(
      () => {
        this.engine.reset();
      },

      () => this.vpnService.connect(vpnId),
    );
  }

  disconnect(
    vpnId: string,
  ): Promise<VpnOperationResult> {
    return this.runExclusive(
      () => {
        this.engine.suspend(vpnId);
      },

      () => this.vpnService.disconnect(vpnId),
    );
  }

  updateConfiguration<T>(
    operation: () => Promise<T>,
  ): Promise<T> {
    return this.runExclusive(
      () => {
        this.engine.reset();
      },

      operation,
    );
  }

  stopAutomation(): AutomationState {
    this.revision += 1;

    return this.engine.reset();
  }

  private runExclusive<T>(
    invalidate: () => void,
    operation: () => Promise<T>,
  ): Promise<T> {
    this.pendingOperations += 1;
    this.revision += 1;

    invalidate();

    const result = this.queue.then(
      async () => {
        await this.engine.waitForIdle();

        invalidate();

        return operation();
      },
    );

    const completed = result.finally(() => {
      this.pendingOperations -= 1;
      this.revision += 1;
    });

    this.queue = completed.then(
      () => undefined,
      () => undefined,
    );

    return completed;
  }
}
