
import App from '@renderer/app/App';

import {
  createDefaultSettings,
} from '@shared/lib/settings';

import {
  createMockApi,
} from '../support/mocks/vpn-api.mock';

const createConfiguredSettings = () => ({
  ...createDefaultSettings(),

  primaryVpnId: 'vpn-1',

  domains: [
    {
      id: 'rule-1',
      domain: 'example.com',
      enabled: true,
      includeSubdomains: true,
    },
  ],
});

describe('Automation settings', () => {
  const mountApp = (
    configured = false,
  ): void => {
    cy.window().then((window) => {
      window.api = createMockApi(
        undefined,

        configured
          ? createConfiguredSettings()
          : createDefaultSettings(),
      );
    });

    cy.mount(<App />);
  };

  const getEnableInput = () => {
    return cy.contains(
      'label',
      'Enable automation',
    ).find('input');
  };

  const getAutoDisconnectInput = () => {
    return cy.contains(
      'label',
      'Automatic disconnection',
    ).find('input');
  };

  const getDelayInput = () => {
    return cy.get(
      'input[type="number"][max="3600"]',
    );
  };

  const getIntervalInput = () => {
    return cy.get(
      'input[type="number"][max="60"]',
    );
  };

  const saveSettings = (): void => {
    cy.contains('button', 'Save settings')
      .should('be.enabled')
      .click();

    cy.contains('Automation settings saved.')
      .should('be.visible');
  };

  it('displays the automation settings section', () => {
    mountApp();

    cy.contains('h2', 'Automation settings')
      .should('be.visible');
  });

  it('displays default timing preferences', () => {
    mountApp();

    getDelayInput()
      .should('have.value', '30');

    getIntervalInput()
      .should('have.value', '3');
  });

  it('requires configuration before enabling automation', () => {
    mountApp();

    getEnableInput()
      .should('be.disabled');

    cy.contains(
      'Select an available primary VPN and add at least one enabled domain rule.',
    ).should('be.visible');
  });

  it('allows enabling automation with valid configuration', () => {
    mountApp(true);

    getEnableInput()
      .should('be.enabled')
      .check();

    saveSettings();

    getEnableInput()
      .should('be.checked');
  });

  it('disables saving when no changes exist', () => {
    mountApp(true);

    cy.contains('button', 'Save settings')
      .should('be.disabled');
  });

  it('persists a custom disconnect delay', () => {
    mountApp(true);

    getDelayInput().clear();

    getDelayInput().type('60');

    saveSettings();

    getDelayInput()
      .should('have.value', '60');

    cy.window().then(async (window) => {
      const settings = await window.api.settings.get();

      expect(
        settings.automation.disconnectDelaySeconds,
      ).to.equal(60);
    });
  });

  it('persists a custom polling interval', () => {
    mountApp(true);

    getIntervalInput().clear();

    getIntervalInput().type('5');

    saveSettings();

    cy.window().then(async (window) => {
      const settings = await window.api.settings.get();

      expect(
        settings.automation.pollingIntervalSeconds,
      ).to.equal(5);
    });
  });

  it('rejects an invalid polling interval', () => {
    mountApp(true);

    getIntervalInput().clear();

    getIntervalInput().type('61');

    cy.contains(
      'Enter valid whole-number timing values.',
    ).should('be.visible');

    cy.contains('button', 'Save settings')
      .should('be.disabled');
  });

  it('rejects an empty polling interval', () => {
    mountApp(true);

    getIntervalInput().clear();

    cy.contains('button', 'Save settings')
      .should('be.disabled');
  });

  it('disables the delay field when auto-disconnect is disabled', () => {
    mountApp(true);

    getAutoDisconnectInput().uncheck();

    getDelayInput()
      .should('be.disabled');

    saveSettings();

    getAutoDisconnectInput()
      .should('not.be.checked');
  });

  it('resets unsaved changes', () => {
    mountApp(true);

    getDelayInput().clear();

    getDelayInput().type('120');

    cy.contains('button', /^Reset$/)
      .click();

    getDelayInput()
      .should('have.value', '30');

    cy.contains('button', 'Save settings')
      .should('be.disabled');
  });

  it('restores saved automation preferences', () => {
    cy.window().then((window) => {
      const settings = createConfiguredSettings();

      settings.automation.enabled = true;
      settings.automation.disconnectDelaySeconds = 120;
      settings.automation.pollingIntervalSeconds = 10;

      window.api = createMockApi(
        undefined,
        settings,
      );
    });

    cy.mount(<App />);

    getEnableInput()
      .should('be.checked');

    getDelayInput()
      .should('have.value', '120');

    getIntervalInput()
      .should('have.value', '10');
  });

  it('handles persistence failures', () => {
    cy.window().then((window) => {
      const api = createMockApi(
        undefined,
        createConfiguredSettings(),
      );

      api.settings.updateAutomation = () => Promise.reject(
        new Error('Unable to save automation settings'),
      );

      window.api = api;
    });

    cy.mount(<App />);

    getDelayInput().clear();

    getDelayInput().type('90');

    cy.contains('button', 'Save settings')
      .click();

    cy.contains(
      'Unable to save automation settings',
    ).should('be.visible');

    getDelayInput()
      .should('have.value', '90');
  });

  it('does not connect a VPN when saving preferences', () => {
    cy.window().then((window) => {
      const api = createMockApi(
        undefined,
        createConfiguredSettings(),
      );

      cy.spy(api.vpn, 'connect')
        .as('connectVpn');

      cy.spy(api.vpn, 'disconnect')
        .as('disconnectVpn');

      window.api = api;
    });

    cy.mount(<App />);

    getEnableInput().check();

    saveSettings();

    cy.get('@connectVpn')
      .should('not.have.been.called');

    cy.get('@disconnectVpn')
      .should('not.have.been.called');
  });
});
