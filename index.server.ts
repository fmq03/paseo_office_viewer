import { realpath } from "node:fs/promises";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { cardKind, preferences } from "./shared/turn.ts";
import { scan, changes, type Snapshot } from "./server/documents.ts";

type Start = { root: string; before: Snapshot };
type Turn = {
  id: string | null;
  workspaceId: string;
  started: number;
  controller: AbortController;
  baseline: Promise<Start | null>;
};

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(preferences);
  const turns = new Map<string, Turn>();
  function forget(id: string) {
    turns.get(id)?.controller.abort();
    turns.delete(id);
  }
  function clear() {
    for (const id of turns.keys()) forget(id);
  }
  async function enabled() {
    const state = await settings.read();
    return state.status === "ready" && state.values.cards;
  }
  const dispose = [
    settings.subscribe(state => { if (state.status !== "ready" || !state.values.cards) clear(); }),
    server.addHook("agent.turn.before", async ({agent, turnId}, {paseo}) => {
      if (agent.background || !agent.workspaceId) return;
      const started = Date.now(), workspaceId = agent.workspaceId;
      forget(agent.id);
      const controller = new AbortController();
      const { signal } = controller;
      // Register immediately. Very short turns can finish before root lookup.
      const baseline = (async () => {
        if (!await enabled() || signal.aborted) return null;
        const workspace = await paseo.workspaces.ref(workspaceId).refresh();
        const directory = workspace?.workspaceDirectory || workspace?.projectRootPath;
        if (!directory || signal.aborted) return null;
        const root = await realpath(directory);
        return {root, before: await scan(root, signal)};
      })().catch(() => null);
      turns.set(agent.id, { id: turnId, workspaceId, started, controller, baseline });
    }),
    server.addHook("agent.turn.after", async ({agent, turnId, outcome}, {paseo, signal}) => {
      const turn = turns.get(agent.id);
      if (!turn || turn.workspaceId !== agent.workspaceId ||
          (turn.id && turnId && turn.id !== turnId)) return;
      turns.delete(agent.id);
      const ended = Date.now();
      const start = await turn.baseline;
      if (!start || signal.aborted || turn.controller.signal.aborted || !await enabled()) return;
      const after = await scan(start.root, signal);
      const delta = changes(start.before, after, turn.started, ended);
      if (signal.aborted || !delta.files.length) return;
      await paseo.agents.ref(agent.id).timeline.append({
        type: "plugin", id: cardKind + ":" + (turnId ?? turn.id ?? turn.started),
        kind: cardKind, version: 1,
        data: {workspaceId: turn.workspaceId, outcome: outcome.kind, ...delta},
      });
    }),
    server.addHook("agent.close.after", async ({agent}) => forget(agent.id)),
    server.addHook("agent.archive.after", async ({agent}) => forget(agent.id)),
  ];
  return () => {
    clear();
    for (const stop of dispose) stop();
  };
}
