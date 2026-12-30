import { Config, type ConfigError, Effect, type Redacted } from "effect"
import * as os from "node:os"

const OS_LABELS: Readonly<Record<string, string>> = { darwin: "macOS", linux: "Linux" }
const ARCH_LABELS: Readonly<Record<string, string>> = { x64: "X64", arm64: "ARM64" }

/**
 * Every environment variable this service reads. `loadConfig` takes its names
 * from here, so a setting added later is also kept out of the runners.
 */
const SERVICE_ENV = {
  token: "GITHUB_TOKEN",
  org: "GITHUB_ORG",
  count: "RUNNER_COUNT",
  labels: "RUNNER_LABELS",
  runnerGroupId: "RUNNER_GROUP_ID",
  runnerVersion: "RUNNER_VERSION",
  namePrefix: "RUNNER_NAME_PREFIX",
  runnersDir: "RUNNERS_DIR",
} as const satisfies Record<keyof AppConfig, string>

/**
 * Child process overrides that unset the service's own settings. Children
 * inherit the supervisor's environment, and a runner hands its environment to
 * every job, so without this each job would receive the org management token.
 */
export const WITHOUT_SERVICE_ENV: Readonly<Record<string, undefined>> = Object.fromEntries(
  Object.values(SERVICE_ENV).map((name) => [name, undefined]),
)

/**
 * Runtime configuration for the runner supervisor.
 *
 * Everything is sourced from environment variables (Bun auto-loads `.env`).
 * See `.env.example` for the full list and defaults.
 */
export interface AppConfig {
  /** Fine-grained PAT with the org "Self-hosted runners: Read and write" permission. */
  readonly token: Redacted.Redacted<string>
  /** GitHub organization login the runners register against. */
  readonly org: string
  /** How many ephemeral runners to keep alive concurrently. */
  readonly count: number
  /** Standard host labels plus any custom labels applied to every runner. */
  readonly labels: ReadonlyArray<string>
  /** Runner group id to place the runners in. `bun run groups` lists them; the default group is 1. */
  readonly runnerGroupId: number
  /**
   * actions/runner release to use, e.g. "2.320.0", or "latest".
   * "latest" is re-resolved while the process is running; a failed lookup keeps the current release.
   */
  readonly runnerVersion: string
  /** Prefix for runner names; the slot index is appended (e.g. "my-laptop-0"). Defaults to hostname. */
  readonly namePrefix: string
  /** Directory holding the downloaded runner binary + per-runner working dirs. */
  readonly runnersDir: string
}

export const runnerLabels = (
  customLabels: ReadonlyArray<string>,
  platform = os.platform(),
  architecture = os.arch(),
): ReadonlyArray<string> => {
  const osLabel = OS_LABELS[platform] ?? platform
  const archLabel = ARCH_LABELS[architecture] ?? architecture
  const labels = ["self-hosted", osLabel, archLabel, ...customLabels]
  const seen = new Set<string>()

  return labels.filter((label) => {
    const normalized = label.toLowerCase()
    if (seen.has(normalized)) return false
    seen.add(normalized)
    return true
  })
}

export const loadConfig: Effect.Effect<AppConfig, ConfigError.ConfigError> = Effect.gen(function* () {
  const token = yield* Config.redacted(SERVICE_ENV.token)
  const org = yield* Config.string(SERVICE_ENV.org)
  const count = yield* Config.integer(SERVICE_ENV.count).pipe(Config.withDefault(2))
  const labels = yield* Config.string(SERVICE_ENV.labels).pipe(Config.withDefault(""))
  const runnerGroupId = yield* Config.integer(SERVICE_ENV.runnerGroupId).pipe(Config.withDefault(1))
  const runnerVersion = yield* Config.string(SERVICE_ENV.runnerVersion).pipe(Config.withDefault("latest"))
  const namePrefix = yield* Config.string(SERVICE_ENV.namePrefix).pipe(Config.withDefault(os.hostname()))
  const runnersDir = yield* Config.string(SERVICE_ENV.runnersDir).pipe(Config.withDefault(".runners"))

  return {
    token,
    org,
    count,
    labels: runnerLabels(
      labels
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s.length > 0),
    ),
    runnerGroupId,
    runnerVersion,
    namePrefix,
    runnersDir,
  } satisfies AppConfig
})
