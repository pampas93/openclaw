import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { handlePassiveTaskMessage, loadPassiveTaskState } from "./passive-task-router.js";

describe("passive task router", () => {
  let workspaceDir: string;

  beforeEach(async () => {
    workspaceDir = await mkdtemp(join(tmpdir(), "openclaw-passive-tasks-"));
  });

  afterEach(async () => {
    await rm(workspaceDir, { recursive: true, force: true });
  });

  it("creates a new passive task from an add message", async () => {
    const result = await handlePassiveTaskMessage({
      text: "Add this to parenting research: include sleep training.",
      senderId: "alice",
      sessionKey: "whatsapp:alice",
      workspaceDir,
    });

    expect(result).toMatchObject({
      handled: true,
      replyText: "Added to passive task: Parenting research.",
    });

    const state = await loadPassiveTaskState({ workspaceDir });
    expect(state.tasks).toHaveLength(1);
    expect(state.tasks[0]).toMatchObject({
      title: "Parenting research",
      status: "passive",
      bucket: "personal",
      risk: "low",
    });
    expect(state.tasks[0]?.notes[0]?.text).toBe("include sleep training.");
  });

  it("appends a note to an existing passive task", async () => {
    await handlePassiveTaskMessage({
      text: "Add this to parenting research: include sleep training.",
      senderId: "alice",
      sessionKey: "whatsapp:alice",
      workspaceDir,
    });

    await handlePassiveTaskMessage({
      text: "Add this to parenting research: compare gradual methods.",
      senderId: "alice",
      sessionKey: "whatsapp:alice",
      workspaceDir,
    });

    const state = await loadPassiveTaskState({ workspaceDir });
    expect(state.tasks).toHaveLength(1);
    expect(state.tasks[0]?.notes.map((note) => note.text)).toEqual([
      "include sleep training.",
      "compare gradual methods.",
    ]);
  });

  it("lists passive tasks", async () => {
    await handlePassiveTaskMessage({
      text: "Add this to parenting research: include sleep training.",
      senderId: "alice",
      sessionKey: "whatsapp:alice",
      workspaceDir,
    });

    const result = await handlePassiveTaskMessage({
      text: "Show my passive tasks.",
      senderId: "alice",
      sessionKey: "whatsapp:alice",
      workspaceDir,
    });

    expect(result.handled).toBe(true);
    if (result.handled) {
      expect(result.replyText).toContain("Passive tasks:");
      expect(result.replyText).toContain("Parenting research");
      expect(result.replyText).toContain("1 note");
    }
  });

  it("resolves schedule it to the last referenced task", async () => {
    await handlePassiveTaskMessage({
      text: "Add this to parenting research: include sleep training.",
      senderId: "alice",
      sessionKey: "whatsapp:alice",
      workspaceDir,
    });

    const result = await handlePassiveTaskMessage({
      text: "Schedule it for 9 PM.",
      senderId: "alice",
      sessionKey: "whatsapp:alice",
      workspaceDir,
    });

    expect(result).toMatchObject({
      handled: true,
      replyText: "Scheduled passive task: Parenting research for 9 PM.",
    });

    const state = await loadPassiveTaskState({ workspaceDir });
    expect(state.tasks[0]?.scheduledFor).toBe("9 PM");
  });

  it("generates a Markdown report from notes", async () => {
    await handlePassiveTaskMessage({
      text: "Add this to parenting research: include sleep training.",
      senderId: "alice",
      sessionKey: "whatsapp:alice",
      workspaceDir,
    });

    const result = await handlePassiveTaskMessage({
      text: "Run parenting research now.",
      senderId: "alice",
      sessionKey: "whatsapp:alice",
      workspaceDir,
    });

    expect(result.handled).toBe(true);
    if (result.handled) {
      expect(result.replyText).toContain("Ran passive task: Parenting research.");
      expect(result.replyText).toContain("Report:");
      expect(result.reportPath).toMatch(/parenting-research.*\.md$/);
    }
  });

  it("stores execution time for explicit schedule requests", async () => {
    await handlePassiveTaskMessage({
      text: "Add this to parenting research: include sleep training.",
      senderId: "alice",
      sessionKey: "whatsapp:alice",
      workspaceDir,
    });

    await handlePassiveTaskMessage({
      text: "Schedule parenting research for tomorrow at 9 PM.",
      senderId: "alice",
      sessionKey: "whatsapp:alice",
      workspaceDir,
    });

    const state = await loadPassiveTaskState({ workspaceDir });
    expect(state.tasks[0]?.scheduledFor).toBe("tomorrow at 9 PM");
  });

  it("passes through non-passive active messages unchanged", async () => {
    const result = await handlePassiveTaskMessage({
      text: "Please reply to Maya now.",
      senderId: "alice",
      sessionKey: "whatsapp:alice",
      workspaceDir,
    });

    expect(result).toEqual({ handled: false });
  });
});
