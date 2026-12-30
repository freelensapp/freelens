/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import catalogCategoryRegistryInjectable from "../common/catalog/category-registry.injectable";
import requestExtensionDataFolderInjectable from "../features/file-system-provisioner/renderer/request-extension-data-folder.injectable";
import navigateToPreferencesInjectable from "../features/preferences/common/navigate-to-preferences.injectable";
import catalogEntityRegistryInjectable from "../renderer/api/catalog/entity/registry.injectable";
import dockTabsOfExtensionInjectable from "../renderer/components/dock/extension-tabs/dock-tabs-of-extension.injectable";
import { getExtensionRoutePath } from "../renderer/routes/for-extension";
import getExtensionPageParametersInjectable from "../renderer/routes/get-extension-page-parameters.injectable";
import navigateToRouteInjectable from "../renderer/routes/navigate-to-route.injectable";
import routesInjectable from "../renderer/routes/routes.injectable";
import { getEnvironmentSpecificDiForExtensionApi } from "./extension-api-di";
import { Disposers, LensExtension } from "./lens-extension";

import type { ClusterFrameChildComponent } from "@freelensapp/react-application";
import type { Disposer } from "@freelensapp/utilities";

import type { IComputedValue } from "mobx";

import type { CatalogCategoryRegistry, CatalogEntity, CategoryFilter } from "../common/catalog";
import type { KubernetesCluster } from "../common/catalog-entities";
import type { Route } from "../common/front-end-routing/front-end-route-injection-token";
import type { NavigateToRoute } from "../common/front-end-routing/navigate-to-route-injection-token";
import type { AppPreferenceRegistration } from "../features/preferences/renderer/extension-preferences/app-preference-registration";
import type { AppPreferenceTabRegistration } from "../features/preferences/renderer/extension-preferences/app-preference-tab-registration";
import type { CatalogEntityRegistry, EntityFilter } from "../renderer/api/catalog/entity/registry";
import type { AdditionalCategoryColumnRegistration } from "../renderer/components/catalog/custom-category-columns";
import type { CustomCategoryViewRegistration } from "../renderer/components/catalog/custom-views";
import type { CatalogEntityDetailRegistration } from "../renderer/components/catalog/entity-details/token";
import type { CommandRegistration } from "../renderer/components/command-palette/registered-commands/commands";
import type { CustomResourceRegistration } from "../renderer/components/custom-resource-definitions/custom-resource-registration";
import type { CustomResourceColumnsRegistration } from "../renderer/components/custom-resources/custom-resource-columns-registration";
import type { KubeObjectListColumnsRegistration } from "./renderer-api/kube-object-registrations";
import type { DockTabRegistration } from "../renderer/components/dock/extension-tabs/dock-tab-registration";
import type {
  DockTabsOfExtension,
  ExtensionDockTab,
  NotifyDockTabOptions,
  OpenDockTabOptions,
} from "../renderer/components/dock/extension-tabs/dock-tabs-of-extension.injectable";
import type { EntitySettingRegistration } from "../renderer/components/entity-settings/extension-registrator.injectable";
import type { KubeObjectDetailRegistration } from "../renderer/components/kube-object-details/kube-object-detail-registration";
import type { KubeObjectMenuRegistration } from "../renderer/components/kube-object-menu/kube-object-menu-registration";
import type { ClusterPageMenuRegistration } from "../renderer/components/layout/cluster-page-menu";
import type { TopBarRegistration } from "../renderer/components/layout/top-bar/top-bar-registration";
import type { ResourceMapRegistration } from "../renderer/components/resource-map/registration";
import type { StatusBarRegistration } from "../renderer/components/status-bar/status-bar-registration";
import type { WelcomeMenuRegistration } from "../renderer/components/welcome/welcome-menu-items/welcome-menu-registration";
import type { WorkloadsOverviewDetailRegistration } from "../renderer/components/workloads-overview/workloads-overview-detail-registration";
import type { KubeObjectHandlerRegistration } from "../renderer/kube-object/handler";
import type { GetExtensionPageParameters } from "../renderer/routes/get-extension-page-parameters.injectable";
import type { PageRegistration } from "../renderer/routes/page-registration";
import type { InstalledExtension } from "./common-api";
import type { LensExtensionDependencies } from "./lens-extension";

interface LensRendererExtensionDependencies extends LensExtensionDependencies {
  navigateToRoute: NavigateToRoute;
  getExtensionPageParameters: GetExtensionPageParameters;
  readonly routes: IComputedValue<Route<unknown>[]>;
  navigateToPreferences: (tabId?: string) => void;
  readonly entityRegistry: CatalogEntityRegistry;
  readonly categoryRegistry: CatalogCategoryRegistry;
  readonly dockTabsOfExtension: (extensionId: string) => DockTabsOfExtension;
}

