/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import net from "node:net";

/**
 * Listen on a Unix domain socket at `socketPath`, which makes a socket file
 * there. Rejects with the error that keeps it from listening, as a sandbox
 * that forbids such sockets, or a path longer than the platform allows for
 * one, does.
 */
export const listenOnUnixSocket = (socketPath: string) =>
  new Promise<net.Server>((resolve, reject) => {
    const server = net.createServer();

    server.once("error", reject);
    server.listen(socketPath, () => {
      server.off("error", reject);
      resolve(server);
    });
  });
