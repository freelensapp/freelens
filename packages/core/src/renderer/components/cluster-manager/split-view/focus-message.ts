/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

/**
 * Posted by a cluster frame to the root frame on pointer down, so the root frame
 * can make that frame the focused split pane. Carries no data: the sender is
 * identified by the message source.
 */
export const clusterFrameFocusMessage = "freelens:cluster-frame-focus";
