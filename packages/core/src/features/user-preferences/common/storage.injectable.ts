/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { prefixedLoggerInjectable } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import { action } from "mobx";
import { toJS } from "../../../common/utils";
import storeMigrationVersionInjectable from "../../../common/vars/store-migration-version.injectable";
import { createCorePersistentStorageInjectionToken } from "../../persistent-storage/common/core-storage";
import persistentStorageMigrationsInjectable from "../../persistent-storage/common/migrations.injectable";
import { withoutProxyPassword } from "../../proxy-password/common/proxy-url";
import { migrateLegacyThemePreferences } from "./migrate-legacy-theme-preferences";
import { userPreferencesMigrationInjectionToken } from "./migrations-token";
import userPreferenceDescriptorsInjectable from "./preference-descriptors.injectable";
import userPreferencesStateInjectable from "./state.injectable";

import type { UserPreferencesModel } from "./preferences-helpers";

export interface UserStoreModel {
  preferences: UserPreferencesModel;
}

const userPreferencesPersistentStorageInjectable = getInjectable({
  id: "user-preferences-persistent-storage",
  instantiate: (di) => {
    const createPersistentStorage = di.inject(createCorePersistentStorageInjectionToken);
    const logger = di.inject(prefixedLoggerInjectable, "USER-PREFERENCES");
    const descriptors = di.inject(userPreferenceDescriptorsInjectable);
    const state = di.inject(userPreferencesStateInjectable);

    return createPersistentStorage<UserStoreModel>({
      configName: "lens-user-store",
      projectVersion: di.inject(storeMigrationVersionInjectable),
      migrations: di.inject(persistentStorageMigrationsInjectable, userPreferencesMigrationInjectionToken),
      fromStore: action(({ preferences: storedPreferences = {} }) => {
        // The password of the proxy is still in the settings when it could not be moved to the encrypted storage.
        const { httpsProxy } = storedPreferences;

        logger.debug("fromStore()", {
          preferences: { ...storedPreferences, httpsProxy: httpsProxy && withoutProxyPassword(httpsProxy) },
        });

        const preferences = migrateLegacyThemePreferences(storedPreferences);

        state.allowErrorReporting = descriptors.allowErrorReporting.fromStore(preferences.allowErrorReporting);
        state.allowUntrustedCAs = descriptors.allowUntrustedCAs.fromStore(preferences.allowUntrustedCAs);
        state.theme = descriptors.theme.fromStore(preferences.theme);
        state.themeVariant = descriptors.themeVariant.fromStore(preferences.themeVariant);
        state.accentColorDark = descriptors.accentColorDark.fromStore(preferences.accentColorDark);
        state.accentColorLight = descriptors.accentColorLight.fromStore(preferences.accentColorLight);
        state.overviewStyle = descriptors.overviewStyle.fromStore(preferences.overviewStyle);
        state.zoom = descriptors.zoom.fromStore(preferences.zoom);
        state.downloadBinariesPath = descriptors.downloadBinariesPath.fromStore(preferences.downloadBinariesPath);
        state.downloadKubectlBinaries = descriptors.downloadKubectlBinaries.fromStore(
          preferences.downloadKubectlBinaries,
        );
        state.downloadMirror = descriptors.downloadMirror.fromStore(preferences.downloadMirror);
        state.downloadCustomMirror = descriptors.downloadCustomMirror.fromStore(preferences.downloadCustomMirror);
        state.editorConfiguration = descriptors.editorConfiguration.fromStore(preferences.editorConfiguration);
        state.extensionRegistryUrl = descriptors.extensionRegistryUrl.fromStore(preferences.extensionRegistryUrl);
        state.marketplaceIndexUrl = descriptors.marketplaceIndexUrl.fromStore(preferences.marketplaceIndexUrl);
        state.helmBinariesPath = descriptors.helmBinariesPath.fromStore(preferences.helmBinariesPath);
        state.helmServerSide = descriptors.helmServerSide.fromStore(preferences.helmServerSide);
        state.fetchMetrics = descriptors.fetchMetrics.fromStore(preferences.fetchMetrics);
        state.autoDetectPrometheus = descriptors.autoDetectPrometheus.fromStore(preferences.autoDetectPrometheus);
        state.hiddenTableColumns = descriptors.hiddenTableColumns.fromStore(preferences.hiddenTableColumns);
        state.hiddenResourceMapKinds = descriptors.hiddenResourceMapKinds.fromStore(preferences.hiddenResourceMapKinds);
        state.httpsProxy = descriptors.httpsProxy.fromStore(preferences.httpsProxy);
        state.kubectlBinariesPath = descriptors.kubectlBinariesPath.fromStore(preferences.kubectlBinariesPath);
        state.localeTimezone = descriptors.localeTimezone.fromStore(preferences.localeTimezone);
        state.openAtLogin = descriptors.openAtLogin.fromStore(preferences.openAtLogin);
        state.showSplashScreen = descriptors.showSplashScreen.fromStore(preferences.showSplashScreen);
        state.showTrayIcon = descriptors.showTrayIcon.fromStore(preferences.showTrayIcon);
        state.hotbarAutoHide = descriptors.hotbarAutoHide.fromStore(preferences.hotbarAutoHide);
        state.persistentSearch = descriptors.persistentSearch.fromStore(preferences.persistentSearch);
        state.logViewerPreferences = descriptors.logViewerPreferences.fromStore(preferences.logViewerPreferences);
        state.shell = descriptors.shell.fromStore(preferences.shell);
        state.syncKubeconfigEntries = descriptors.syncKubeconfigEntries.fromStore(preferences.syncKubeconfigEntries);
        state.terminalConfig = descriptors.terminalConfig.fromStore(preferences.terminalConfig);
        state.terminalCopyOnSelect = descriptors.terminalCopyOnSelect.fromStore(preferences.terminalCopyOnSelect);
        state.terminalTheme = descriptors.terminalTheme.fromStore(preferences.terminalTheme);
        state.terminalThemeVariant = descriptors.terminalThemeVariant.fromStore(preferences.terminalThemeVariant);
        state.clusterPageMenuOrder = descriptors.clusterPageMenuOrder.fromStore(preferences.clusterPageMenuOrder);
      }),
      toJSON: () =>
        toJS({
          preferences: {
            allowErrorReporting: descriptors.allowErrorReporting.toStore(state.allowErrorReporting),
            allowUntrustedCAs: descriptors.allowUntrustedCAs.toStore(state.allowUntrustedCAs),
            theme: descriptors.theme.toStore(state.theme),
            themeVariant: descriptors.themeVariant.toStore(state.themeVariant),
            accentColorDark: descriptors.accentColorDark.toStore(state.accentColorDark),
            accentColorLight: descriptors.accentColorLight.toStore(state.accentColorLight),
            overviewStyle: descriptors.overviewStyle.toStore(state.overviewStyle),
            zoom: descriptors.zoom.toStore(state.zoom),
            downloadBinariesPath: descriptors.downloadBinariesPath.toStore(state.downloadBinariesPath),
            downloadKubectlBinaries: descriptors.downloadKubectlBinaries.toStore(state.downloadKubectlBinaries),
            downloadMirror: descriptors.downloadMirror.toStore(state.downloadMirror),
            downloadCustomMirror: descriptors.downloadCustomMirror.toStore(state.downloadCustomMirror),
            editorConfiguration: descriptors.editorConfiguration.toStore(state.editorConfiguration),
            extensionRegistryUrl: descriptors.extensionRegistryUrl.toStore(state.extensionRegistryUrl),
            marketplaceIndexUrl: descriptors.marketplaceIndexUrl.toStore(state.marketplaceIndexUrl),
            helmBinariesPath: descriptors.helmBinariesPath.toStore(state.helmBinariesPath),
            helmServerSide: descriptors.helmServerSide.toStore(state.helmServerSide),
            fetchMetrics: descriptors.fetchMetrics.toStore(state.fetchMetrics),
            autoDetectPrometheus: descriptors.autoDetectPrometheus.toStore(state.autoDetectPrometheus),
            hiddenTableColumns: descriptors.hiddenTableColumns.toStore(state.hiddenTableColumns),
            hiddenResourceMapKinds: descriptors.hiddenResourceMapKinds.toStore(state.hiddenResourceMapKinds),
            httpsProxy: descriptors.httpsProxy.toStore(state.httpsProxy),
            kubectlBinariesPath: descriptors.kubectlBinariesPath.toStore(state.kubectlBinariesPath),
            localeTimezone: descriptors.localeTimezone.toStore(state.localeTimezone),
            openAtLogin: descriptors.openAtLogin.toStore(state.openAtLogin),
            showSplashScreen: descriptors.showSplashScreen.toStore(state.showSplashScreen),
            showTrayIcon: descriptors.showTrayIcon.toStore(state.showTrayIcon),
            hotbarAutoHide: descriptors.hotbarAutoHide.toStore(state.hotbarAutoHide),
            persistentSearch: descriptors.persistentSearch.toStore(state.persistentSearch),
            logViewerPreferences: descriptors.logViewerPreferences.toStore(state.logViewerPreferences),
            shell: descriptors.shell.toStore(state.shell),
            syncKubeconfigEntries: descriptors.syncKubeconfigEntries.toStore(state.syncKubeconfigEntries),
            terminalConfig: descriptors.terminalConfig.toStore(state.terminalConfig),
            terminalCopyOnSelect: descriptors.terminalCopyOnSelect.toStore(state.terminalCopyOnSelect),
            terminalTheme: descriptors.terminalTheme.toStore(state.terminalTheme),
            terminalThemeVariant: descriptors.terminalThemeVariant.toStore(state.terminalThemeVariant),
            clusterPageMenuOrder: descriptors.clusterPageMenuOrder.toStore(state.clusterPageMenuOrder),
          },
        }),
    });
  },
});

export default userPreferencesPersistentStorageInjectable;
