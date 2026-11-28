
import { ipcMain } from 'electron';

import { IPC_CHANNELS } from '../../shared/constants/ipc';
import { type AppSettings } from '../../shared/types';

import { type SettingsService } from '../services/settings';

import { validateSender } from './validate-sender';

import {
  validateVpnId,
  validateDomainId,
  validateCreateDomainInput,
  validateUpdateDomainInput,
  validateAutomationInput,
} from './validate-arguments';

export const registerSettingsIpc = (
  settingsService: SettingsService,
): void => {
  ipcMain.handle(
    IPC_CHANNELS.SETTINGS.GET,
    async (event): Promise<AppSettings> => {
      validateSender(event);

      return settingsService.get();
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SETTINGS.SET_PRIMARY_VPN,
    async (
      event,
      value: unknown,
    ): Promise<AppSettings> => {
      validateSender(event);

      const id = value === null
        ? null
        : validateVpnId(value);

      return settingsService.setPrimaryVpn(id);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SETTINGS.ADD_DOMAIN,
    async (
      event,
      value: unknown,
    ): Promise<AppSettings> => {
      validateSender(event);

      return settingsService.addDomain(
        validateCreateDomainInput(value),
      );
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SETTINGS.UPDATE_DOMAIN,
    async (
      event,
      value: unknown,
    ): Promise<AppSettings> => {
      validateSender(event);

      return settingsService.updateDomain(
        validateUpdateDomainInput(value),
      );
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SETTINGS.REMOVE_DOMAIN,
    async (
      event,
      value: unknown,
    ): Promise<AppSettings> => {
      validateSender(event);

      return settingsService.removeDomain(
        validateDomainId(value),
      );
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SETTINGS.UPDATE_AUTOMATION,
    async (
      event,
      value: unknown,
    ): Promise<AppSettings> => {
      validateSender(event);

      return settingsService.updateAutomation(
        validateAutomationInput(value),
      );
    },
  );
};

export const unregisterSettingsIpc = (): void => {
  for (const channel of Object.values(IPC_CHANNELS.SETTINGS)) {
    ipcMain.removeHandler(channel);
  }
};
