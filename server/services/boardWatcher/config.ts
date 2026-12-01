import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  AUTOMATION_RULES,
  DEFAULT_TEST_PLAN_HEADINGS,
  type AutomationRule,
  type AutomationRules,
} from "../../../shared/boardWatcher.js";
import { REPO_ROOT } from "../../utils/repoRoot.js";
import type { NetworkRequirements } from "./network.js";

/**
 * Board watcher settings. The board's own ids (account, status ids per column) live in the
 * gitignored `boardWatcher.json` at the repo root, never in the code; the limits default to the
 * values below.
 */

export type BusinessHours = {
  /** IANA zone, e.g. "America/Sao_Paulo". */
  timezone: string;
  /** 0 = Sunday … 6 = Saturday. */
  days: number[];
  /** "HH:MM", start inclusive, end exclusive. */
  start: string;
  end: string;
};

export type BoardWatcherLimits = {
  /** Minutes between two looks at the board in business hours. */
  lookIntervalMinutes: number;
  maxCommentsPerPr: number;
  /** Past this the watcher pauses itself: that many approvals in a day means something's off. */
  maxApprovesPerDay: number;
  maxClaimedTests: number;
  maxClaimsPerDay: number;
  /** My tasks the watcher queued that can be in development at once (ticket still in To Do or
   *  In Progress); the next To Do one is only queued when a slot frees. */
  maxDevTasks: number;
  /** Business minutes a ticket sits in Wait Test before the watcher takes it, so people go first. */
  waitTestGraceMinutes: number;
  /** Out of 5, see `descriptionGate.ts`. */
  descriptionMinScore: number;
  /** A preview build this young without any status yet is taken as not started. */
  buildStartGraceMinutes: number;
  /** The evening digest goes out this long before business hours end. */
  digestBeforeEndMinutes: number;
  /** The same failure is alerted at most this often. */
  errorAlertEveryMinutes: number;
  /** The same task's "waiting for you" isn't repeated within this window (statuses can flap). */
  waitingNoticeEveryMinutes: number;
  /** "Tests waiting for the network" goes out at most this often. */
  networkNoticeEveryMinutes: number;
};

export type BoardWatcherConfig = BoardWatcherLimits & {
  /** Off unless true. */
  enabled?: boolean;
  /** The user's account id on the board and the code host. */
  me: string;
  /** Status ids making up each board column. With `codeReview`, PRs are only reviewed once
   *  their ticket is there. */
  columns: {
    todo: string[];
    waitTest: string[];
    testing: string[];
    codeReview?: string[];
    inProgress?: string[];
    /** After the test, until the PR merges at the deploy (Validation, Ready for Deployment). */
    deploying?: string[];
  };
  /** Where a claimed test is moved to ("" = no Testing column: tests aren't claimed). */
  testingStatusId: string;
  /** Where the user's started task is moved to, one at a time (`decideProgress`). */
  inProgressStatusId?: string;
  /** What holds each automation back (`AUTOMATION_RULES`), each on unless false. */
  rules?: Partial<AutomationRules>;
  /** Headings that start a test plan in a comment; `DEFAULT_TEST_PLAN_HEADINGS` without it. */
  testPlanHeadings?: string[];
  /** Visible actions (comment, approve, claim) only happen inside these, unless a
   *  `*BusinessHoursOnly` rule is off. */
  businessHours: BusinessHours;
  /** Where the board lives. Only the active sprint's issues are considered; `scopeJql` narrows
   *  searches to the team's issues. */
  jira?: { site: string; boardId?: number; scopeJql: string; boardUrl?: string };
  /** The repos come from the active sprint's PRs (`sprintRepos.ts`); `localRepos` pins a repo's
   *  local clone when it isn't found in the workspace folders by its name. */
  bitbucket?: { workspace: string; localRepos?: Record<string, string> };
  /** Automation switches (all on unless false), each done for real when on: queue my To Do
   *  tickets (and move my started task to In Progress), review colleagues' PRs once (comment,
   *  approve), and the Teams notices. */
  todo?: { enabled?: boolean };
  /** `unapprovedDeploying`: also review the PRs nobody approved whose ticket is in `deploying`. */
  codeReview?: { enabled?: boolean; unapprovedDeploying?: boolean };
  notifications?: { instant?: boolean; digest?: boolean };
  /** Off = a preview build failed for infra reasons isn't run again. */
  rebuild?: { enabled?: boolean };
  /** "Point to homolog": the repos it's offered for and, per repo, the homolog pages to open
   *  once it's deployed. */
  homolog?: { repos: string[]; urls?: Record<string, string[]> };
  /** A summary for the daily meeting (yesterday, today, what's stuck), sent `leadMinutes` before
   *  `meetingAt` ("HH:MM", business timezone) on business days. Off without it. */
  daily?: { meetingAt: string; leadMinutes?: number };
  /** What happens to a claimed Wait Test ticket: `queue` (default) adds it to the app's task
   *  queue as a test entry, launched by the scheduler like any other; `headless` runs an
   *  unattended test session (`claudeTester.ts`, with `skill`). */
  test?: {
    /** Off = Wait Test tickets aren't claimed at all; on = they're moved to Testing. */
    enabled?: boolean;
    runner?: "queue" | "headless";
    /** What the network must look like before a test starts (e.g. VPN up, IPv6 off, for
     *  homolog/preview environments); see `network.ts`. */
    requires?: NetworkRequirements;
    skill?: string;
    model?: string;
    maxBudgetUsd?: number;
  };
};

