/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { disposer } from "@freelensapp/utilities";
import { getInjectable, lifecycleEnum } from "@ogre-tools/injectable";
import { reaction, runInAction } from "mobx";
import { injectableDifferencingRegistratorWith } from "../../../common/utils/registrator-helper";
import { extensionRegistratorInjectionToken } from "../extension-registrator-injection-token";

import type { DiContainerForInjection } from "@ogre-tools/injectable";

import type { LensExtensionInstance } from "../../installed-extension";

export interface Extension {
  register: () => void;
  deregister: () => void;
}

type InjectableWithInstantiationClosure = { instantiate: unknown };

const isInjectableWithInstantiationClosure = (value: unknown): value is InjectableWithInstantiationClosure =>
  typeof value === "object" && value !== null && "instantiate" in value;

const throwWhenDeregisteredInjectableIsInstantiated = () => {
  throw new Error("Tried to instantiate a deregistered injectable.");
};

const releaseInstantiationClosure = (injectable: InjectableWithInstantiationClosure) => {
  Object.defineProperty(injectable, "instantiate", {
    value: throwWhenDeregisteredInjectableIsInstantiated,
  });
};

const releaseInstantiationClosures = (injectables: Iterable<unknown>) => {
  for (const injectable of injectables) {
    if (isInjectableWithInstantiationClosure(injectable)) {
      releaseInstantiationClosure(injectable);
    }
  }
};

// An extension's own view of the host's DI container: injecting this creates
// the view, and `deregister()` releases it.
//
// Injecting it is separate from `register()` on purpose, and the loader does it
// before it runs the author's `onActivate` (#2450). That is the lifecycle
// invariant the extension API promises: *the container exists before the
// author's first hook and is released after their last.* Only the population of
// the view -- calling the host's registrators, below -- has to follow
// activation, because activation can register catalog categories those
// registrators need to see.
//
// The registrators are therefore injected inside `register()` rather than in
// `instantiate`: creating the view earlier must not make anything else happen
// earlier with it.
const extensionInjectable = getInjectable({
  id: "extension",

  instantiate: (parentDi, instance): Extension => {
    const extensionInjectable = getInjectable({
      id: `extension-${instance.sanitizedExtensionId}`,

      instantiate: (childDi) => {
        const reactionDisposer = disposer();
        const registeredInjectables = new Set<InjectableWithInstantiationClosure>();

        // @ogre-tools/injectable 27.0.0 keeps a deregistered injectable reachable
        // from its container. Releasing the instantiate closure is what lets the
        // extension instance and the registrations built from it be collected.
        // The fix of the dependency is ogre-works/ogre-tools#52; once a release
        // has it, this wrapper and the release on `deregister()` can go.
        const registrationDi: Pick<DiContainerForInjection, "register" | "deregister"> = {
          register: (...injectables) => {
            for (const injectable of injectables) {
              if (isInjectableWithInstantiationClosure(injectable)) {
                registeredInjectables.add(injectable);
              }
            }

            childDi.register(...injectables);
          },
          deregister: (...injectables) => {
            childDi.deregister(...injectables);

            for (const injectable of injectables) {
              if (isInjectableWithInstantiationClosure(injectable)) {
                registeredInjectables.delete(injectable);
                releaseInstantiationClosure(injectable);
              }
            }
          },
        };

        return {
          register: () => {
            const logger = childDi.inject(loggerInjectionToken);
            const extensionRegistrators = childDi.injectManyWithMeta(extensionRegistratorInjectionToken);

            for (const { instance: extensionRegistrator, meta } of extensionRegistrators) {
              // A registrator that throws on a malformed field costs that field
              // alone: the loader registers every extension in one loop, so an
              // uncaught error would also cost the registrators after it and
              // every extension after this one.
              try {
                const injectables = extensionRegistrator(instance);
                // One per registrator: it deregisters what it registered and the
                // registrator no longer lists.
                const injectableDifferencingRegistrator = injectableDifferencingRegistratorWith(registrationDi);

                if (Array.isArray(injectables)) {
                  runInAction(() => {
                    injectableDifferencingRegistrator(injectables);
                  });
                } else {
                  reactionDisposer.push(
                    reaction(() => injectables.get(), injectableDifferencingRegistrator, {
                      fireImmediately: true,
                    }),
                  );
                }
              } catch (error) {
                logger.error(`[EXTENSIONS]: ${instance.name}: registrator "${meta.id}" failed and is skipped`, error);
              }
            }
          },

          deregister: () => {
            reactionDisposer();

            runInAction(() => {
              parentDi.deregister(extensionInjectable);
            });

            releaseInstantiationClosures([extensionInjectable, ...registeredInjectables]);
          },
        };
      },
    });

    runInAction(() => {
      parentDi.register(extensionInjectable);
    });

    return parentDi.inject(extensionInjectable);
  },

  lifecycle: lifecycleEnum.keyedSingleton({
    getInstanceKey: (di, instance: LensExtensionInstance) => instance,
  }),
});

export default extensionInjectable;
