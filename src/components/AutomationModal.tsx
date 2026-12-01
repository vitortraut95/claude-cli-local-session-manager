import { Settings } from "lucide-react";
import { useEffect, useState } from "react";
import { useLanguage } from "../hooks/useLanguage";
import { useToast } from "../hooks/useToast";
import type { TranslationKey } from "../i18n/translations";
import * as boardWatcherApi from "../services/boardWatcherApi";
import * as preferencesApi from "../services/preferencesApi";
import type {
  AutomationLimits,
  AutomationSettings,
  AutomationSettingsInput,
} from "../services/boardWatcherApi";
import { resolveApiErrorMessage } from "../utils/apiClient";
import { HHMM_PATTERN, LIMIT_BOUNDS, TIMING_FIELDS } from "../utils/boardWatcher";
import { Input } from "./Input";
import { AutomationModesEditor, type AutomationFocus } from "./AutomationModesEditor";
import { AutomationSetupModal } from "./AutomationSetupModal";
import { Button } from "./Button";
import { Modal } from "./Modal";
import { SettingRow } from "./SettingRow";

const LIMIT_LABELS: Record<keyof AutomationLimits, TranslationKey> = {
  lookIntervalMinutes: "automation.limit.lookIntervalMinutes",
  waitTestGraceMinutes: "automation.limit.waitTestGraceMinutes",
  maxClaimedTests: "automation.limit.maxClaimedTests",
  maxClaimsPerDay: "automation.limit.maxClaimsPerDay",
  maxDevTasks: "automation.limit.maxDevTasks",
  maxApprovesPerDay: "automation.limit.maxApprovesPerDay",
  maxCommentsPerPr: "automation.limit.maxCommentsPerPr",
  descriptionMinScore: "automation.limit.descriptionMinScore",
  buildStartGraceMinutes: "automation.limit.buildStartGraceMinutes",
  digestBeforeEndMinutes: "automation.limit.digestBeforeEndMinutes",
  errorAlertEveryMinutes: "automation.limit.errorAlertEveryMinutes",
  waitingNoticeEveryMinutes: "automation.limit.waitingNoticeEveryMinutes",
  networkNoticeEveryMinutes: "automation.limit.networkNoticeEveryMinutes",
};

const LIMIT_DESCRIPTIONS: Record<keyof AutomationLimits, TranslationKey> = {
  lookIntervalMinutes: "automation.limit.lookIntervalMinutes.description",
  waitTestGraceMinutes: "automation.limit.waitTestGraceMinutes.description",
  maxClaimedTests: "automation.limit.maxClaimedTests.description",
  maxClaimsPerDay: "automation.limit.maxClaimsPerDay.description",
  maxDevTasks: "automation.limit.maxDevTasks.description",
  maxApprovesPerDay: "automation.limit.maxApprovesPerDay.description",
  maxCommentsPerPr: "automation.limit.maxCommentsPerPr.description",
  descriptionMinScore: "automation.limit.descriptionMinScore.description",
  buildStartGraceMinutes: "automation.limit.buildStartGraceMinutes.description",
  digestBeforeEndMinutes: "automation.limit.digestBeforeEndMinutes.description",
  errorAlertEveryMinutes: "automation.limit.errorAlertEveryMinutes.description",
  waitingNoticeEveryMinutes: "automation.limit.waitingNoticeEveryMinutes.description",
  networkNoticeEveryMinutes: "automation.limit.networkNoticeEveryMinutes.description",
};

const LIMIT_FIELDS = (Object.keys(LIMIT_BOUNDS) as (keyof AutomationLimits)[]).filter(
  (field) => !TIMING_FIELDS.includes(field),
);

/** Same bounds the server accepts for `orchestrator.launchSpacingMinutes`. */
const LAUNCH_SPACING_BOUNDS = [0, 60] as const;

/** Monday first; the values are the server's weekday numbers (0 = Sunday). */
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

