/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

/**
 * The signals a faulting instruction raises synchronously: a fatal check of V8
 * or Chromium, a bad memory access, an illegal instruction.
 *
 * A JavaScript listener for one of them makes libuv install a handler that
 * only records the signal for the event loop and returns. The instruction
 * that raised the signal then runs again, raises it again, and the process
 * spins at 100% CPU without ever getting back to the loop. Without a listener
 * the signal takes its default action and the process crashes visibly.
 *
 * `SIGABRT` is not among them: `abort()` restores the default action and
 * raises it again after a handler returns.
 */
export const faultSignals = ["SIGTRAP", "SIGILL", "SIGSEGV", "SIGBUS", "SIGFPE", "SIGSYS"] as const;

type Listener = (...args: never[]) => unknown;

/**
 * The part of Node's `process` the guard uses. The renderer program has no
 * Node types, so the guard declares what it needs instead.
 */
export interface SignalEventTarget {
  on(event: "newListener", listener: (event: string | symbol, listener: Listener) => void): unknown;
  removeListener(event: string | symbol, listener: Listener): unknown;
  listeners(event: string | symbol): Listener[];
  nextTick(callback: () => void): void;
}

const isFaultSignal = (event: string | symbol): boolean =>
  typeof event === "string" && (faultSignals as readonly string[]).includes(event);

const processOfThisContext = () => (globalThis as { process?: SignalEventTarget }).process;

/**
 * Keeps `target` without listeners for the fault signals: removes the ones it
 * has, and every one added later, one tick after it is added. Listeners for
 * other signals stay.
 *
 * A library that cleans up on exit, such as `signal-exit` or `when-exit`,
 * listens to these signals too, and treats a trap as an exit request, which
 * it is not.
 *
 * On Windows these signals are not delivered, and removing the listeners
 * changes nothing. Returns a function that uninstalls the guard.
 */
export function installFaultSignalGuard(target = processOfThisContext()): () => void {
  if (typeof target?.on !== "function") {
    return () => {};
  }

  const onNewListener = (event: string | symbol, listener: Listener) => {
    if (isFaultSignal(event)) {
      // `newListener` is emitted before the listener is added.
      target.nextTick(() => target.removeListener(event, listener));
    }
  };

  target.on("newListener", onNewListener);

  for (const signal of faultSignals) {
    for (const listener of target.listeners(signal)) {
      target.removeListener(signal, listener);
    }
  }

  return () => {
    target.removeListener("newListener", onNewListener);
  };
}
