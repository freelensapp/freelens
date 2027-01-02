/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Icon } from "@freelensapp/icon";
import { secretApiInjectable } from "@freelensapp/kube-api-specifics";
import { base64, cssNames, isObject } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import React, { useState } from "react";

import type { SecretApi } from "@freelensapp/kube-api";
import type { EnvVarKeySelector } from "@freelensapp/kube-object";
import type { SetRequired } from "@freelensapp/type-fest";

export interface SecretKeyProps {
  reference: SetRequired<EnvVarKeySelector, "name">;
  namespace: string;
}

interface Dependencies {
  secretApi: SecretApi;
}

const NonInjectedSecretKey = (props: SecretKeyProps & Dependencies) => {
  const {
    reference: { name, key },
    namespace,
    secretApi,
  } = props;

  const [loading, setLoading] = useState(false);
  const [secretData, setSecretData] = useState<string>();

  if (!name) {
    return null;
  }

  const showKey = async (evt: React.MouseEvent) => {
    evt.preventDefault();
    setLoading(true);

    try {
      // Not from the secret store: it keeps the first secret it loaded by name,
      // and would reveal the old value of one that changed since.
      const secret = await secretApi.get({ name, namespace });
      const value = secret?.data[key];

      try {
        setSecretData(base64.decode(value ?? ""));
      } catch {
        setSecretData(value);
      }
    } catch (error) {
      if (error instanceof Error) {
        setSecretData(`${error}`);
      } else if (isObject(error)) {
        setSecretData(`Error: ${JSON.stringify(error)}`);
      } else {
        setSecretData(`Error: ${error}`);
      }
    } finally {
      setLoading(false);
    }
  };

  if (secretData) {
    return <>{secretData}</>;
  }

  return (
    <>
      {`secret(${name})[${key}]`}
      &nbsp;
      <Icon
        className={cssNames("secret-button", { loading })}
        material="visibility"
        tooltip="Show"
        disabled={loading}
        onClick={showKey}
        data-testid={`show-secret-button-for-${namespace}/${name}:${key}`}
      />
    </>
  );
};

export const SecretKey = withInjectables<Dependencies, SecretKeyProps>(NonInjectedSecretKey, {
  getProps: (di, props) => ({
    ...props,
    secretApi: di.inject(secretApiInjectable),
  }),
});
