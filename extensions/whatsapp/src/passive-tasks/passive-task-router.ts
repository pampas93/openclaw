import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export type PassiveTaskStatus = "passive" | "scheduled" | "running" | "completed";
export type Bucket = "personal" | "work-related" | "antiz" | "personal-projects";
export type Risk = "low" | "medium" | "high" | "sensitive";

export type PassiveTaskNote = {
  id: string;
  text: string;
  createdAt: string;
  senderId?: string;
  sessionKey?: string;
};

export type PassiveTask = {
  id: string;
  title: string;
  status: PassiveTaskStatus;
  bucket: Bucket;
  risk: Risk;
  notes: PassiveTaskNote[];
  createdAt: string;
  updatedAt: string;
  scheduledFor?: string;
};

export type PassiveTaskState = {
  version: 1;
  tasks: PassiveTask[];
  lastReferencedTaskBySession: Record<string, string>;
};

export type PassiveTaskMessageResult =
  | {
      handled: true;
      replyText: string;
      reportPath?: string;
    }
  | {
      handled: false;
    };

type ParsedPassiveTaskCommand =
  | { kind: "add"; title: string; note: string }
  | { kind: "show" }
  | { kind: "run"; title: string }
  | { kind: "schedule"; title: string; time: string }
  | { kind: "scheduleLast"; time: string };

const EMPTY_STATE: PassiveTaskState = {
  version: 1,
  tasks: [],
  lastReferencedTaskBySession: {},
};

function defaultWorkspaceDir(): string {
  return join(homedir(), ".openclaw", "workspace");
}

function passiveTaskRoot(workspaceDir = defaultWorkspaceDir()): string {
  return join(workspaceDir, "passive-tasks");
}

function passiveTaskStatePath(workspaceDir?: string): string {
  return join(passiveTaskRoot(workspaceDir), "tasks.json");
}

function reportsDir(workspaceDir?: string): string {
  return join(passiveTaskRoot(workspaceDir), "reports");
}

function cleanTerminalPeriod(value: string): string {
  return value
    .trim()
    .replace(/[.。]+$/u, "")
    .trim();
}

function normalizeTitle(value: string): string {
  const cleaned = cleanTerminalPeriod(value).replace(/\s+/gu, " ").trim();
  return cleaned
    .split(" ")
    .map((part, index) => {
      if (!part) {
        return part;
      }
      const lower = part.toLocaleLowerCase("en-US");
      return index === 0 ? `${lower.charAt(0).toLocaleUpperCase("en-US")}${lower.slice(1)}` : lower;
    })
    .join(" ");
}

function normalizeLookup(value: string): string {
  return normalizeTitle(value).toLocaleLowerCase("en-US");
}

function slugify(value: string): string {
  return value
    .toLocaleLowerCase("en-US")
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "");
}

function sessionReferenceKey(params: { senderId?: string; sessionKey?: string }): string {
  return params.sessionKey?.trim() || params.senderId?.trim() || "default";
}

function makeId(prefix: string, value: string, now: string): string {
  return `${prefix}-${slugify(value) || "item"}-${Date.parse(now).toString(36)}`;
}

function classifyBucket(title: string, note = ""): Bucket {
  const text = `${title} ${note}`.toLocaleLowerCase("en-US");
  if (/\b(work|client|meeting|office|project at work)\b/u.test(text)) {
    return "work-related";
  }
  if (/\b(antiz)\b/u.test(text)) {
    return "antiz";
  }
  if (/\b(side project|personal project|app|startup)\b/u.test(text)) {
    return "personal-projects";
  }
  return "personal";
}

function classifyRisk(text: string): Risk {
  if (
    /\b(tax|bank|banking|insurance|immigration|medical|payment|purchase|form|logged-in)\b/iu.test(
      text,
    )
  ) {
    return "sensitive";
  }
  if (/\b(delete|send|submit|file|transfer|credential|password)\b/iu.test(text)) {
    return "high";
  }
  return "low";
}

function parsePassiveTaskCommand(text: string): ParsedPassiveTaskCommand | null {
  const trimmed = text.trim();
  const addMatch = /^add\s+this\s+to\s+(.+?)\s*:\s*(.+)$/iu.exec(trimmed);
  if (addMatch?.[1] && addMatch[2]) {
    return {
      kind: "add",
      title: normalizeTitle(addMatch[1]),
      note: addMatch[2].trim(),
    };
  }

  if (/^show\s+(?:my\s+)?passive\s+tasks[.!?]?$/iu.test(trimmed)) {
    return { kind: "show" };
  }

  const runMatch = /^run\s+(.+?)\s+now[.!?]?$/iu.exec(trimmed);
  if (runMatch?.[1]) {
    return { kind: "run", title: normalizeTitle(runMatch[1]) };
  }

  const scheduleItMatch = /^schedule\s+it\s+for\s+(.+?)\s*[.!?]?$/iu.exec(trimmed);
  if (scheduleItMatch?.[1]) {
    return { kind: "scheduleLast", time: cleanTerminalPeriod(scheduleItMatch[1]) };
  }

  const scheduleMatch = /^schedule\s+(.+?)\s+for\s+(.+?)\s*[.!?]?$/iu.exec(trimmed);
  if (scheduleMatch?.[1] && scheduleMatch[2]) {
    return {
      kind: "schedule",
      title: normalizeTitle(scheduleMatch[1]),
      time: cleanTerminalPeriod(scheduleMatch[2]),
    };
  }

  return null;
}