export class LensRendererExtension extends LensExtension {
  globalPages: PageRegistration[] = [];
  clusterPages: PageRegistration[] = [];
  clusterPageMenus: ClusterPageMenuRegistration[] = [];
  clusterFrameComponents: ClusterFrameChildComponent[] = [];
  appPreferences: AppPreferenceRegistration[] = [];
  appPreferenceTabs: AppPreferenceTabRegistration[] = [];
  entitySettings: EntitySettingRegistration[] = [];
  statusBarItems: StatusBarRegistration[] = [];
  kubeObjectDetailItems: KubeObjectDetailRegistration[] = [];
  kubeObjectMenuItems: KubeObjectMenuRegistration[] = [];
  kubeWorkloadsOverviewItems: WorkloadsOverviewDetailRegistration[] = [];
  commands: CommandRegistration[] = [];
  welcomeMenus: WelcomeMenuRegistration[] = [];
  catalogEntityDetailItems: CatalogEntityDetailRegistration<CatalogEntity>[] = [];
  topBarItems: TopBarRegistration[] = [];
  additionalCategoryColumns: AdditionalCategoryColumnRegistration[] = [];
  customCategoryViews: CustomCategoryViewRegistration[] = [];
  kubeObjectHandlers: KubeObjectHandlerRegistration[] = [];

  /**
   * The model classes of the custom resources this extension presents with
   * pages of its own. While the extension is enabled, the Custom Resources tree
   * of the cluster sidebar leaves them out; their definitions stay in the
   * Definitions list.
   */
  customResources: CustomResourceRegistration[] = [];

  /**
   * How the host shows the printer columns of custom resources, in their
   * details and in their list: a column rendered with a component of the
   * extension's, or hidden. `Renderer.K8sApi.columnsFor` builds an entry from
   * a model class. A column no entry names shows as the host shows it.
   */
  customResourceColumns: CustomResourceColumnsRegistration[] = [];

  /**
   * Columns this extension adds to the list of a built-in resource, such as
   * Pods. `Renderer.K8sApi.listColumnsFor` builds an entry from a model class.
   */
  kubeObjectListColumns: KubeObjectListColumnsRegistration[] = [];

  /**
   * What this extension adds to the resource maps of the Workloads, Network,
   * Storage and Access Control sections: the kinds of its custom resources,
   * what their objects are connected with, and how they do. It can also say
   * more about the kinds that a map has already, and place them next to its own.
   */
  resourceMaps: ResourceMapRegistration[] = [];

  /**
   * The kinds of tabs this extension adds to the dock of the cluster view, next
   * to the terminals, the resource editors and the logs. `openDockTab` opens a
   * tab, and an item in the "New tab" menu of the dock does with `menuItem`.
   */
  dockTabs: DockTabRegistration[] = [];

  /**
   * @ignore
   */
  declare protected readonly dependencies: LensRendererExtensionDependencies;

  constructor(extension: InstalledExtension) {
    const di = getEnvironmentSpecificDiForExtensionApi("renderer");
    const deps: LensRendererExtensionDependencies = {
      getExtensionPageParameters: di.inject(getExtensionPageParametersInjectable),
      navigateToRoute: di.inject(navigateToRouteInjectable),
      // Main names and creates the folder, so every process gets the same one
      ensureHashedDirectoryForExtension: di.inject(requestExtensionDataFolderInjectable),
      categoryRegistry: di.inject(catalogCategoryRegistryInjectable),
      entityRegistry: di.inject(catalogEntityRegistryInjectable),
      routes: di.inject(routesInjectable),
      navigateToPreferences: di.inject(navigateToPreferencesInjectable),
      dockTabsOfExtension: di.inject(dockTabsOfExtensionInjectable),
      logger: di.inject(loggerInjectionToken),
    };

    super(deps, extension);
  }

  async navigate(pageId?: string, params: object = {}) {
    const routes = this.dependencies.routes.get();
    const targetRegistration = [...this.globalPages, ...this.clusterPages].find(
      (registration) => registration.id === (pageId || undefined),
    );

    if (!targetRegistration) {
      return;
    }

    const targetRoutePath = getExtensionRoutePath(this, targetRegistration.id);
    const targetRoute = routes.find((route) => route.path === targetRoutePath);

    if (!targetRoute) {
      return;
    }

    const normalizedParams = this.dependencies.getExtensionPageParameters({
      extension: this,
      registration: targetRegistration,
    });
    // NOTE: stringify() returns string[], preserved verbatim from the previous
    // lodash/fp pipeline whose types resolved to `any`; the query type is
    // intentionally loosened as before.
    const query = Object.fromEntries(
      Object.entries(params).map(([key, value]) => [key, normalizedParams[key].stringify(value)]),
    ) as unknown as Record<string, string>;

    this.dependencies.navigateToRoute(targetRoute, {
      query,
    });
  }

