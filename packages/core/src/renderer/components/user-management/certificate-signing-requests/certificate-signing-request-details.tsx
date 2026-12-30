/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { observer } from "mobx-react";
import { SecretCertificates } from "../../../../features/secret-certificates/renderer/secret-certificates";
import { Badge } from "../../badge";
import { DrawerItem, DrawerTitle } from "../../drawer";
import { KubeObjectConditionsDrawer } from "../../kube-object-conditions";
import styles from "./certificate-signing-request-details.module.scss";
import { formatRequestedDuration, formatStates, getStatesClassName } from "./certificate-signing-request-states";
import { parseCertificateRequest } from "./parse-certificate-request";

import type { CertificateSigningRequest } from "@freelensapp/kube-object";

import type { KubeObjectDetailsProps } from "../../kube-object-details";
import type { CertificateRequestInfo } from "./parse-certificate-request";

export interface CertificateSigningRequestDetailsProps extends KubeObjectDetailsProps<CertificateSigningRequest> {}

/**
 * The key the issued certificate is shown under, as the field it comes from.
 */
const issuedCertificateKey = "status.certificate";

function Badges({ labels }: { labels: string[] }) {
  return (
    <>
      {labels.map((label) => (
        <Badge key={label} label={label} />
      ))}
    </>
  );
}

function RequestorDetails({ certificateSigningRequest }: { certificateSigningRequest: CertificateSigningRequest }) {
  const username = certificateSigningRequest.getUsername();
  const uid = certificateSigningRequest.getUid();
  const groups = certificateSigningRequest.getGroups();
  const extra = Object.entries(certificateSigningRequest.getExtra());

  if (!username && !uid && groups.length === 0 && extra.length === 0) {
    return null;
  }

  return (
    <>
      <DrawerTitle>Requestor</DrawerTitle>
      <DrawerItem name="Username" hidden={!username}>
        {username}
      </DrawerItem>
      <DrawerItem name="UID" hidden={!uid}>
        {uid}
      </DrawerItem>
      <DrawerItem name="Groups" hidden={groups.length === 0} labelsOnly>
        <Badges labels={groups} />
      </DrawerItem>
      {extra.map(([key, values]) => (
        <DrawerItem key={key} name={key} labelsOnly>
          <Badges labels={values ?? []} />
        </DrawerItem>
      ))}
    </>
  );
}

function RequestDetails({ request }: { request: CertificateRequestInfo | undefined }) {
  if (!request) {
    return (
      <>
        <DrawerTitle>Request</DrawerTitle>
        <DrawerItem name="Request">The request could not be read as a PEM encoded PKCS#10 request</DrawerItem>
      </>
    );
  }

  const { subject, commonName, organizations, dnsNames, ipAddresses, emailAddresses, uris, publicKey } = request;
  // The subject is shown as a whole only when it says more than its common
  // name and organizations.
  const hasOtherSubjectAttributes = subject.some(
    (attribute) => !attribute.startsWith("CN=") && !attribute.startsWith("O="),
  );

  return (
    <>
      <DrawerTitle>Request</DrawerTitle>
      <DrawerItem name="Common Name" hidden={!commonName}>
        {commonName}
      </DrawerItem>
      <DrawerItem name="Organization" hidden={organizations.length === 0}>
        {organizations.join(", ")}
      </DrawerItem>
      <DrawerItem name="Subject" hidden={!hasOtherSubjectAttributes}>
        {subject.join(", ")}
      </DrawerItem>
      <DrawerItem name="DNS Names" hidden={dnsNames.length === 0}>
        {dnsNames.join(", ")}
      </DrawerItem>
      <DrawerItem name="IP Addresses" hidden={ipAddresses.length === 0}>
        {ipAddresses.join(", ")}
      </DrawerItem>
      <DrawerItem name="Email Addresses" hidden={emailAddresses.length === 0}>
        {emailAddresses.join(", ")}
      </DrawerItem>
      <DrawerItem name="URIs" hidden={uris.length === 0}>
        {uris.join(", ")}
      </DrawerItem>
      <DrawerItem name="Public Key" hidden={!publicKey}>
        {publicKey}
      </DrawerItem>
    </>
  );
}

export const CertificateSigningRequestDetails = observer(
  ({ object: certificateSigningRequest }: CertificateSigningRequestDetailsProps) => {
    if (!certificateSigningRequest) {
      return null;
    }

    const usages = certificateSigningRequest.getUsages();
    const requestedDuration = formatRequestedDuration(certificateSigningRequest);
    const certificate = certificateSigningRequest.getCertificate();

    return (
      <div className={styles.details}>
        <DrawerItem name="Signer">{certificateSigningRequest.getSignerName()}</DrawerItem>
        <DrawerItem name="Requested Duration" hidden={!requestedDuration}>
          {requestedDuration}
        </DrawerItem>
        <DrawerItem name="Usages" hidden={usages.length === 0} labelsOnly>
          <Badges labels={usages} />
        </DrawerItem>
        <DrawerItem name="State">
          <span className={getStatesClassName(certificateSigningRequest)}>
            {formatStates(certificateSigningRequest)}
          </span>
        </DrawerItem>
        <KubeObjectConditionsDrawer object={certificateSigningRequest} />

        <RequestorDetails certificateSigningRequest={certificateSigningRequest} />
        <RequestDetails request={parseCertificateRequest(certificateSigningRequest.getRequest())} />

        {certificate && <SecretCertificates data={{ [issuedCertificateKey]: certificate }} />}
      </div>
    );
  },
);