/** The server's answer to a partial update, applied to the shown settings before it arrives. */
function applyInput(
  current: AutomationSettings,
  input: AutomationSettingsInput,
): AutomationSettings {
  return {
    ...current,
    enabled: input.enabled ?? current.enabled,
    features: { ...current.features, ...input.features },
    limits: { ...current.limits, ...input.limits },
    rules: current.rules && { ...current.rules, ...input.rules },
    testPlanHeadings: input.testPlanHeadings ?? current.testPlanHeadings,
    businessHours: { ...current.businessHours, ...input.businessHours },
  };
}

type AutomationModalProps = {
  onClose: () => void;
  /** The automation whose card is highlighted when it opens (an automation chip on the Board). */
  focus?: AutomationFocus;
};

/** The automation switches, their rules (what holds each back), limits, times and business hours.
 *  Every change is saved right away. */
export function AutomationModal({ onClose, focus }: AutomationModalProps) {
  const { t } = useLanguage();
  const { showToast } = useToast();
  const [settings, setSettings] = useState<AutomationSettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  // Typed text per number/time field, committed on blur (or Enter) like SchedulerPanel.
  const [drafts, setDrafts] = useState<
    Partial<Record<keyof AutomationLimits | "start" | "end" | "launchSpacing", string>>
  >({});
  // The task queue's spacing between launches (`orchestrator`), which also paces the Board's
  // tests and reviews: every session opens through the queue.
  const [launchSpacing, setLaunchSpacing] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    preferencesApi
      .fetchPreferences()
      .then((prefs) => {
        if (!cancelled) setLaunchSpacing(prefs.orchestrator.launchSpacingMinutes);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // Re-read when the setup panel closes: it may have just written the file.
  useEffect(() => {
    if (setupOpen) return;
    let cancelled = false;
    boardWatcherApi
      .fetchAutomationSettings()
      .then((result) => {
        if (!cancelled) setSettings(result);
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(resolveApiErrorMessage(err, t, "automation.loadError"));
      });
    return () => {
      cancelled = true;
    };
  }, [t, setupOpen]);

  const save = async (input: AutomationSettingsInput) => {
    if (!settings) return;
    const previous = settings;
    setSettings(applyInput(previous, input));
    try {
      setSettings(await boardWatcherApi.saveAutomationSettings(input));
    } catch (err) {
      setSettings(previous);
      showToast(resolveApiErrorMessage(err, t, "automation.saveError"), "error");
    }
  };

  const commitLimit = (field: keyof AutomationLimits) => {
    if (!settings) return;
    const raw = drafts[field];
    setDrafts((current) => ({ ...current, [field]: undefined }));
    if (raw === undefined || raw.trim() === "") return;
    const parsed = Math.round(Number(raw));
    if (!Number.isFinite(parsed)) return;
    const [min, max] = LIMIT_BOUNDS[field];
    const value = Math.min(max, Math.max(min, parsed));
    if (value !== settings.limits[field]) void save({ limits: { [field]: value } });
  };

  const commitLaunchSpacing = async () => {
    const raw = drafts.launchSpacing;
    setDrafts((current) => ({ ...current, launchSpacing: undefined }));
    if (raw === undefined || raw.trim() === "" || launchSpacing === null) return;
    const parsed = Math.round(Number(raw));
    if (!Number.isFinite(parsed)) return;
    const [min, max] = LAUNCH_SPACING_BOUNDS;
    const value = Math.min(max, Math.max(min, parsed));
    if (value === launchSpacing) return;
    const previous = launchSpacing;
    setLaunchSpacing(value);
    try {
      const { orchestrator } = await preferencesApi.fetchPreferences();
      await preferencesApi.updatePreferences({
        orchestrator: { ...orchestrator, launchSpacingMinutes: value },
      });
      preferencesApi.notifyPreferencesChanged();
    } catch (err) {
      setLaunchSpacing(previous);
      showToast(resolveApiErrorMessage(err, t, "automation.saveError"), "error");
    }
  };

  const commitHour = (field: "start" | "end") => {
    if (!settings) return;
    const raw = drafts[field];
    setDrafts((current) => ({ ...current, [field]: undefined }));
    if (raw === undefined || raw === settings.businessHours[field]) return;
    if (!HHMM_PATTERN.test(raw)) {
      showToast(t("automation.hours.invalid"), "error");
      return;
    }
    void save({ businessHours: { [field]: raw } });
  };

  const toggleDay = (day: number) => {
    if (!settings) return;
    const current = settings.businessHours.days;
    const days = current.includes(day)
      ? current.filter((value) => value !== day)
      : [...current, day].sort((a, b) => a - b);
    void save({ businessHours: { days } });
  };

  return (
    <Modal
      open
      title={t("automation.title")}
      onClose={() => {
        if (!setupOpen) onClose();
      }}
      size="xxl"
      placement="side"
    >
      {loadError && <p className="text-sm text-red-600 dark:text-red-400">{loadError}</p>}
      {!loadError && !settings && <p className="text-sm text-gray-500 dark:text-gray-400">…</p>}
      {settings && (
        <div className="flex flex-col gap-6">
          {!settings.configured ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-200 px-3 py-2 dark:border-gray-800">
              <p className="text-sm text-gray-600 dark:text-gray-400">
                {t("automation.notConfigured")}
              </p>
              <Button
                size="sm"
                onClick={() => setSetupOpen(true)}
                icon={<Settings className="h-3.5 w-3.5" />}
              >
                {t("settings.boardAutomations.setup")}
              </Button>
            </div>
          ) : (
            <>
              {!settings.enabled && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-200 px-3 py-2 dark:border-gray-800">
                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    {t("automation.setupUnfinished")}
                  </p>
                  <Button
                    size="sm"
                    onClick={() => setSetupOpen(true)}
                    icon={<Settings className="h-3.5 w-3.5" />}
                  >
                    {t("settings.boardAutomations.setup")}
                  </Button>
                </div>
              )}

              <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
                <section className="flex flex-col gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                      {t("automationModes.title")}
                    </h3>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      {t("automationModes.intro")}
                    </p>
                  </div>
                  <AutomationModesEditor
                    features={settings.features}
                    onChange={(features) => void save({ features })}
                    focus={focus}
                    rules={settings.rules}
                    onRulesChange={(rules) => void save({ rules })}
                    testPlanHeadings={settings.testPlanHeadings}
                    onTestPlanHeadingsChange={(testPlanHeadings) => void save({ testPlanHeadings })}
                  />
                </section>
                <div className="flex flex-col gap-6">
                  <section className="flex flex-col gap-3 rounded-lg border border-gray-200 p-4 dark:border-gray-800">
                    <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                      {t("automation.hours")}
                    </h3>
                    <div className="flex flex-wrap gap-4">
                      <label className="flex flex-col gap-1 text-xs text-gray-500 dark:text-gray-400">
                        {t("automation.hours.start")}
                        <Input
                          type="time"
                          value={drafts.start ?? settings.businessHours.start}
                          onChange={(event) =>
                            setDrafts((current) => ({ ...current, start: event.target.value }))
                          }
                          onBlur={() => commitHour("start")}
                          className="w-28 py-1"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-xs text-gray-500 dark:text-gray-400">
                        {t("automation.hours.end")}
                        <Input
                          type="time"
                          value={drafts.end ?? settings.businessHours.end}
                          onChange={(event) =>
                            setDrafts((current) => ({ ...current, end: event.target.value }))
                          }
                          onBlur={() => commitHour("end")}
                          className="w-28 py-1"
                        />
                      </label>
                    </div>
                    <fieldset className="flex flex-col gap-2">
                      <legend className="text-xs text-gray-500 dark:text-gray-400">
                        {t("automation.hours.days")}
                      </legend>
                      <div className="flex flex-wrap gap-3">
                        {WEEKDAY_ORDER.map((day) => (
                          <label
                            key={day}
                            className="flex items-center gap-1.5 text-sm text-gray-700 dark:text-gray-300"
                          >
                            <input
                              type="checkbox"
                              checked={settings.businessHours.days.includes(day)}
                              onChange={() => toggleDay(day)}
                              className="h-4 w-4 accent-violet-600 dark:accent-violet-400"
                            />
                            {t(`automation.weekday.${day}` as TranslationKey)}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      {t("automation.hours.timezone", {
                        timezone: settings.businessHours.timezone,
                      })}
                    </p>
                  </section>
                  <section className="flex flex-col gap-3 rounded-lg border border-gray-200 p-4 dark:border-gray-800">
                    <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                      {t("automation.limits")}
                    </h3>
                    {LIMIT_FIELDS.map((field) => (
                      <SettingRow
                        key={field}
                        label={t(LIMIT_LABELS[field])}
                        description={t(LIMIT_DESCRIPTIONS[field])}
                        controlWidth="w-24"
                        control={
                          <Input
                            type="number"
                            min={LIMIT_BOUNDS[field][0]}
                            max={LIMIT_BOUNDS[field][1]}
                            value={drafts[field] ?? String(settings.limits[field] ?? "")}
                            aria-label={t(LIMIT_LABELS[field])}
                            onChange={(event) =>
                              setDrafts((current) => ({ ...current, [field]: event.target.value }))
                            }
                            onBlur={() => commitLimit(field)}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") commitLimit(field);
                            }}
                            className="py-1"
                          />
                        }
                      />
                    ))}
                    {launchSpacing !== null && (
                      <SettingRow
                        label={t("scheduler.setting.launchSpacing")}
                        description={t("automation.limit.launchSpacing.description")}
                        controlWidth="w-24"
                        control={
                          <Input
                            type="number"
                            min={LAUNCH_SPACING_BOUNDS[0]}
                            max={LAUNCH_SPACING_BOUNDS[1]}
                            value={drafts.launchSpacing ?? String(launchSpacing)}
                            aria-label={t("scheduler.setting.launchSpacing")}
                            onChange={(event) =>
                              setDrafts((current) => ({
                                ...current,
                                launchSpacing: event.target.value,
                              }))
                            }
                            onBlur={() => void commitLaunchSpacing()}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") void commitLaunchSpacing();
                            }}
                            className="py-1"
                          />
                        }
                      />
                    )}
                  </section>
                  {TIMING_FIELDS.some((field) => settings.limits[field] !== undefined) && (
                    <section className="flex flex-col gap-3 rounded-lg border border-gray-200 p-4 dark:border-gray-800">
                      <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                        {t("automation.times")}
                      </h3>
                      {TIMING_FIELDS.map((field) => (
                        <SettingRow
                          key={field}
                          label={t(LIMIT_LABELS[field])}
                          description={t(LIMIT_DESCRIPTIONS[field])}
                          controlWidth="w-24"
                          control={
                            <Input
                              type="number"
                              min={LIMIT_BOUNDS[field][0]}
                              max={LIMIT_BOUNDS[field][1]}
                              value={drafts[field] ?? String(settings.limits[field] ?? "")}
                              aria-label={t(LIMIT_LABELS[field])}
                              onChange={(event) =>
                                setDrafts((current) => ({
                                  ...current,
                                  [field]: event.target.value,
                                }))
                              }
                              onBlur={() => commitLimit(field)}
                              onKeyDown={(event) => {
                                if (event.key === "Enter") commitLimit(field);
                              }}
                              className="py-1"
                            />
                          }
                        />
                      ))}
                    </section>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}
      {setupOpen && <AutomationSetupModal onClose={() => setSetupOpen(false)} />}
    </Modal>
  );
}
