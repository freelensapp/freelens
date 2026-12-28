/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { secretApiInjectable } from "@freelensapp/kube-api-specifics";
import { Secret, SecretType, ServiceAccount } from "@freelensapp/kube-object";
import { act } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDiForUnitTesting } from "../../../../getDiForUnitTesting";
import secretStoreInjectable from "../../../config-secrets/store.injectable";
import { renderFor } from "../../../test-utils/renderFor";
import { ServiceAccountsDetails } from "../details";

import type { SecretApi } from "@freelensapp/kube-api";

import type { RenderResult } from "@testing-library/react";

import type { SecretStore } from "../../../config-secrets/store";
import type { DiRender } from "../../../test-utils/renderFor";

const makeAccount = (name: string, secrets: { name: string }[] = []) =>
  new ServiceAccount({
    apiVersion: "v1",
    kind: "ServiceAccount",
    metadata: {
      name,
      namespace: "default",
      resourceVersion: "1",
      selfLink: `/api/v1/namespaces/default/serviceaccounts/${name}`,
      uid: `${name}-uid`,
    },
    secrets,
  });

const makeToken = (name: string, accountName: string) =>
  new Secret({
    apiVersion: "v1",
    kind: "Secret",
    metadata: {
      name,
      namespace: "default",
      resourceVersion: "1",
      selfLink: `/api/v1/namespaces/default/secrets/${name}`,
      uid: `${name}-uid`,
      annotations: { "kubernetes.io/service-account.name": accountName },
    },
    type: SecretType.ServiceAccountToken,
    data: { token: `value-of-${name}` },
  });

const someAccount = makeAccount("some-account", [{ name: "named-token" }]);
const otherAccount = makeAccount("other-account");
const emptyAccount = makeAccount("empty-account");

const namedToken = makeToken("named-token", "some-account");
const unnamedToken = makeToken("unnamed-token", "some-account");
const otherToken = makeToken("other-token", "other-account");

describe("<ServiceAccountsDetails /> tokens", () => {
  let render: DiRender;
  let listSecrets: ReturnType<typeof vi.fn<SecretApi["list"]>>;

  const open = async (account: ServiceAccount) => {
    const result = render(<ServiceAccountsDetails key={account.getId()} object={account} />);

    await act(async () => {});

    return result;
  };
  const getTokenLinks = (result: RenderResult) =>
    [...result.baseElement.querySelectorAll(".DrawerItem.links a")].map((link) => link.textContent);

  beforeEach(() => {
    const di = getDiForUnitTesting();

    listSecrets = vi.fn<SecretApi["list"]>().mockResolvedValue([namedToken, unnamedToken, otherToken]);

    di.override(secretApiInjectable, () => ({ list: listSecrets }) as Partial<SecretApi> as SecretApi);
    // Holds what the Secrets page has loaded, as after a visit to it.
    di.override(
      secretStoreInjectable,
      () =>
        ({
          items: [namedToken, unnamedToken, otherToken],
          load: async () => namedToken,
        }) as unknown as SecretStore,
    );

    render = renderFor(di);
  });

  it("links the tokens of the account, also one the account does not name", async () => {
    const result = await open(someAccount);

    expect(result.getByText("Tokens")).toBeInTheDocument();
    expect(getTokenLinks(result)).toEqual(["named-token", "unnamed-token"]);
  });

  it("does not show the values of the tokens", async () => {
    const result = await open(someAccount);

    expect(getTokenLinks(result)).toHaveLength(2);
    expect(result.baseElement.innerHTML).not.toContain("value-of-");
  });

  it("lists only the token secrets of the namespace, apart from the watch of all its secrets", async () => {
    await open(someAccount);

    expect(listSecrets).toHaveBeenCalledExactlyOnceWith(
      { namespace: "default", resourceVersionKey: "service-account-tokens/default" },
      { fieldSelector: "type=kubernetes.io/service-account-token" },
    );
  });

  it("shows no row for an account without a token", async () => {
    const result = await open(emptyAccount);

    expect(result.getByText("Mountable secrets")).toBeInTheDocument();
    expect(result.queryByText("Tokens")).not.toBeInTheDocument();
  });

  it("shows the rest of the details when the user may not list secrets", async () => {
    listSecrets.mockRejectedValue(new Error("secrets is forbidden"));

    const result = await open(someAccount);

    expect(listSecrets).toHaveBeenCalled();
    expect(result.queryByText("Tokens")).not.toBeInTheDocument();
    expect(result.baseElement.querySelector(".ServiceAccountsSecret")).toHaveTextContent("named-token");
  });

  it("shows the tokens of the current account when another was opened while the list was loading", async () => {
    const answers: ((secrets: Secret[]) => void)[] = [];

    listSecrets.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));

    const result = await open(someAccount);

    result.rerender(<ServiceAccountsDetails key={otherAccount.getId()} object={otherAccount} />);
    await act(async () => {});
    expect(answers).toHaveLength(2);

    await act(async () => answers[1]([namedToken, unnamedToken, otherToken]));
    await act(async () => answers[0]([namedToken, unnamedToken, otherToken]));

    expect(getTokenLinks(result)).toEqual(["other-token"]);
  });
});
