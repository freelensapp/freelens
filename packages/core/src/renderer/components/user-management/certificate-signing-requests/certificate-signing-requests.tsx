/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import { KubeObjectAge } from "../../kube-object/age";
import { KubeObjectListLayout } from "../../kube-object-list-layout";
import { SiblingsInTabLayout } from "../../layout/siblings-in-tab-layout";
import { WithTooltip } from "../../with-tooltip";
import { formatRequestedDuration, formatStates, getStatesClassName } from "./certificate-signing-request-states";
import styles from "./certificate-signing-requests.module.scss";
import certificateSigningRequestStoreInjectable from "./store.injectable";

import type { CertificateSigningRequestStore } from "./store";

enum columnId {
  name = "name",
  signer = "signer",
  requestor = "requestor",
  requestedDuration = "requested-duration",
  state = "state",
  age = "age",
}

interface Dependencies {
  store: CertificateSigningRequestStore;
}

const NonInjectedCertificateSigningRequests = observer(({ store }: Dependencies) => (
  <SiblingsInTabLayout>
    <KubeObjectListLayout
      isConfigurable
      tableId="access_certificate_signing_requests"
      className={styles.list}
      store={store}
      sortingCallbacks={{
        [columnId.name]: (request) => request.getName(),
        [columnId.signer]: (request) => request.getSignerName(),
        [columnId.requestor]: (request) => request.getUsername() ?? "",
        [columnId.requestedDuration]: (request) => request.getExpirationSeconds() ?? 0,
        [columnId.state]: (request) => formatStates(request),
        [columnId.age]: (request) => -request.getCreationTimestamp(),
      }}
      searchFilters={[
        (request) => request.getSearchFields(),
        (request) => request.getSignerName(),
        (request) => request.getUsername() ?? "",
        (request) => formatStates(request),
      ]}
      renderHeaderTitle="Certificate Signing Requests"
      renderTableHeader={[
        { title: "Name", className: styles.name, sortBy: columnId.name, id: columnId.name },
        { title: "Signer", className: styles.signer, sortBy: columnId.signer, id: columnId.signer },
        { title: "Requestor", className: styles.requestor, sortBy: columnId.requestor, id: columnId.requestor },
        {
          title: "Requested Duration",
          className: styles.requestedDuration,
          sortBy: columnId.requestedDuration,
          id: columnId.requestedDuration,
        },
        { title: "State", className: styles.state, sortBy: columnId.state, id: columnId.state },
        { title: "Age", className: styles.age, sortBy: columnId.age, id: columnId.age },
      ]}
      renderTableContents={(request) => [
        <WithTooltip>{request.getName()}</WithTooltip>,
        <WithTooltip>{request.getSignerName()}</WithTooltip>,
        <WithTooltip>{request.getUsername()}</WithTooltip>,
        formatRequestedDuration(request),
        { title: <WithTooltip>{formatStates(request)}</WithTooltip>, className: getStatesClassName(request) },
        <KubeObjectAge key="age" object={request} />,
      ]}
    />
  </SiblingsInTabLayout>
));

export const CertificateSigningRequests = withInjectables<Dependencies>(NonInjectedCertificateSigningRequests, {
  getProps: (di, props) => ({
    ...props,
    store: di.inject(certificateSigningRequestStoreInjectable),
  }),
});
