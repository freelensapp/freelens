/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { sendMessageToChannelInjectionToken } from "@freelensapp/messaging";
import { beforeEach, describe, expect, it, vi } from "vitest";
import directoryForUserDataInjectable from "../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import homeDirectoryPathInjectable from "../../../common/os/home-directory-path.injectable";
import fsInjectable from "../../../main/fs/fs.injectable";
import writeFileInjectable from "../../../main/fs/write-file.injectable";
import { getDiForUnitTesting } from "../../../main/getDiForUnitTesting";
import { userResourceTemplatesUpdateChannel } from "../common/channels";
import initialUserResourceTemplatesListenerInjectable from "./handle-initial.injectable";
import watchUserResourceTemplatesFolderInjectable from "./watch-user-templates-folder.injectable";

import type { DiContainer } from "@ogre-tools/injectable";
import type { Mock } from "vitest";

import type { UserTemplatesFolderHandlers, WatchUserTemplatesFolder } from "./watch-user-templates-folder.injectable";

const folder = "/some-user-data/templates";

describe("user resource templates in the main process", () => {
  let di: DiContainer;
  let watchFolder: Mock<WatchUserTemplatesFolder>;
  let sendMessageToChannel: ReturnType<typeof vi.fn>;
  let handlers: UserTemplatesFolderHandlers;

  const requestInitial = () => di.inject(initialUserResourceTemplatesListenerInjectable).handler();
  const writeFile = (filePath: string, content: string) => di.inject(writeFileInjectable)(filePath, content);

  /**
   * Reports a file to the handlers as the watcher would, and waits for the file to be read.
   */
  const addOrChange = async (filePath: string) => {
    handlers.onAddOrChange(filePath);
    await vi.waitFor(() => expect(sendMessageToChannel).toHaveBeenCalled());
  };
  const lastSent = () => sendMessageToChannel.mock.lastCall?.[1];

  beforeEach(() => {
    di = getDiForUnitTesting();
    di.override(homeDirectoryPathInjectable, () => "/some-home");
    di.override(directoryForUserDataInjectable, () => "/some-user-data");

    watchFolder = vi.fn<WatchUserTemplatesFolder>((given) => {
      handlers = given;
    });
    di.override(watchUserResourceTemplatesFolderInjectable, () => watchFolder);

    sendMessageToChannel = vi.fn();
    di.override(sendMessageToChannelInjectionToken, () => sendMessageToChannel as never);
  });

  it("does not watch the folder before a frame asks for the templates", () => {
    di.inject(initialUserResourceTemplatesListenerInjectable);

    expect(watchFolder).not.toHaveBeenCalled();
  });

  it("starts watching the folder when a frame asks for the templates, and answers with none yet", async () => {
    expect(requestInitial()).toEqual([]);
    await vi.waitFor(() => expect(watchFolder).toHaveBeenCalledTimes(1));
  });

  it("watches the folder once whichever frames ask", async () => {
    requestInitial();
    requestInitial();
    await vi.waitFor(() => expect(watchFolder).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(watchFolder).toHaveBeenCalledTimes(1);
  });

  it("copies the templates of ~/.freelens/templates before watching the folder", async () => {
    let copiedWhenWatched: boolean | undefined;

    await writeFile("/some-home/.freelens/templates/team/pod.yaml", "kind: Pod\n");
    watchFolder.mockImplementation(() => {
      copiedWhenWatched = di.inject(fsInjectable).pathExistsSync(`${folder}/team/pod.yaml`);
    });

    requestInitial();

    await vi.waitFor(() => expect(watchFolder).toHaveBeenCalledTimes(1));
    expect(copiedWhenWatched).toBe(true);
  });

  describe("when watching", () => {
    beforeEach(async () => {
      requestInitial();
      await vi.waitFor(() => expect(watchFolder).toHaveBeenCalled());
    });

    it("sends a template added directly in the folder as ungrouped, labelled with its name", async () => {
      await writeFile(`${folder}/deployment.yaml`, "kind: Deployment\n");
      await addOrChange(`${folder}/deployment.yaml`);

      expect(sendMessageToChannel).toHaveBeenCalledWith(userResourceTemplatesUpdateChannel, [
        { label: "ungrouped", options: [{ label: "deployment", value: "kind: Deployment\n" }] },
      ]);
    });

    it("groups the templates of a subfolder under its relative path", async () => {
      await writeFile(`${folder}/team/apps/service.yml`, "kind: Service\n");
      await addOrChange(`${folder}/team/apps/service.yml`);

      expect(lastSent()).toEqual([{ label: "team/apps", options: [{ label: "service", value: "kind: Service\n" }] }]);
    });

    it("accepts JSON, and answers later requests with what it has read", async () => {
      await writeFile(`${folder}/config-map.json`, '{"kind":"ConfigMap"}');
      await addOrChange(`${folder}/config-map.json`);

      expect(requestInitial()).toEqual([
        { label: "ungrouped", options: [{ label: "config-map", value: '{"kind":"ConfigMap"}' }] },
      ]);
    });

    it("ignores a file that is neither YAML nor JSON", async () => {
      await writeFile(`${folder}/notes.txt`, "not a template");
      handlers.onAddOrChange(`${folder}/notes.txt`);
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(sendMessageToChannel).not.toHaveBeenCalled();
      expect(requestInitial()).toEqual([]);
    });

    it("ignores a file that disappeared before it was read", async () => {
      handlers.onAddOrChange(`${folder}/gone.yaml`);
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(sendMessageToChannel).not.toHaveBeenCalled();
    });

    it("sends a changed template with its new contents", async () => {
      await writeFile(`${folder}/pod.yaml`, "kind: Pod\n");
      await addOrChange(`${folder}/pod.yaml`);
      sendMessageToChannel.mockClear();

      await writeFile(`${folder}/pod.yaml`, "kind: Pod\nmetadata: {}\n");
      await addOrChange(`${folder}/pod.yaml`);

      expect(lastSent()).toEqual([
        { label: "ungrouped", options: [{ label: "pod", value: "kind: Pod\nmetadata: {}\n" }] },
      ]);
    });

    it("sends the templates without a removed one", async () => {
      await writeFile(`${folder}/pod.yaml`, "kind: Pod\n");
      await addOrChange(`${folder}/pod.yaml`);

      handlers.onUnlink(`${folder}/pod.yaml`);

      expect(lastSent()).toEqual([]);
      expect(requestInitial()).toEqual([]);
    });
  });
});
