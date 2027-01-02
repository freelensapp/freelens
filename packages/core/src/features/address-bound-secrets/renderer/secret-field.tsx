/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Button } from "@freelensapp/button";
import { withInjectables } from "@ogre-tools/injectable-react";
import { useEffect, useRef, useState } from "react";
import productNameInjectable from "../../../common/vars/product-name.injectable";
import { Input } from "../../../renderer/components/input";
import { SubTitle } from "../../../renderer/components/layout/sub-title";

import type { ReactNode } from "react";

import type { SecretResponse, SecretStatus } from "../common/secret-status";

export interface SecretFieldProps {
  title: string;
  /** What the texts call the secret, such as "token". */
  secretName: string;
  /** The owner and the address of the secret, as they are stored. The status is asked for again when it changes. */
  subject: string;
  /** Whether the address can have a secret. */
  hasAddress: boolean;
  /** Whether the settings hold the secret in clear text, because it could not be moved to the encrypted storage. */
  isInSettings: boolean;
  requestStatus: () => Promise<SecretResponse>;
  storeSecret: (secret: string) => Promise<SecretResponse>;
  removeSecret: () => Promise<SecretResponse>;
  /** Whether the spaces around the secret are a part of it. */
  keepsSpaces?: boolean;
  className?: string;
  children?: ReactNode;
  "data-testid"?: string;
}

interface Dependencies {
  productName: string;
}

/**
 * The field of a secret that main keeps encrypted. What is stored is never shown: the field only says that a secret is
 * stored, takes a new one, or removes it.
 */
const NonInjectedSecretField = ({
  title,
  secretName,
  subject,
  hasAddress,
  isInSettings,
  requestStatus,
  storeSecret,
  removeSecret,
  keepsSpaces = false,
  className,
  children,
  productName,
  "data-testid": testId,
}: SecretFieldProps & Dependencies) => {
  const [secret, setSecret] = useState("");
  const [status, setStatus] = useState<SecretStatus>();
  const [error, setError] = useState<string>();
  const lastRequest = useRef(0);

  const run = async (request: () => Promise<SecretResponse>) => {
    const requestId = ++lastRequest.current;
    const response = await request();

    // Only the latest request says how things are now.
    if (requestId === lastRequest.current) {
      setStatus(response.status === "fulfilled" ? response : undefined);
      setError(response.status === "rejected" ? response.message : undefined);
    }

    return response.status === "fulfilled";
  };

  useEffect(() => {
    setSecret("");
    setStatus(undefined);
    setError(undefined);

    // Without an address too, as the field also says whether the system can store a secret at all.
    void run(requestStatus);

    return () => {
      lastRequest.current++;
    };
  }, [subject]);

  const save = async () => {
    const value = keepsSpaces ? secret : secret.trim();

    if (value && (await run(() => storeSecret(value)))) {
      setSecret("");
    }
  };

  const isUnavailable = status?.isAvailable === false;
  const isStored = isInSettings || status?.isStored === true;

  return (
    <section className={className}>
      <SubTitle title={title} />
      <div className="flex gap-2 items-center">
        <Input
          aria-label={title}
          className="grow"
          theme="round-black"
          type="password"
          autoComplete="off"
          value={secret}
          onChange={setSecret}
          onBlur={() => void save()}
          disabled={!hasAddress || isUnavailable}
          placeholder={
            isStored
              ? `The ${secretName} is stored.${isUnavailable ? "" : " Type a new one to replace it."}`
              : isUnavailable
                ? undefined
                : hasAddress
                  ? `Type the ${secretName}`
                  : "Set the URL first"
          }
          data-testid={testId}
        />
        {(isStored || error) && (
          <Button
            plain
            label="Remove"
            onClick={() => void run(removeSecret)}
            data-testid={testId && `${testId}-remove`}
          />
        )}
      </div>
      {error && (
        <small className="hint" role="alert">
          {error}
        </small>
      )}
      {isInSettings && (
        <small className="hint" data-testid={testId && `${testId}-not-encrypted`}>
          The {secretName} is stored in the settings and is not encrypted. {productName} tries to move it to the
          encrypted storage on each start.
        </small>
      )}
      {children && <small className="hint">{children}</small>}
      <small className="hint">
        {isUnavailable
          ? `This system has no secret store to encrypt with, so ${productName} does not store a new ${secretName}.`
          : `${isInSettings ? "A new" : "The"} ${secretName} is stored encrypted, apart from the settings, and sent only to the host of the URL. After a change of the host it has to be typed again.`}
      </small>
    </section>
  );
};

export const SecretField = withInjectables<Dependencies, SecretFieldProps>(NonInjectedSecretField, {
  getProps: (di, props) => ({ ...props, productName: di.inject(productNameInjectable) }),
});