export const DEFAULT_LIMITS: BoardWatcherLimits = {
  lookIntervalMinutes: 10,
  maxCommentsPerPr: 3,
  maxApprovesPerDay: 8,
  maxClaimedTests: 2,
  maxClaimsPerDay: 4,
  maxDevTasks: 1,
  waitTestGraceMinutes: 60,
  descriptionMinScore: 3,
  buildStartGraceMinutes: 45,
  digestBeforeEndMinutes: 10,
  errorAlertEveryMinutes: 120,
  waitingNoticeEveryMinutes: 30,
  networkNoticeEveryMinutes: 120,
};

/** The test plan headings in use. */
export function testPlanHeadingsOf(
  config: Pick<BoardWatcherConfig, "testPlanHeadings"> | null | undefined,
): string[] {
  const headings = config?.testPlanHeadings?.filter(
    (h): h is string => typeof h === "string" && h.trim() !== "",
  );
  return headings?.length ? headings : [...DEFAULT_TEST_PLAN_HEADINGS];
}

const ALL_RULES: AutomationRule[] = Object.values(AUTOMATION_RULES).flat();

/** Every rule, on unless the file turned it off. */
export function rulesOf(
  config: Pick<BoardWatcherConfig, "rules"> | null | undefined,
): AutomationRules {
  return Object.fromEntries(
    ALL_RULES.map((rule) => [rule, config?.rules?.[rule] !== false]),
  ) as AutomationRules;
}

/** True when some automation acts outside business hours, so the board is looked at then too. */
export function worksOffHours(config: BoardWatcherConfig): boolean {
  const rules = rulesOf(config);
  return (
    (config.codeReview?.enabled !== false && !rules.reviewBusinessHoursOnly) ||
    (config.todo?.enabled !== false && !rules.devBusinessHoursOnly) ||
    (config.test?.enabled !== false && !rules.testBusinessHoursOnly)
  );
}

export const DEFAULT_BUSINESS_HOURS: BusinessHours = {
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  days: [1, 2, 3, 4, 5],
  start: "09:00",
  end: "18:00",
};

export const BOARD_WATCHER_CONFIG_FILE = path.join(REPO_ROOT, "boardWatcher.json");

/** Null when the file doesn't exist yet (the watcher stays off). */
export async function loadBoardWatcherConfig(): Promise<BoardWatcherConfig | null> {
  const raw = await readFile(BOARD_WATCHER_CONFIG_FILE, "utf8").catch(
    (err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") return null;
      throw err;
    },
  );
  if (raw === null) return null;
  const json = JSON.parse(raw) as Record<string, unknown>;
  if (dropSimulation(json)) await saveRawConfig(json);
  const parsed = json as Partial<BoardWatcherConfig>;
  if (!parsed.me || !parsed.columns) {
    // Halfway through the setup panel (not turned on yet): no watcher, no error.
    if (!parsed.enabled) return null;
    throw new Error(`${BOARD_WATCHER_CONFIG_FILE} needs "me" and "columns".`);
  }
  return {
    ...DEFAULT_LIMITS,
    ...parsed,
    // A board without the test columns (code review only) leaves them empty.
    columns: {
      todo: [],
      waitTest: [],
      testing: [],
      ...(parsed.columns as Partial<BoardWatcherConfig["columns"]>),
    },
    testingStatusId: parsed.testingStatusId ?? "",
    businessHours: { ...DEFAULT_BUSINESS_HOURS, ...parsed.businessHours },
  } as BoardWatcherConfig;
}

export async function saveRawConfig(raw: Record<string, unknown>): Promise<void> {
  const tmp = `${BOARD_WATCHER_CONFIG_FILE}.tmp`;
  await writeFile(tmp, `${JSON.stringify(raw, null, 2)}\n`, "utf8");
  await rename(tmp, BOARD_WATCHER_CONFIG_FILE);
}

type Section = Record<string, unknown> | undefined;

/**
 * Older files had a simulation mode: an automation on with its real-action switch (`live`) off
 * only recorded what it would do. Each one only simulated is turned off (on would now act for
 * real, which nobody chose), and the keys that are gone are removed. True when `raw` changed.
 */
export function dropSimulation(raw: Record<string, unknown>): boolean {
  const legacy = ["mode", "live", "approveDelayMinutes", "approveDelayHours", "maxReviewRounds"];
  const review = raw.review as Section;
  if (!legacy.some((key) => key in raw) && !(review && "enabled" in review)) return false;
  const live = (raw.live ?? {}) as Record<string, unknown>;
  const turnOff = (key: string, real: boolean) => {
    const section = (raw[key] ?? {}) as Record<string, unknown>;
    if (section.enabled === false || real) return;
    raw[key] = { ...section, enabled: false };
  };
  // Any older file had the simulation: no `live` key at all meant everything only recorded.
  turnOff("todo", live.devQueue === true);
  turnOff(
    "codeReview",
    review?.enabled === true && (live.comments === true || live.approve === true),
  );
  turnOff("test", live.testClaim === true);
  turnOff("rebuild", live.rebuild === true);
  if (review) delete review.enabled;
  for (const key of legacy) delete raw[key];
  return true;
}