  /**
   * Navigate to this extension's own preferences page.
   *
   * Opens the application preferences and selects the tab that holds the
   * preference items registered by this extension through `appPreferences`.
   * It always navigates to this extension's preferences, never to the
   * generic preferences or to another extension's preferences.
   *
   * It works from any frame: called in a cluster frame, it navigates the root
   * frame, where the preferences live.
   */
  navigateToPreferences() {
    this.dependencies.navigateToPreferences(this.sanitizedExtensionId);
  }

  /**
   * Opens a tab in the dock, selects it, and opens the dock if it is closed. The
   * tab stays after a restart, until it is closed.
   *
   * This and the other methods of the dock work in a cluster frame only, where
   * the dock is, and throw in the root frame. They see the tabs of this
   * extension only; an id of any other tab is ignored.
   * @param registrationId The `id` of an entry of `dockTabs`
   * @param options.title The title of the tab, instead of the one of the entry
   * @param options.params What the tab is about, saved with it as JSON and passed to its `Content`
   * @returns The id of the tab, which its `Content` gets as `tabId`
   */
  openDockTab(registrationId: string, options?: OpenDockTabOptions): string {
    const registration = this.dockTabs.find(({ id }) => id === registrationId);

    if (!registration) {
      throw new Error(`The extension "${this.name}" has no "${registrationId}" in its dockTabs`);
    }

    if (registration.enabled?.get() === false) {
      throw new Error(`The "${registrationId}" of the dockTabs of the extension "${this.name}" is not enabled`);
    }

    return this.dockTabsOfThis.open(registration, options);
  }

  /**
   * The open tabs of this extension in the dock, in their order. Observable.
   */
  getDockTabs(): ExtensionDockTab[] {
    return this.dockTabsOfThis.get();
  }

  /**
   * Selects a tab of this extension, and opens the dock if it is closed.
   */
  selectDockTab(tabId: string) {
    this.dockTabsOfThis.select(tabId);
  }

  renameDockTab(tabId: string, title: string) {
    this.dockTabsOfThis.rename(tabId, title);
  }

  /**
   * Marks a tab of this extension with a dot, for something new in it. The host
   * removes the dot once the user sees the tab, and adds none to a tab that is
   * shown already.
   * @param options.level How much it matters, which gives the dot its color: `info`, the default, `warning` or
   * `error`. A dot changes only to a stronger level.
   */
  notifyDockTab(tabId: string, options?: NotifyDockTabOptions) {
    this.dockTabsOfThis.notify(tabId, options);
  }

  /**
   * Closes a tab of this extension without asking its `canClose`; `onClose` is
   * called.
   */
  closeDockTab(tabId: string) {
    this.dockTabsOfThis.close(tabId);
  }

  private get dockTabsOfThis() {
    return this.dependencies.dockTabsOfExtension(this.sanitizedExtensionId);
  }

  /**
   * Defines if extension is enabled for a given cluster. This method is only
   * called when the extension is created within a cluster frame.
   *
   * The default implementation is to return `true`
   *
   * @deprecated Switch to using "enabled" or "visible" properties in each registration together with `activeCluster`
   */
  async isEnabledForCluster(cluster: KubernetesCluster): Promise<boolean> {
    return !!cluster || true;
  }

  /**
   * Add a filtering function for the catalog entities. This will be removed if the extension is disabled.
   * @param fn The function which should return a truthy value for those entities which should be kept.
   * @returns A function to clean up the filter
   */
  addCatalogFilter(fn: EntityFilter): Disposer {
    const dispose = this.dependencies.entityRegistry.addCatalogFilter(fn);

    this[Disposers].push(dispose);

    return dispose;
  }

  /**
   * Add a filtering function for the catalog categories. This will be removed if the extension is disabled.
   * @param fn The function which should return a truthy value for those categories which should be kept.
   * @returns A function to clean up the filter
   */
  addCatalogCategoryFilter(fn: CategoryFilter): Disposer {
    const dispose = this.dependencies.categoryRegistry.addCatalogCategoryFilter(fn);

    this[Disposers].push(dispose);

    return dispose;
  }
}
