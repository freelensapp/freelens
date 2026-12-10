# @freelensapp/logger

This package contains stuff related to creating Lens-applications.

## Usage

```sh
npm install @freelensapp/logger
```

```typescript
import { loggerFeature } from "@freelensapp/logger";
import type { Logger } from "@freelensapp/logger";
import { loggerInjectionToken } from "@freelensapp/logger";
import { logBackendInjectionToken } from "@freelensapp/logger";
import { prefixedLoggerInjectable } from "@freelensapp/logger";
```

## Backend

The log functions write to a backend, registered under
`logBackendInjectionToken`. The package registers none: each process
registers exactly one. The backend answers whether a level is written at all,
and the log functions skip a message below it, so that its data is never
formatted.

## Extendability
