/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

/**
 * Describes a gRPC health check of a probe.
 */
export interface GrpcAction {
  /**
   * Port number of the gRPC service.
   *
   * @minimum 1
   * @maximum 65535
   */
  port: number;

  /**
   * Name of the service to place in the gRPC HealthCheckRequest. When empty, the default behavior
   * of gRPC is used.
   *
   * More info: https://github.com/grpc/grpc/blob/master/doc/health-checking.md
   */
  service?: string | null;

  /**
   * Whether the probe connects with TLS, without verifying the certificate of the server, or in
   * plain text. Requires the `GRPCContainerProbeTLS` feature gate.
   *
   * @default "Plaintext"
   */
  mode?: "TLS" | "Plaintext";
}