export async function loadPassiveTaskState(
  params: {
    workspaceDir?: string;
  } = {},
): Promise<PassiveTaskState> {
  try {
    const raw = await readFile(passiveTaskStatePath(params.workspaceDir), "utf8");
    const parsed = JSON.parse(raw) as Partial<PassiveTaskState>;
    return {
      version: 1,
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
      lastReferencedTaskBySession:
        parsed.lastReferencedTaskBySession && typeof parsed.lastReferencedTaskBySession === "object"
          ? parsed.lastReferencedTaskBySession
          : {},
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { ...EMPTY_STATE, tasks: [], lastReferencedTaskBySession: {} };
    }
    throw error;
  }
}

async function savePassiveTaskState(params: {
  workspaceDir?: string;
  state: PassiveTaskState;
}): Promise<void> {
  const path = passiveTaskStatePath(params.workspaceDir);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(params.state, null, 2)}\n`, "utf8");
}

function findTask(state: PassiveTaskState, title: string): PassiveTask | undefined {
  const lookup = normalizeLookup(title);
  return state.tasks.find((task) => normalizeLookup(task.title) === lookup);
}

function rememberTaskReference(
  state: PassiveTaskState,
  params: { taskId: string; senderId?: string; sessionKey?: string },
): void {
  state.lastReferencedTaskBySession[sessionReferenceKey(params)] = params.taskId;
}

function formatTaskList(tasks: PassiveTask[]): string {
  if (tasks.length === 0) {
    return "No passive tasks yet.";
  }
  return [
    "Passive tasks:",
    ...tasks.map((task) => {
      const noteLabel = task.notes.length === 1 ? "1 note" : `${task.notes.length} notes`;
      const schedule = task.scheduledFor ? `, scheduled for ${task.scheduledFor}` : "";
      return `- ${task.title} (${noteLabel}, ${task.bucket}, ${task.risk}${schedule})`;
    }),
  ].join("\n");
}

async function writeReport(params: {
  workspaceDir?: string;
  task: PassiveTask;
  now: string;
}): Promise<string> {
  const dir = reportsDir(params.workspaceDir);
  await mkdir(dir, { recursive: true });
  const fileName = `${slugify(params.task.title)}-${Date.parse(params.now).toString(36)}.md`;
  const path = join(dir, fileName);
  const body = [
    `# ${params.task.title}`,
    "",
    `Generated: ${params.now}`,
    `Bucket: ${params.task.bucket}`,
    `Risk: ${params.task.risk}`,
    "",
    "## Notes",
    "",
    ...params.task.notes.map((note) => `- ${note.text}`),
    "",
    "## Research Extension Point",
    "",
    "Future report runs can add OpenClaw built-in browser, web_search, or web_fetch research here.",
    "",
  ].join("\n");
  await writeFile(path, body, "utf8");
  return path;
}

export async function handlePassiveTaskMessage(params: {
  text: string;
  senderId?: string;
  sessionKey?: string;
  workspaceDir?: string;
  now?: Date;
}): Promise<PassiveTaskMessageResult> {
  const command = parsePassiveTaskCommand(params.text);
  if (!command) {
    return { handled: false };
  }

  const now = (params.now ?? new Date()).toISOString();
  const state = await loadPassiveTaskState({ workspaceDir: params.workspaceDir });

  if (command.kind === "show") {
    return { handled: true, replyText: formatTaskList(state.tasks) };
  }

  if (command.kind === "add") {
    const existing = findTask(state, command.title);
    const risk = classifyRisk(`${command.title} ${command.note}`);
    const task =
      existing ??
      ({
        id: makeId("task", command.title, now),
        title: command.title,
        status: "passive",
        bucket: classifyBucket(command.title, command.note),
        risk,
        notes: [],
        createdAt: now,
        updatedAt: now,
      } satisfies PassiveTask);
    task.risk = task.risk === "sensitive" || risk === "sensitive" ? "sensitive" : task.risk;
    task.notes.push({
      id: makeId("note", command.note, now),
      text: command.note,
      createdAt: now,
      senderId: params.senderId,
      sessionKey: params.sessionKey,
    });
    task.updatedAt = now;
    if (!existing) {
      state.tasks.push(task);
    }
    rememberTaskReference(state, { taskId: task.id, ...params });
    await savePassiveTaskState({ workspaceDir: params.workspaceDir, state });
    return { handled: true, replyText: `Added to passive task: ${task.title}.` };
  }

  const task =
    command.kind === "scheduleLast"
      ? state.tasks.find(
          (item) =>
            item.id ===
            state.lastReferencedTaskBySession[
              sessionReferenceKey({ senderId: params.senderId, sessionKey: params.sessionKey })
            ],
        )
      : findTask(state, command.title);

  if (!task) {
    return { handled: true, replyText: "I could not find that passive task." };
  }

  rememberTaskReference(state, { taskId: task.id, ...params });

  if (command.kind === "run") {
    const reportPath = await writeReport({ workspaceDir: params.workspaceDir, task, now });
    task.status = "completed";
    task.updatedAt = now;
    await savePassiveTaskState({ workspaceDir: params.workspaceDir, state });
    return {
      handled: true,
      replyText: `Ran passive task: ${task.title}.\nReport: ${reportPath}\nSummary: ${task.notes.length} note${task.notes.length === 1 ? "" : "s"} included.`,
      reportPath,
    };
  }

  const scheduledFor = command.time;
  task.status = "scheduled";
  task.scheduledFor = scheduledFor;
  task.updatedAt = now;
  await savePassiveTaskState({ workspaceDir: params.workspaceDir, state });
  return {
    handled: true,
    replyText: `Scheduled passive task: ${task.title} for ${scheduledFor}.`,
  };
}
