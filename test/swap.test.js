process.env.NODE_ENV = 'test'
process.env.CLAUDE_SWAP_SILENT = '1'

import { test, describe, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  retryAfter,
  maybeAutoUpdate,
  setAutoUpdate,
  saveProfile,
  swapProfile,
  deleteProfile,
  listProfiles,
  currentProfile,
  setCurrent,
  profileEmail,
  importProfiles,
  parseLimits,
  profileUsage,
  usageRows,
  profileListReport,
  runCli,
  SwapError,
  ProfileExists,
  loadSwapHistory,
  formatCooldowns,
  autoCheckAndSwap,
  loadStint,
  diagnoseProfiles,
  getStatusline,
  generatePromptSnippet,
  parseDuration,
  tempSwap,
  checkTempExpiry,
  cancelTempSwap,
  loadTempProfile,
  formatHelpReport,
  addProfileTag,
  setAlias,
  loadAliases,
  duplicateProfiles,
  unsavedLogin,
  dedupePlan,
  trashedProfiles,
  profileNote,
  setProfileNote,
  getProfileTags,
  swapRisk,
  removeAlias,
  resolveProfileOrAlias,
  bindBranch,
  unbindBranch,
  getBoundBranchProfile,
  matchBranchPattern,
  recordUsageSnapshot,
  calculateForecast,
  formatForecastReport,
  interactivePickProfile,
  syncPush,
  exportEncryptedProfiles,
  syncPull,
  saveSyncConfig,
  loadSyncConfig,
  setModelAffinity,
  loadModelAffinity,
  removeModelAffinity,
  analyzeProfilesForCleanup,
  formatCleanupReport,
  cleanupProfiles,
  loadLanguage,
  setLanguage,
  languageFile,
  loadNotificationConfig,
  disableProfile,
  enableProfile,
  isProfileDisabled,
  loadDisabledProfiles,
  addTokenProfile,
  withTokenScopes,
  compatCheck,
  autoDoctor,
  profilePlan,
  runSession,
  reloginProfile,
  maybeAutoVerify,
  alertLoginLost,
  prepareSession,
  keepLiveMcpOAuth,
  undoSwap,
  renameProfile,
  bindProfile,
  loadProjectBindings,
  loadBranchBindings,
  loadAutoSwitchConfig,
  saveAutoSwitchConfig,
  colorizeLine,
  usageReport,
  statusLineText,
  statusLineData,
  statuslineMode,
  isStatuslineEnabled,
  forecastWarning,
  formatDiagnostics,
  usageHistoryFile,
  syncSessionBack,
  sessionDir,
  profilePath,
  featureItems,
  sharesLiveGrant,
  loginState,
  credentialsInfo,
  upgradePlugin,
  loadBalanceConfig,
  saveBalanceConfig,
  getNextBalancedProfile,
  balanceSwap,
  loadWebhookConfig,
  saveWebhookConfig,
  testWebhook,
  loadBudgetConfig,
  saveBudgetConfig,
  setBudgetLimit,
  removeBudgetLimit,
  formatBudgetReport,
  isMaskingEnabled,
  setMasking,
  sparkline,
  settingsList,
  overviewData,
  panelData,
  formatOverview,
  setSetting,
  addScheduleRule,
  removeScheduleRule,
  activeScheduleRule,
  checkSchedule,
  loadSchedule,
  maybeAutoRepair,
  setAutoRepair,
  weeklyReport,
  repairProfile,
  brokenProfiles,
  swapStats,
  sendQuotaAlerts,
  flushWebhooks,
  thinHistory,
  slotSparkline,
  weeklyPace,
  formatProjectUsage,
  loadProjectUsage,
  refreshUsage,
  readCredentials,
  writeCredentials,
  loadUsageCache,
  maskEmail,
  exportSafeShare,
  generateCompletion,
  keychainWriteCommand,
  readPasswordArg,
  positionalArgs,
  syncConfigFile,
  findNextProfile,
  isolatedSession,
  readCurrent,
  quotaSnapshot,
  maskUrl,
  spawnDetached,
  recordPresence,
  AI_TOOLS,
  autoProfileName,
  codexIdentity,
  agyIdentity,
  opencodeIdentity,
  saveToolProfile,
  useToolProfile,
  listToolProfiles,
  currentToolProfile,
  formatToolList,
  verifyProfiles,
  importConfig,
  loginSetupToken,
  hotWindow,
  getCurrentGitBranch,
} from '../swap.js'
import { startWebDashboard, getDashboardData, stopWebDashboard, runSwapCli, pickPath } from '../web.js'
import net from 'node:net'
import child_process from 'node:child_process'
import { fileURLToPath } from 'node:url'

function login(home, account, token, extra = {}) {
  const data = {
    oauthAccount: { emailAddress: `${account}@example.com`, accountUuid: `uuid-${account}` },
    projects: { '/p': { history: [1, 2] } },
    numStartups: 7,
    ...extra,
  }
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify(data, null, 2))
  const credDir = path.join(home, '.claude')
  fs.mkdirSync(credDir, { recursive: true })
  fs.writeFileSync(
    path.join(credDir, '.credentials.json'),
    JSON.stringify({ claudeAiOauth: { accessToken: token } }, null, 2)
  )
}

// `auto check` refetches entries older than USAGE_TTL, so fixtures must look freshly fetched
function writeFreshCache(file, data) {
  const at = Date.now() / 1000
  const fresh = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, { at, ...v }]))
  fs.writeFileSync(file, JSON.stringify(fresh))
}

function readClaudeJson(home) {
  return JSON.parse(fs.readFileSync(path.join(home, '.claude.json'), 'utf-8'))
}

function readToken(home) {
  return JSON.parse(
    fs.readFileSync(path.join(home, '.claude', '.credentials.json'), 'utf-8')
  ).claudeAiOauth.accessToken
}

// whether a profile file exists in the test home
function loadProfileJson(home, name) {
  return fs.existsSync(path.join(home, '.config', 'claude-cli-profiles', `${name}.json`))
}

describe('swap.js core functionality', () => {
  let tmpHome

  beforeEach(() => {
    tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-swap-test-'))
  })

  afterEach(() => {
    try {
      fs.rmSync(tmpHome, { recursive: true, force: true })
    } catch {}
  })

  test('missing claude.json throws SwapError', () => {
    assert.throws(() => saveProfile(tmpHome, 'a'), /login/)
  })

  test('save stores auth only and marks active', () => {
    login(tmpHome, 'a', 'tok-a')
    const savedPath = saveProfile(tmpHome, 'work')
    const saved = JSON.parse(fs.readFileSync(savedPath, 'utf-8'))
    assert.deepEqual(saved.claude_json, {
      oauthAccount: { emailAddress: 'a@example.com', accountUuid: 'uuid-a' },
    })
    assert.equal(JSON.parse(saved.credentials).claudeAiOauth.accessToken, 'tok-a')
    assert.equal(currentProfile(tmpHome), 'work')
  })

  test('save existing profile requires force', () => {
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'work')
    assert.throws(() => saveProfile(tmpHome, 'work'), ProfileExists)

    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'work', true)
    const saved = JSON.parse(
      fs.readFileSync(path.join(tmpHome, '.config', 'claude-cli-profiles', 'work.json'), 'utf-8')
    )
    assert.equal(JSON.parse(saved.credentials).claudeAiOauth.accessToken, 'tok-b')
  })

  test('swap switches auth, keeps session state, and creates backups', () => {
    login(tmpHome, 'a', 'tok-a', { primaryApiKey: 'sk-a' })
    saveProfile(tmpHome, 'A')
    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'B')

    // Simulate session writing state
    const d = readClaudeJson(tmpHome)
    d.numStartups = 99
    fs.writeFileSync(path.join(tmpHome, '.claude.json'), JSON.stringify(d, null, 2))

    // Swap back to A
    swapProfile(tmpHome, 'A')
    const swapped = readClaudeJson(tmpHome)
    assert.equal(swapped.oauthAccount.emailAddress, 'a@example.com')
    assert.equal(swapped.primaryApiKey, 'sk-a')
    assert.equal(swapped.numStartups, 99)
    assert.deepEqual(swapped.projects, { '/p': { history: [1, 2] } })
    assert.equal(readToken(tmpHome), 'tok-a')
    assert.equal(currentProfile(tmpHome), 'A')
    assert.ok(fs.existsSync(path.join(tmpHome, '.claude.json.bak')))

    // Swap to B (which had no primaryApiKey) -> primaryApiKey must be removed
    swapProfile(tmpHome, 'B')
    const swappedB = readClaudeJson(tmpHome)
    assert.equal(swappedB.primaryApiKey, undefined)
    assert.equal(readToken(tmpHome), 'tok-b')
  })

  test('swap auto-resaves refreshed token of active profile if same account', () => {
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'A')
    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'B')
    swapProfile(tmpHome, 'A')

    // Claude refreshed A's token
    login(tmpHome, 'a', 'tok-a-refreshed')
    swapProfile(tmpHome, 'B')
    swapProfile(tmpHome, 'A')
    assert.equal(readToken(tmpHome), 'tok-a-refreshed')

    // Manual login to different account while A is active: should not overwrite A
    login(tmpHome, 'c', 'tok-c')
    swapProfile(tmpHome, 'B')
    const savedA = JSON.parse(
      fs.readFileSync(path.join(tmpHome, '.config', 'claude-cli-profiles', 'A.json'), 'utf-8')
    )
    assert.equal(JSON.parse(savedA.credentials).claudeAiOauth.accessToken, 'tok-a-refreshed')
  })

  test('delete removes profile and clears current if active', () => {
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'A')
    saveProfile(tmpHome, 'B', true)
    deleteProfile(tmpHome, 'A')
    assert.equal(currentProfile(tmpHome), 'B')
    deleteProfile(tmpHome, 'B')
    assert.deepEqual(listProfiles(tmpHome), [])
    assert.equal(currentProfile(tmpHome), null)
  })

  test('rejects invalid profile names', () => {
    login(tmpHome, 'a', 'tok-a')
    for (const bad of ['', '../x', 'a/b', '.hidden', 'x'.repeat(65), 'có dấu']) {
      assert.throws(() => saveProfile(tmpHome, bad), /không hợp lệ/)
    }
  })

  test('import profiles from directory and other claude config', () => {
    const importSource = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-import-'))
    try {
      // Create a valid profile file
      fs.writeFileSync(
        path.join(importSource, 'imported-one.json'),
        JSON.stringify({
          claude_json: { oauthAccount: { emailAddress: 'imp1@example.com' } },
          credentials: JSON.stringify({ claudeAiOauth: { accessToken: 'tok-imp1' } }),
        })
      )
      // Create an invalid file
      fs.writeFileSync(path.join(importSource, 'junk.json'), 'not-json')

      login(tmpHome, 'a', 'tok-a')
      saveProfile(tmpHome, 'existing')

      const res = importProfiles(tmpHome, importSource)
      assert.deepEqual(res.added, ['imported-one'])
      assert.deepEqual(res.invalid, ['junk.json'])
      assert.ok(listProfiles(tmpHome).includes('imported-one'))
    } finally {
      fs.rmSync(importSource, { recursive: true, force: true })
    }
  })

  test('parseLimits extracts 5h, 7d and model quotas', () => {
    const raw = {
      five_hour: { utilization: 0.42, resets_at: '2026-10-08T20:00:00Z' },
      seven_day: { utilization: 0.85, resets_at: '2026-10-15T00:00:00Z' },
      limits: [
        {
          kind: 'weekly_scoped',
          percent: 0.15,
          resets_at: '2026-10-15T00:00:00Z',
          scope: { model: { display_name: 'Opus' } },
        },
      ],
    }
    const parsed = parseLimits(raw)
    assert.equal(parsed.length, 3)
    assert.equal(parsed[0][0], '5 giờ')
    assert.equal(parsed[0][1], 0.42)
    assert.equal(parsed[1][0], '7 ngày')
    assert.equal(parsed[1][1], 0.85)
    assert.equal(parsed[2][0], '7 ngày Opus')
    assert.equal(parsed[2][1], 0.15)
  })

  test('profileListReport formats active and inactive indicators and tag badges', () => {
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'work')
    addProfileTag(tmpHome, 'work', 'office')
    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'personal')

    setAlias(tmpHome, 'w', 'work')
    const out = profileListReport(tmpHome, false)
    assert.ok(out.includes('🔤 w'))
    assert.ok(out.includes('▶ ⚪ personal'))
    assert.ok(!out.includes('▶ ⚪ work'))
    assert.ok(out.includes('b@example.com'))
    // columns line up: the email starts at the same offset on every row
    const col = email => Array.from(out.split('\n').find(r => r.includes(email))).slice(3).join('').indexOf(email) // icons differ in UTF-16 length, not in width
    assert.equal(col('b@example.com'), col('a@example.com'))
    assert.ok(out.includes('🏷️ office'))
  })

  test('CLI runs commands successfully', async () => {
    login(tmpHome, 'a', 'tok-a')
    assert.equal(await runCli(['save', 'work'], tmpHome), 0)
    assert.equal(await runCli(['save', 'work'], tmpHome), 1) // already exists
    assert.equal(await runCli(['new', 'personal'], tmpHome), 0)
    assert.equal(await runCli(['current'], tmpHome), 0)
    assert.equal(await runCli(['list', '--no-color'], tmpHome), 0)
    assert.equal(await runCli(['swap', 'work'], tmpHome), 0)
    assert.equal(currentProfile(tmpHome), 'work')
    assert.equal(await runCli(['delete', 'personal'], tmpHome), 0)
  })

  test('auto-switch config load, save and CLI commands', async () => {
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'p1')

    // Default config
    assert.equal(await runCli(['auto'], tmpHome), 0)

    // Set threshold
    assert.equal(await runCli(['auto', 'threshold', '85'], tmpHome), 0)
    assert.equal(await runCli(['auto', 'threshold', 'invalid'], tmpHome), 1)

    // Set order
    assert.equal(await runCli(['auto', 'order', 'p1,p2,p3'], tmpHome), 1) // unknown names are refused, as in settings
    assert.equal(await runCli(['auto', 'order', 'p1'], tmpHome), 0)
    assert.deepEqual(loadAutoSwitchConfig(tmpHome).order, ['p1'])

    // Reset order
    assert.equal(await runCli(['auto', 'order', 'default'], tmpHome), 0)

    // Toggle on/off
    assert.equal(await runCli(['auto', 'off'], tmpHome), 0)
    assert.equal(await runCli(['auto', 'on'], tmpHome), 0)
  })

  test('auto-switch selects profile by custom order', async () => {
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'current')
    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'candidate1')
    login(tmpHome, 'c', 'tok-c')
    saveProfile(tmpHome, 'candidate2')
    swapProfile(tmpHome, 'current')

    const mockUsageData = {
      'current|a@example.com': { limits: [['5 giờ', 96, '20:00']], resets_at_epoch: 1000 },
      'candidate1|b@example.com': { limits: [['5 giờ', 60, '20:00']], resets_at_epoch: 2000 },
      'candidate2|c@example.com': { limits: [['5 giờ', 30, '20:00']], resets_at_epoch: 3000 },
    }
    // Save cache
    const cacheFile = path.join(tmpHome, '.config', 'claude-cli-profiles', '.usage-cache.json')
    writeFreshCache(cacheFile, mockUsageData)

    // Set order: candidate1 first, even though candidate2 has lower usage
    const configFile = path.join(tmpHome, '.config', 'claude-cli-profiles', '.auto-switch.json')
    fs.writeFileSync(configFile, JSON.stringify({ enabled: true, threshold: 90, order: ['candidate1', 'candidate2'] }))

    const res = await runCli(['auto', 'check'], tmpHome)
    assert.equal(res, 0)
    assert.equal(currentProfile(tmpHome), 'candidate1')
  })

  test('auto check moves every session with swap.guard off, and waits for the others with it on', async () => {
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'current')
    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'spare')
    swapProfile(tmpHome, 'current')
    writeFreshCache(path.join(tmpHome, '.config', 'claude-cli-profiles', '.usage-cache.json'), {
      'current|a@example.com': { limits: [['5 giờ', 96, '20:00']], resets_at_epoch: 1000 },
      'spare|b@example.com': { limits: [['5 giờ', 10, '20:00']], resets_at_epoch: 2000 },
    })
    recordPresence(tmpHome, 'current', 'other-session')
    await runCli(['auto', 'check', '--session', 'mine'], tmpHome)
    assert.equal(currentProfile(tmpHome), 'current')
    setSetting(tmpHome, 'swap.guard', 'off')
    await runCli(['auto', 'check', '--session', 'mine'], tmpHome)
    assert.equal(currentProfile(tmpHome), 'spare')
  })

  test('auto-switch selects profile by rule: lower utilization, then earlier reset', async () => {
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'current')
    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'acc_high_util')
    login(tmpHome, 'c', 'tok-c')
    saveProfile(tmpHome, 'acc_same_util_reset_later')
    login(tmpHome, 'd', 'tok-d')
    saveProfile(tmpHome, 'acc_same_util_reset_earlier')
    swapProfile(tmpHome, 'current')

    const mockUsageData = {
      'current|a@example.com': { limits: [['5 giờ', 98, '20:00']], resets_at: '2026-10-08T20:00:00Z' },
      'acc_high_util|b@example.com': { limits: [['5 giờ', 70, '20:00']], resets_at: '2026-10-08T19:30:00Z' },
      'acc_same_util_reset_later|c@example.com': { limits: [['5 giờ', 40, '22:00']], resets_at: '2026-10-08T22:00:00Z' },
      'acc_same_util_reset_earlier|d@example.com': { limits: [['5 giờ', 40, '20:00']], resets_at: '2026-10-08T20:00:00Z' },
    }
    const cacheFile = path.join(tmpHome, '.config', 'claude-cli-profiles', '.usage-cache.json')
    writeFreshCache(cacheFile, mockUsageData)

    // No custom order -> rule-based
    const configFile = path.join(tmpHome, '.config', 'claude-cli-profiles', '.auto-switch.json')
    fs.writeFileSync(configFile, JSON.stringify({ enabled: true, threshold: 90, order: [] }))

    const res = await runCli(['auto', 'check'], tmpHome)
    assert.equal(res, 0)
    // acc_same_util_reset_earlier has 40% and earlier reset than acc_same_util_reset_later
    assert.equal(currentProfile(tmpHome), 'acc_same_util_reset_earlier')
  })

  test('project profile binding: bind, unbind, getBoundProfile and CLI', async () => {
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'work')
    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'personal')

    const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-proj-'))
    const subDir = path.join(projectDir, 'src', 'deep')
    fs.mkdirSync(subDir, { recursive: true })

    try {
      // Bind projectDir to 'work'
      assert.equal(await runCli(['bind', 'work', projectDir], tmpHome), 0)

      // Subdirectory detects parent project binding
      assert.equal(await runCli(['bind', 'get', subDir], tmpHome), 0)

      // Unbind
      assert.equal(await runCli(['unbind', projectDir], tmpHome), 0)
    } finally {
      fs.rmSync(projectDir, { recursive: true, force: true })
    }
  })

  test('notification config toggle and CLI', async () => {
    assert.equal(await runCli(['notify'], tmpHome), 0)
    assert.equal(await runCli(['notify', 'on'], tmpHome), 0)
    assert.equal(loadNotificationConfig(tmpHome).enabled, true)
    assert.equal(await runCli(['notify', 'off'], tmpHome), 0)
    assert.equal(loadNotificationConfig(tmpHome).enabled, false)
  })

  test('profile tagging, untagging and pool filtering in auto-switch', async () => {
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'p_work')
    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'p_personal')
    login(tmpHome, 'c', 'tok-c')
    saveProfile(tmpHome, 'p_other_work')

    // Tag profiles
    assert.equal(await runCli(['tag', 'p_work', 'company'], tmpHome), 0)
    assert.equal(await runCli(['tag', 'p_other_work', 'company'], tmpHome), 0)
    assert.equal(await runCli(['tags'], tmpHome), 0)

    // Set auto pool to 'company'
    assert.equal(await runCli(['auto', 'pool', 'company'], tmpHome), 0)

    swapProfile(tmpHome, 'p_work')

    // p_personal has 20% usage, p_other_work has 50% usage
    const mockUsageData = {
      'p_work|a@example.com': { limits: [['5 giờ', 99, '20:00']] },
      'p_personal|b@example.com': { limits: [['5 giờ', 20, '20:00']] },
      'p_other_work|c@example.com': { limits: [['5 giờ', 50, '20:00']] },
    }
    const cacheFile = path.join(tmpHome, '.config', 'claude-cli-profiles', '.usage-cache.json')
    writeFreshCache(cacheFile, mockUsageData)

    // Check: should pick p_other_work because of pool=company, even though p_personal has lower usage
    const res = await runCli(['auto', 'check'], tmpHome)
    assert.equal(res, 0)
    assert.equal(currentProfile(tmpHome), 'p_other_work')

    // Untag
    assert.equal(await runCli(['untag', 'p_other_work', 'company'], tmpHome), 0)
    assert.equal(await runCli(['auto', 'pool', 'all'], tmpHome), 0)
  })

  test('encrypted export and import with AES-256-GCM', async () => {
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'work')
    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'personal')

    const dir = path.join(tmpHome, 'proj')
    fs.mkdirSync(dir)
    bindProfile(tmpHome, dir, 'work')
    saveAutoSwitchConfig(tmpHome, { ...loadAutoSwitchConfig(tmpHome), threshold: 80 })

    const exportFile = path.join(os.tmpdir(), `backup-${Date.now()}.enc`)
    const newHome = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-new-home-'))

    try {
      // Export with password
      assert.equal(await runCli(['export', exportFile, '--password', 'secret123'], tmpHome), 0)
      assert.ok(fs.existsSync(exportFile))
      // a directory target gets a file inside it instead of EISDIR
      const intoDir = exportEncryptedProfiles(tmpHome, newHome, 'secret123')
      assert.equal(path.dirname(intoDir.path), newHome)
      fs.rmSync(intoDir.path)

      // Import with wrong password should fail
      assert.equal(await runCli(['import-enc', exportFile, '--password', 'wrong_pass'], newHome), 1)

      // Import with correct password into newHome
      assert.equal(await runCli(['import-enc', exportFile, '--password', 'secret123'], newHome), 0)
      assert.deepEqual(listProfiles(newHome), ['personal', 'work'])
      // the settings and bindings travel with the profiles
      assert.equal(loadAutoSwitchConfig(newHome).threshold, 80)
      assert.equal(loadProjectBindings(newHome)[dir], 'work')
      // --force keeps a trash copy of the overwritten profile: it may hold a newer token than the backup
      assert.equal(await runCli(['import-enc', exportFile, '--password', 'secret123', '--force'], newHome), 0)
      assert.deepEqual(trashedProfiles(newHome).map(t => t.name).sort(), ['personal', 'work'])
    } finally {
      try { fs.unlinkSync(exportFile) } catch {}
      try { fs.rmSync(newHome, { recursive: true, force: true }) } catch {}
    }
  })

  test('swap history and analytics tracking', async () => {
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'work')
    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'personal')

    // Perform manual swap
    assert.equal(await runCli(['swap', 'work'], tmpHome), 0)

    const history = loadSwapHistory(tmpHome)
    assert.equal(history.length, 1)
    assert.equal(history[0].from, 'personal')
    assert.equal(history[0].to, 'work')
    assert.equal(history[0].type, 'manual')

    // History and stats commands should succeed
    assert.equal(await runCli(['history'], tmpHome), 0)
    assert.equal(await runCli(['stats'], tmpHome), 0)
  })

  test('cooldown watcher and auto-return to primary profile', async () => {
    login(tmpHome, 'p1', 'tok-1')
    saveProfile(tmpHome, 'primary')
    login(tmpHome, 'p2', 'tok-2')
    saveProfile(tmpHome, 'secondary')

    const cache = {
      'primary|p1@example.com': {
        limits: [['5 giờ', 20, '20:00']],
        resets_at_epoch: Date.now() + 1800000, // 30 mins later
      },
      'secondary|p2@example.com': {
        limits: [['5 giờ', 95, '22:00']],
        resets_at_epoch: Date.now() + 7200000,
      },
    }

    const report = formatCooldowns(tmpHome, cache)
    assert.match(report, /primary/)
    assert.match(report, /secondary/)

    // Test CLI cooldown command
    assert.equal(await runCli(['cooldown'], tmpHome), 0)

    // Setup auto-return config
    assert.equal(await runCli(['auto', 'primary', 'primary'], tmpHome), 0)
    assert.equal(await runCli(['auto', 'return', 'on'], tmpHome), 0)

    // Current is secondary, but primary has recovered (util 20% < 90%)
    const res = await autoCheckAndSwap(tmpHome, {
      cache,
      config: { enabled: true, threshold: 90, autoReturn: true, primaryProfile: 'primary' },
    })
    assert.equal(res.swapped, true)
    assert.equal(res.to, 'primary')
  })

  test('profile doctor diagnostics and health check', async () => {
    login(tmpHome, 'good', 'tok-good')
    saveProfile(tmpHome, 'good_profile')

    // Create a corrupt profile file
    fs.writeFileSync(path.join(tmpHome, '.config', 'claude-cli-profiles', 'corrupt_profile.json'), '{ invalid json')

    const diag = diagnoseProfiles(tmpHome)
    assert.equal(diag.profiles.length, 2)

    const goodReport = diag.profiles.find(p => p.name === 'good_profile')
    assert.equal(goodReport.status, 'ok')

    const corruptReport = diag.profiles.find(p => p.name === 'corrupt_profile')
    assert.equal(corruptReport.status, 'error')

    // CLI doctor command should run cleanly
    assert.equal(await runCli(['doctor'], tmpHome), 0)
  })

  test('7-day exhaustion safeguard prevents auto-switching to near-limit profile', async () => {
    login(tmpHome, 'cur', 'tok-cur')
    saveProfile(tmpHome, 'cur_profile')
    login(tmpHome, 'cand_high_7d', 'tok-cand1')
    saveProfile(tmpHome, 'cand_high_7d')
    login(tmpHome, 'cand_safe', 'tok-cand2')
    saveProfile(tmpHome, 'cand_safe')

    const cache = {
      'cur_profile|cur@example.com': {
        limits: [['5 giờ', 98, '20:00']],
      },
      'cand_high_7d|cand_high_7d@example.com': {
        limits: [
          ['5 giờ', 10, '20:00'],
          ['7 ngày', 90, 'Thứ 6'],
        ],
      },
      'cand_safe|cand_safe@example.com': {
        limits: [
          ['5 giờ', 30, '20:00'],
          ['7 ngày', 40, 'Thứ 6'],
        ],
      },
    }

    // CLI safeguard commands
    assert.equal(await runCli(['auto', 'safeguard', '85'], tmpHome), 0)
    assert.equal(await runCli(['auto', 'safeguard'], tmpHome), 0)

    setCurrent(tmpHome, 'cur_profile')

    const res = await autoCheckAndSwap(tmpHome, {
      cache,
      config: { enabled: true, threshold: 90, safeguardThreshold: 85 },
    })
    assert.equal(res.swapped, true)
    assert.equal(res.to, 'cand_safe')
  })

  test('statusline and prompt integrator', async () => {
    login(tmpHome, 'dev', 'tok-dev')
    saveProfile(tmpHome, 'dev')

    const line = getStatusline(tmpHome)
    assert.match(line, /dev/)

    const starship = generatePromptSnippet('starship')
    assert.match(starship, /custom\.claude_profile/)

    const zsh = generatePromptSnippet('zsh')
    assert.match(zsh, /PROMPT/)

    assert.equal(await runCli(['statusline'], tmpHome), 0)
    assert.equal(await runCli(['prompt', 'starship'], tmpHome), 0)
  })

  test('ephemeral and temporary profile swap with expiry', async () => {
    assert.equal(parseDuration('30m'), 30 * 60 * 1000)
    assert.equal(parseDuration('2h'), 2 * 3600 * 1000)
    assert.equal(parseDuration('45s'), 45 * 1000)
    assert.throws(() => parseDuration('invalid'), /Thời gian không hợp lệ/)

    login(tmpHome, 'p_orig', 'tok-orig')
    saveProfile(tmpHome, 'orig')
    login(tmpHome, 'p_temp', 'tok-temp')
    saveProfile(tmpHome, 'temp')

    // Current is temp, swap back to orig first
    swapProfile(tmpHome, 'orig')
    assert.equal(currentProfile(tmpHome), 'orig')

    // Temporary swap to 'temp' for 1 hour
    assert.equal(await runCli(['temp', 'temp', '1h'], tmpHome), 0)
    assert.equal(currentProfile(tmpHome), 'temp')

    const tempState = loadTempProfile(tmpHome)
    assert.equal(tempState.tempProfile, 'temp')
    assert.equal(tempState.originalProfile, 'orig')

    // Untemp CLI command to revert
    assert.equal(await runCli(['untemp'], tmpHome), 0)
    assert.equal(currentProfile(tmpHome), 'orig')
    assert.equal(loadTempProfile(tmpHome), null)

    // Test expiry automatic reversion
    tempSwap(tmpHome, 'temp', '10ms')
    assert.equal(currentProfile(tmpHome), 'temp')

    // Wait 20ms to expire
    await new Promise(r => setTimeout(r, 20))

    const expRes = checkTempExpiry(tmpHome)
    assert.equal(expRes.expired, true)
    assert.equal(expRes.revertedTo, 'orig')
    assert.equal(currentProfile(tmpHome), 'orig')
  })

  test('an expired temp loan does not drag you back after you switched away on purpose', async () => {
    login(tmpHome, 'tl_a', 'tok-a')
    saveProfile(tmpHome, 'tl-orig')
    login(tmpHome, 'tl_b', 'tok-b')
    saveProfile(tmpHome, 'tl-temp')
    login(tmpHome, 'tl_c', 'tok-c')
    saveProfile(tmpHome, 'tl-other')
    swapProfile(tmpHome, 'tl-orig')
    tempSwap(tmpHome, 'tl-temp', '10ms')
    swapProfile(tmpHome, 'tl-other') // the user moves on by hand
    await new Promise(r => setTimeout(r, 20))

    const res = checkTempExpiry(tmpHome)
    assert.equal(res.expired, true)
    assert.equal(res.revertedTo, null)
    assert.equal(currentProfile(tmpHome), 'tl-other') // left alone
    assert.equal(loadTempProfile(tmpHome), null) // but the loan is closed
    const auto = await autoCheckAndSwap(tmpHome, { config: { enabled: true, threshold: 95 }, cache: {} })
    assert.notEqual(auto.isTempRevert, true) // and auto check does not report a revert that never happened
  })

  const auditSetup = () => {
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'a')
    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'b')
  }

  test('audit: temp keeps an unsaved login and reports no revert to a deleted profile', async () => {
    auditSetup()
    login(tmpHome, 'c', 'tok-c')
    tempSwap(tmpHome, 'a', '10ms')
    const saved = listProfiles(tmpHome).find(n => !['a', 'b'].includes(n))
    assert.ok(saved, 'the unsaved login c was kept')
    assert.equal(loadTempProfile(tmpHome).originalProfile, saved)
    deleteProfile(tmpHome, saved, { purge: true })
    await new Promise(r => setTimeout(r, 20))
    assert.equal(checkTempExpiry(tmpHome).revertedTo, null)
  })

  test('audit: auto-return skips a primary without a token, but not one whose access token merely expired', async () => {
    auditSetup()
    login(tmpHome, 'dead', '')
    saveProfile(tmpHome, 'dead')
    const config = { enabled: true, threshold: 90, autoReturn: true }
    swapProfile(tmpHome, 'b')
    const res = await autoCheckAndSwap(tmpHome, { cache: {}, config: { ...config, primaryProfile: 'dead' } })
    assert.notEqual(res.to, 'dead')
    assert.equal(currentProfile(tmpHome), 'b')
    // an idle primary's access token has expired: Claude Code renews it, so the return still happens
    const f = path.join(tmpHome, '.config', 'claude-cli-profiles', 'a.json')
    const p = JSON.parse(fs.readFileSync(f, 'utf-8'))
    p.credentials = JSON.stringify({ claudeAiOauth: { accessToken: 'tok-a', refreshToken: 'r', expiresAt: Date.now() - 3600000 } })
    fs.writeFileSync(f, JSON.stringify(p))
    const back = await autoCheckAndSwap(tmpHome, { config: { ...config, primaryProfile: 'a' } })
    assert.equal(back.to, 'a')
  })

  test('audit: import-enc keeps the numeric auto settings whose default is null', async () => {
    auditSetup()
    saveAutoSwitchConfig(tmpHome, { ...loadAutoSwitchConfig(tmpHome), step: 20, forecast: 30, profiles: { a: 10 } })
    const file = path.join(tmpHome, 'b.enc')
    exportEncryptedProfiles(tmpHome, file, 'pw')
    const other = fs.mkdtempSync(path.join(os.tmpdir(), 'swap-imp-'))
    try {
      assert.equal(await runCli(['import-enc', file, '--password', 'pw'], other), 0)
      assert.equal(loadAutoSwitchConfig(other).step, 20)
      assert.equal(loadAutoSwitchConfig(other).forecast, 30)
      assert.deepEqual(loadAutoSwitchConfig(other).profiles, { a: 10 })
    } finally {
      fs.rmSync(other, { recursive: true, force: true })
    }
  })

  test('audit: undo keeps a login no profile holds', async () => {
    auditSetup()
    swapProfile(tmpHome, 'a')
    login(tmpHome, 'u', 'tok-u')
    assert.equal(await runCli(['undo'], tmpHome), 0)
    const dir = path.join(tmpHome, '.config', 'claude-cli-profiles')
    assert.ok(listProfiles(tmpHome).some(n => fs.readFileSync(path.join(dir, n + '.json'), 'utf-8').includes('tok-u')))
  })

  test('audit: add-token never takes a token as the name; --force trashes the old file and keeps its tags', async () => {
    assert.equal(await runCli(['add-token', '--force', 'sk-ant-oat01-x', 'w'], tmpHome), 0)
    assert.ok(listProfiles(tmpHome).includes('w'))
    assert.ok(!listProfiles(tmpHome).some(n => n.startsWith('sk-')))
    assert.equal(await runCli(['tag', 'w', 'corp'], tmpHome), 0)
    assert.equal(await runCli(['add-token', 'sk-ant-oat01-y', 'w', '--force'], tmpHome), 0)
    assert.deepEqual(getProfileTags(tmpHome, 'w'), ['corp'])
    const trash = path.join(tmpHome, '.config', 'claude-cli-profiles', '.trash')
    assert.equal(fs.readdirSync(trash).filter(f => f.startsWith('w.')).length, 1)
  })

  test('audit: a swap takes the cross-process lock, releases it, and breaks a stale one', () => {
    auditSetup()
    const lock = path.join(tmpHome, '.config', 'claude-cli-profiles', '.swap.lock')
    fs.writeFileSync(lock, '')
    const old = new Date(Date.now() - 60000)
    fs.utimesSync(lock, old, old) // left by a process that died mid-swap
    swapProfile(tmpHome, 'a')
    assert.equal(currentProfile(tmpHome), 'a')
    assert.ok(!fs.existsSync(lock))
    assert.ok(!listProfiles(tmpHome).includes('.swap'))
  })

  test('audit: a webhook test that reaches nothing is an error, not a success', async () => {
    saveWebhookConfig(tmpHome, { generic: 'http://127.0.0.1:9/hook' })
    await assert.rejects(testWebhook(tmpHome), /Webhook lỗi: generic/)
  })

  test('help command and empty args display full command usage guide', async () => {
    const help = formatHelpReport()
    assert.match(help, /Hướng dẫn sử dụng các lệnh/)
    assert.match(help, /\/profile list/)
    assert.match(help, /\/profile auto/)

    assert.equal(await runCli([], tmpHome), 0)
    assert.equal(await runCli(['help'], tmpHome), 0)
  })

  test('profile aliases: set, resolve, swap and CLI', async () => {
    login(tmpHome, 'w', 'tok-w')
    saveProfile(tmpHome, 'work-full-name')

    setAlias(tmpHome, 'w', 'work-full-name')
    const aliases = loadAliases(tmpHome)
    assert.equal(aliases.w, 'work-full-name')
    assert.equal(resolveProfileOrAlias(tmpHome, 'w'), 'work-full-name')
    assert.equal(resolveProfileOrAlias(tmpHome, 'nonexistent'), 'nonexistent')

    // Swap using alias
    login(tmpHome, 'other', 'tok-other')
    saveProfile(tmpHome, 'other')
    swapProfile(tmpHome, 'w')
    assert.equal(currentProfile(tmpHome), 'work-full-name')

    // CLI commands
    assert.equal(await runCli(['alias', 'wf', 'work-full-name'], tmpHome), 0)
    assert.equal(await runCli(['aliases'], tmpHome), 0)
    assert.equal(await runCli(['unalias', 'wf'], tmpHome), 0)
  })

  test('git branch binding: pattern matching and CLI', async () => {
    login(tmpHome, 'w', 'tok-w')
    saveProfile(tmpHome, 'work')
    login(tmpHome, 'p', 'tok-p')
    saveProfile(tmpHome, 'personal')

    const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-branch-'))
    assert.equal(matchBranchPattern('feat/*', 'feat/login'), true)
    assert.equal(matchBranchPattern('feat/*', 'main'), false)
    assert.equal(matchBranchPattern('work-*', 'work-123'), true)

    bindBranch(tmpHome, projectDir, 'feat/*', 'work')
    bindBranch(tmpHome, projectDir, 'main', 'personal')

    const boundFeat = getBoundBranchProfile(tmpHome, projectDir, 'feat/login')
    assert.equal(boundFeat.profile, 'work')
    const boundMain = getBoundBranchProfile(tmpHome, projectDir, 'main')
    assert.equal(boundMain.profile, 'personal')

    // CLI
    assert.equal(await runCli(['bind-branch', 'exp/*', 'work', projectDir], tmpHome), 0)
    assert.equal(await runCli(['branch-bindings'], tmpHome), 0)
    assert.equal(await runCli(['unbind-branch', 'exp/*', projectDir], tmpHome), 0)
  })

  test('quota burn-rate and exhaustion forecast', async () => {
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'worker')

    // Empty forecast
    const emptyF = calculateForecast(tmpHome, 'worker')
    assert.equal(emptyF.hasData, false)

    // Record two snapshots 1 hour apart with 10% increase
    recordUsageSnapshot(tmpHome, 'worker', 50)
    const histFile = path.join(tmpHome, '.config', 'claude-cli-profiles', '.usage-history.json')
    const data = JSON.parse(fs.readFileSync(histFile, 'utf-8'))
    data.worker[0].timestamp = Date.now() - 3600000
    data.worker.push({ timestamp: Date.now(), util5h: 60, util7d: null })
    fs.writeFileSync(histFile, JSON.stringify(data))

    const f = calculateForecast(tmpHome, 'worker', 90)
    assert.equal(f.hasData, true)
    assert.equal(f.currentUtil, 60)
    assert.equal(f.trend, 'increasing')
    assert.equal(f.burnRatePerHour, 10)
    assert.equal(f.minutesUntilThreshold, 180)

    const report = formatForecastReport(tmpHome)
    assert.match(report, /worker/)
    assert.equal(await runCli(['forecast'], tmpHome), 0)
  })

  test('interactive picker fallback in non-interactive mode', async () => {
    login(tmpHome, 'p1', 'tok-1')
    saveProfile(tmpHome, 'p1')
    login(tmpHome, 'p2', 'tok-2')
    saveProfile(tmpHome, 'p2')

    const res = await interactivePickProfile(tmpHome, { nonInteractive: true })
    assert.ok(res.selected === 'p1' || res.selected === 'p2')
    assert.equal(await runCli(['pick'], tmpHome), 0)
  })

  test('encrypted remote sync: setup, push and pull', async () => {
    login(tmpHome, 'sync1', 'tok-s1')
    saveProfile(tmpHome, 'sync_profile')

    const syncFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'claude-sync-')), 'sync.enc')
    const pushRes = syncPush(tmpHome, syncFile, 'mypassword')
    assert.equal(pushRes.count, 1)
    assert.ok(fs.existsSync(syncFile))

    // Pull into new home
    const newHome = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-synchome-'))
    const pullRes = syncPull(newHome, syncFile, 'mypassword')
    assert.ok(pullRes.added.includes('sync_profile'))

    // a directory target is one fixed file inside it, so push and pull on two machines meet at the same file
    const syncDir = path.dirname(syncFile)
    assert.equal(syncPush(tmpHome, syncDir, 'mypassword').path, path.join(syncDir, 'claude-swap.enc'))
    assert.ok(syncPull(fs.mkdtempSync(path.join(os.tmpdir(), 'claude-synchome-')), syncDir, 'mypassword', true).added.includes('sync_profile'))

    // CLI sync commands
    assert.equal(await runCli(['sync', 'setup', syncFile, '--password', 'mypassword'], tmpHome), 0)
    assert.equal(await runCli(['sync', 'status'], tmpHome), 0)
    assert.equal(await runCli(['sync', 'push', '--password', 'mypassword'], tmpHome), 0)
    assert.equal(loadSyncConfig(tmpHome).password, undefined) // never persisted

    // a password saved by an older version is used once, then scrubbed
    fs.writeFileSync(syncConfigFile(tmpHome), JSON.stringify({ targetPath: syncFile, password: 'mypassword' }))
    assert.equal(syncPush(tmpHome, null, '').count, 1)
    assert.equal(JSON.parse(fs.readFileSync(syncConfigFile(tmpHome), 'utf-8')).password, undefined)

    // the env var works end-to-end, so the password need not appear on the command line
    process.env.CLAUDE_SWAP_PASSWORD = 'mypassword'
    try {
      assert.equal(await runCli(['sync', 'pull', syncFile, '--force'], newHome), 0)
    } finally {
      delete process.env.CLAUDE_SWAP_PASSWORD
    }
  })

  test('secrets stay off the command line: password sources and Keychain stdin command', () => {
    assert.equal(readPasswordArg(['export', 'f', '--password-stdin'], () => 'from-stdin\n'), 'from-stdin')
    assert.equal(readPasswordArg(['export', 'f', '--password', 'p1']), 'p1')
    process.env.CLAUDE_SWAP_PASSWORD = 'from-env'
    try {
      assert.equal(readPasswordArg(['export', 'f']), 'from-env')
      assert.equal(readPasswordArg(['export', 'f', '--password', 'p1']), 'p1')
    } finally {
      delete process.env.CLAUDE_SWAP_PASSWORD
    }

    // a bare --password does not swallow the next flag or count as a path value
    assert.deepEqual(positionalArgs(['sync', 'push', '--password', 'pw', '/tmp/b.enc'], 2), ['/tmp/b.enc'])
    assert.deepEqual(positionalArgs(['sync', 'push', '/tmp/b.enc', '--password', '--force'], 2), ['/tmp/b.enc'])
    assert.equal(readPasswordArg(['sync', 'push', '--password', '--force']), '')
    assert.throws(() => keychainWriteCommand('evil" -s "x', 'me', 'data'), /Keychain/)

    const secret = '{"claudeAiOauth":{"accessToken":"sk-ant-oat01-SECRET"}}'
    const line = keychainWriteCommand('Claude Code-credentials', 'me', secret)
    assert.ok(!line.includes('SECRET')) // hex-encoded, sent on stdin
    const hex = line.match(/-X "([0-9a-f]+)"/)[1]
    assert.equal(Buffer.from(hex, 'hex').toString('utf-8'), secret)
    assert.match(line, /^add-generic-password -U -a "me" -s "Claude Code-credentials" -X "[0-9a-f]+"\n$/)
  })

  test('model affinity: assign, list, apply and CLI', async () => {
    login(tmpHome, 'op', 'tok-op')
    saveProfile(tmpHome, 'opus_heavy')
    login(tmpHome, 'so', 'tok-so')
    saveProfile(tmpHome, 'sonnet_fast')

    setModelAffinity(tmpHome, 'opus', 'opus_heavy')
    setModelAffinity(tmpHome, 'sonnet', 'sonnet_fast')

    const map = loadModelAffinity(tmpHome)
    assert.equal(map.opus, 'opus_heavy')
    assert.equal(map.sonnet, 'sonnet_fast')

    // CLI commands
    assert.equal(await runCli(['affinity', 'opus', 'opus_heavy'], tmpHome), 0)
    assert.equal(await runCli(['affinities'], tmpHome), 0)
    assert.equal(await runCli(['affinity', 'apply', 'opus'], tmpHome), 0)
    assert.equal(currentProfile(tmpHome), 'opus_heavy')
    assert.equal(await runCli(['unaffinity', 'opus'], tmpHome), 0)
  })

  test('profile cleanup and duplicate detection', async () => {
    login(tmpHome, 'same_user', 'tok-1')
    saveProfile(tmpHome, 'p_work')
    login(tmpHome, 'same_user', 'tok-2')
    saveProfile(tmpHome, 'p_work_clone')

    const analysis = analyzeProfilesForCleanup(tmpHome)
    assert.equal(analysis.duplicates.length, 1)
    assert.equal(analysis.duplicates[0].profiles.length, 2)

    const report = formatCleanupReport(analysis)
    assert.match(report, /p_work/)
    assert.match(report, /p_work_clone/)

    assert.equal(await runCli(['cleanup'], tmpHome), 0)
    assert.equal(await runCli(['cleanup', '--force'], tmpHome), 0)
  })

  test('bilingual language support: setLanguage, loadLanguage and formatHelpReport', async () => {
    // Default language is 'vi'
    assert.equal(loadLanguage(tmpHome), 'vi')

    // Switch to English
    assert.equal(setLanguage(tmpHome, 'en'), 'en')
    assert.equal(loadLanguage(tmpHome), 'en')

    // formatHelpReport in English
    const helpEn = formatHelpReport(false, 'en')
    assert.match(helpEn, /Command Usage Guide/)
    assert.match(helpEn, /Profile Management & Switching:/)
    assert.match(helpEn, /\/profile lang \[vi\|en\]/)

    // Switch to Vietnamese
    assert.equal(setLanguage(tmpHome, 'vi'), 'vi')
    assert.equal(loadLanguage(tmpHome), 'vi')

    const helpVi = formatHelpReport(false, 'vi')
    assert.match(helpVi, /Hướng dẫn sử dụng các lệnh/)

    // CLI lang commands
    assert.equal(await runCli(['lang'], tmpHome), 0)
    assert.equal(await runCli(['lang', 'en'], tmpHome), 0)
    assert.equal(loadLanguage(tmpHome), 'en')
    assert.equal(await runCli(['language', 'vi'], tmpHome), 0)
    assert.equal(loadLanguage(tmpHome), 'vi')

    // Invalid language throws / exits 1
    assert.throws(() => setLanguage(tmpHome, 'fr'), /Ngôn ngữ không được hỗ trợ/)
    assert.equal(await runCli(['lang', 'invalid'], tmpHome), 1)

    // Check empty reports in English
    assert.equal(profileListReport(tmpHome, false, 'en'), 'No profiles found. Create one with: /profile new <name>')
    assert.equal(formatCooldowns(tmpHome, null, 'en'), 'No profiles found.')
    assert.equal(formatForecastReport(tmpHome, 'en'), 'No profiles found.')
    assert.match(formatCleanupReport({ duplicates: [], expiredTokens: [], corruptFiles: [] }, false, 'en'), /Awesome/)
  })

  test('disabled profiles: exclude from auto-switch rotation and CLI', async () => {
    login(tmpHome, 'p1', 'tok-1')
    saveProfile(tmpHome, 'p1')
    login(tmpHome, 'p2', 'tok-2')
    saveProfile(tmpHome, 'p2')

    assert.equal(isProfileDisabled(tmpHome, 'p1'), false)
    disableProfile(tmpHome, 'p1')
    assert.equal(isProfileDisabled(tmpHome, 'p1'), true)
    assert.deepEqual(loadDisabledProfiles(tmpHome), ['p1'])

    // /profile list shows disabled badge
    const listOut = profileListReport(tmpHome, false)
    assert.match(listOut, /\(disabled\)/)

    // Re-enable
    enableProfile(tmpHome, 'p1')
    assert.equal(isProfileDisabled(tmpHome, 'p1'), false)

    // CLI commands
    assert.equal(await runCli(['disable', 'p2'], tmpHome), 0)
    assert.equal(isProfileDisabled(tmpHome, 'p2'), true)
    assert.equal(await runCli(['disabled'], tmpHome), 0)
    assert.equal(await runCli(['disabled', '--json'], tmpHome), 0)
    assert.equal(await runCli(['enable', 'p2'], tmpHome), 0)
    assert.equal(isProfileDisabled(tmpHome, 'p2'), false)
  })

  test('loginSetupToken: runs claude setup-token, then saves the pasted token', async () => {
    const calls = []
    const spawn = (bin, args, opts) => (calls.push([bin, args, opts.stdio]), { status: 0 })
    const res = await loginSetupToken(tmpHome, 'year-tok', { spawn, ask: async () => ' sk-ant-oat01-yearxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx \n' })
    assert.deepEqual(calls, [['claude', ['setup-token'], 'inherit']])
    assert.equal(res.type, 'oauth_token')
    assert.match(JSON.parse(fs.readFileSync(res.path, 'utf-8')).credentials, /sk-ant-oat01-year/)
    await assert.rejects(loginSetupToken(tmpHome, 'x', { spawn: () => ({ status: 1 }), ask: async () => 'tok' }))
    await assert.rejects(loginSetupToken(tmpHome, 'x', { spawn, ask: async () => '  ' }))
    assert.ok(!listProfiles(tmpHome).includes('x'))
    await assert.rejects(loginSetupToken(tmpHome, 'x', { spawn: () => ({ status: null, signal: 'SIGTERM' }), ask: async () => 'sk-ant-oat01-z' }))
    await assert.rejects(loginSetupToken(tmpHome, 'x', { spawn, ask: async () => '-' })) // never reads stdin
    calls.length = 0 // a taken name is refused before the browser login
    await assert.rejects(loginSetupToken(tmpHome, 'year-tok', { spawn, ask: async () => 'sk-ant-oat01-y' }), /đã tồn tại/)
    assert.deepEqual(calls, [])
  })

  test('hotWindow compares the raw %, not the rounded one; git branch comes from .git/HEAD, worktrees too', () => {
    assert.equal(hotWindow([{ name: '5h', pct: 80, raw: 79.6 }]), undefined)
    assert.equal(hotWindow([{ name: '5h', pct: 80, raw: 80 }]).name, '5h')
    const repo = path.join(tmpHome, 'repo')
    fs.mkdirSync(path.join(repo, '.git'), { recursive: true })
    fs.writeFileSync(path.join(repo, '.git', 'HEAD'), 'ref: refs/heads/feat/x\n')
    fs.mkdirSync(path.join(repo, 'sub'))
    assert.equal(getCurrentGitBranch(path.join(repo, 'sub')), 'feat/x')
    const wt = path.join(tmpHome, 'wt')
    fs.mkdirSync(path.join(repo, '.git', 'worktrees', 'wt'), { recursive: true })
    fs.writeFileSync(path.join(repo, '.git', 'worktrees', 'wt', 'HEAD'), 'ref: refs/heads/hotfix\n')
    fs.mkdirSync(wt)
    fs.writeFileSync(path.join(wt, '.git'), `gitdir: ${path.join(repo, '.git', 'worktrees', 'wt')}\n`)
    assert.equal(getCurrentGitBranch(wt), 'hotfix')
  })

  test('2.1 audit: token input, API key and 403 ranking, run logout and save --force keep tokens', async () => {
    // a word is not a token; a wrapped token loses its line break; a split token never names the profile
    assert.equal(await runCli(['add-token', 'work'], tmpHome), 1)
    assert.equal(await runCli(['add-token', 'sk-ant-oat01-a', 'b', 'c'], tmpHome), 1)
    const wrapped = addTokenProfile(tmpHome, 'sk-ant-oat01-ab\ncd', 'tok')
    assert.match(JSON.parse(fs.readFileSync(wrapped.path, 'utf-8')).credentials, /"sk-ant-oat01-abcd"/)
    addTokenProfile(tmpHome, 'sk-ant-api03-k', 'key')

    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'sub')
    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'cur')
    // the API key and the setup-token (quota endpoint says 403) both read as 0%: the subscription at 30% wins
    const cache = {
      'sub|a@example.com': { limits: [['5 giờ', 30, '']] },
      'tok|tok@token.local': { at: Date.now() / 1000, note: 'lỗi HTTP 403 (token không có quyền xem quota, vd token setup-token)' },
    }
    const config = { enabled: true, threshold: 95, safeguardThreshold: null }
    assert.equal(findNextProfile(tmpHome, { config, cache }), 'sub')
    // unknown usage still beats per-token billing
    cache['sub|a@example.com'] = { limits: [['5 giờ', 99, '']] }
    assert.equal(findNextProfile(tmpHome, { config, cache }), 'tok')

    // a token profile saved before scopes were written gets them on the live file at swap
    const legacy = path.join(tmpHome, '.config', 'claude-cli-profiles', 'legacy.json')
    fs.writeFileSync(legacy, JSON.stringify({
      claude_json: { oauthAccount: { emailAddress: 'l@token.local', accountUuid: 'token-account-1' } },
      credentials: JSON.stringify({ claudeAiOauth: { accessToken: 'sk-ant-oat01-legacy', expiresAt: Date.now() + 1e9 } }),
      tags: [],
    }))
    swapProfile(tmpHome, 'legacy', { force: true })
    const liveCred = JSON.parse(fs.readFileSync(path.join(tmpHome, '.claude', '.credentials.json'), 'utf-8'))
    assert.deepEqual(liveCred.claudeAiOauth.scopes, ['user:inference'])
    login(tmpHome, 'b', 'tok-b')

    // a logout inside a `run` session leaves null tokens: the saved login stays
    const sDir = path.join(tmpHome, 'sess')
    fs.mkdirSync(sDir)
    fs.writeFileSync(path.join(sDir, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: null, refreshToken: null } }))
    syncSessionBack(tmpHome, 'cur', sDir)
    assert.match(fs.readFileSync(profilePath(tmpHome, 'cur'), 'utf-8'), /tok-b/)

    // save --force over another account's profile puts the old one in the trash
    saveProfile(tmpHome, 'sub', true)
    const trash = path.join(tmpHome, '.config', 'claude-cli-profiles', '.trash')
    assert.ok(fs.readdirSync(trash).some(f => f.startsWith('sub.')))
  })

  test('setup-token care: compat check, doctor once per version, verify probe, expiry days, run env and salvage', async () => {
    const tok = 'sk-ant-oat01-' + 'z'.repeat(95)
    addTokenProfile(tmpHome, tok, 'yr')
    // the fake claude: logged in only when the credentials carry scopes (the 2.1 rule)
    const calls = []
    const spawn = (bin, args, opts) => {
      calls.push(args.join(' '))
      if (args[0] === '--version') return { status: 0, stdout: '2.1.354 (Claude Code)\n' }
      const raw = fs.readFileSync(path.join(opts.env.CLAUDE_CONFIG_DIR, '.credentials.json'), 'utf-8')
      assert.ok(!raw.includes(tok)) // auth status refreshes an expired token: a real one would be spent
      const cred = JSON.parse(raw)
      return { status: 0, stdout: JSON.stringify({ loggedIn: Array.isArray(cred.claudeAiOauth.scopes) }) }
    }
    // a profile saved before scopes existed still reads as logged in: the check writes what a swap would
    const f = profilePath(tmpHome, 'yr')
    const p = JSON.parse(fs.readFileSync(f, 'utf-8'))
    p.credentials = JSON.stringify({ claudeAiOauth: { accessToken: tok, expiresAt: Date.now() + 20 * 86400000 } })
    fs.writeFileSync(f, JSON.stringify(p))
    assert.deepEqual(compatCheck(tmpHome, spawn), { version: '2.1.354', rows: [{ name: 'yr', loggedIn: true }] })

    // once per version; a version that cannot read a login says so
    assert.equal(autoDoctor(tmpHome, spawn), '')
    calls.length = 0
    assert.equal(autoDoctor(tmpHome, spawn), '')
    assert.deepEqual(calls, ['--version'])
    const loggedOut = (bin, args) => ({ status: 0, stdout: args[0] === '--version' ? '2.2.0' : '{"loggedIn":false}' })
    assert.match(autoDoctor(tmpHome, loggedOut), /2\.2\.0.*yr/)

    // verify asks the token itself, not the quota endpoint
    const rows = await verifyProfiles(tmpHome, ['yr'], async () => { throw Object.assign(new Error('x'), { status: 403 }) }, t => ({ ok: t === tok }))
    assert.equal(rows[0].status, 'ok')

    // the one-year expiry is the end of the login
    assert.equal(profilePlan(tmpHome, 'yr').tokenDays, 19)

    // run: the token goes in CLAUDE_CODE_OAUTH_TOKEN
    const out = path.join(tmpHome, 'env.txt')
    const script = `require('fs').writeFileSync(${JSON.stringify(out)}, process.env.CLAUDE_CODE_OAUTH_TOKEN || '')`
    assert.equal(runSession(tmpHome, 'yr', [process.execPath, '-e', script]), 0)
    assert.equal(fs.readFileSync(out, 'utf-8'), tok)

    // a run killed before its sync-back left a newer refresh token in the session dir: the next run keeps it
    login(tmpHome, 'r', 'tok-r')
    saveProfile(tmpHome, 'rp')
    const rp = profilePath(tmpHome, 'rp')
    const d = JSON.parse(fs.readFileSync(rp, 'utf-8'))
    d.credentials = JSON.stringify({ claudeAiOauth: { accessToken: 'tok-old', refreshToken: 'rt-old', expiresAt: 1000 } })
    fs.writeFileSync(rp, JSON.stringify(d))
    login(tmpHome, 'other', 'tok-other')
    const sd = sessionDir(tmpHome, 'rp')
    fs.mkdirSync(sd, { recursive: true })
    fs.writeFileSync(path.join(sd, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'tok-new', refreshToken: 'rt-new', expiresAt: 2000 } }))
    assert.equal(runSession(tmpHome, 'rp', [process.execPath, '-e', '0']), 0)
    assert.match(fs.readFileSync(rp, 'utf-8'), /rt-new/)
  })

  test('relogin in the profile session, background verify, one login-lost alert a day', async () => {
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'ra')
    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'rb')
    // the live account is not logged in a second time here
    assert.equal(reloginProfile(tmpHome, 'rb', () => assert.fail('no login')).state, 'current')

    // a browser login inside the session lands in the profile; the live login is untouched
    const as = account => (bin, args, opts) => {
      assert.deepEqual(args, ['auth', 'login', '--email', 'a@example.com'])
      fs.writeFileSync(path.join(opts.env.CLAUDE_CONFIG_DIR, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: `${account}@example.com`, accountUuid: `uuid-${account}` } }))
      fs.writeFileSync(path.join(opts.env.CLAUDE_CONFIG_DIR, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: `tok-${account}2`, refreshToken: 'rt2', expiresAt: Date.now() + 3600000 } }))
      return { status: 0 }
    }
    assert.equal(reloginProfile(tmpHome, 'ra', as('a')).state, 'ok')
    assert.match(fs.readFileSync(profilePath(tmpHome, 'ra'), 'utf-8'), /tok-a2/)
    assert.match(fs.readFileSync(path.join(tmpHome, '.claude', '.credentials.json'), 'utf-8'), /tok-b/)
    // another account typed in the browser is not saved under this name
    assert.equal(reloginProfile(tmpHome, 'ra', as('c')).state, 'other')
    assert.doesNotMatch(fs.readFileSync(profilePath(tmpHome, 'ra'), 'utf-8'), /tok-c2/)

    const spawned = []
    assert.equal(maybeAutoVerify(tmpHome, (cmd, args) => spawned.push(args.slice(1).join(' '))), true)
    assert.equal(maybeAutoVerify(tmpHome, () => assert.fail('ran just now')), false)
    assert.deepEqual(spawned, ['verify --alert'])

    assert.match(alertLoginLost(tmpHome, ['ra']), /relogin ra/)
    assert.equal(alertLoginLost(tmpHome, ['ra']), '') // once a day
  })

  test('addTokenProfile: register from API key and OAuth token directly', async () => {
    // API key registration
    const apiRes = addTokenProfile(tmpHome, 'sk-ant-api03-secret-key-123', 'my-api-profile')
    assert.equal(apiRes.name, 'my-api-profile')
    assert.equal(apiRes.type, 'api_key')
    assert.ok(listProfiles(tmpHome).includes('my-api-profile'))

    const saved = JSON.parse(fs.readFileSync(apiRes.path, 'utf-8'))
    assert.equal(saved.claude_json.primaryApiKey, 'sk-ant-api03-secret-key-123')

    // OAuth token registration with auto-generated name
    const oauthRes = addTokenProfile(tmpHome, 'sk-ant-oat01-my-oauth-token', null, { email: 'custom@domain.com' })
    assert.equal(oauthRes.type, 'oauth_token')
    assert.equal(oauthRes.email, 'custom@domain.com')
    assert.ok(oauthRes.name.startsWith('token-'))

    const savedOauth = JSON.parse(fs.readFileSync(oauthRes.path, 'utf-8'))
    assert.equal(savedOauth.claude_json.oauthAccount.emailAddress, 'custom@domain.com')
    assert.match(savedOauth.credentials, /sk-ant-oat01-my-oauth-token/)
    // Claude Code 2.1+ treats a block without user:inference as logged out
    assert.deepEqual(JSON.parse(savedOauth.credentials).claudeAiOauth.scopes, ['user:inference'])
    // an older token profile (no scopes) gets them when written; a /login block keeps its own
    const old = JSON.stringify({ claudeAiOauth: { accessToken: 'sk-ant-oat01-x', expiresAt: 1 } })
    assert.deepEqual(JSON.parse(withTokenScopes(old)).claudeAiOauth.scopes, ['user:inference'])
    const full = JSON.stringify({ claudeAiOauth: { accessToken: 'a', refreshToken: 'r' } })
    assert.equal(withTokenScopes(full), full)

    // CLI command
    assert.equal(await runCli(['add-token', 'sk-ant-api03-cli-token', 'cli-api'], tmpHome), 0)
    assert.ok(listProfiles(tmpHome).includes('cli-api'))
  })

  test('isolated session: prepareSession, syncSessionBack and environment directory', async () => {
    login(tmpHome, 'session_user', 'tok-session')
    saveProfile(tmpHome, 'session-acc')

    const sDir = prepareSession(tmpHome, 'session-acc')
    assert.ok(fs.existsSync(sDir))
    assert.ok(fs.existsSync(path.join(sDir, '.claude.json')))
    assert.ok(fs.existsSync(path.join(sDir, '.credentials.json'))) // CLAUDE_CONFIG_DIR/.credentials.json is what Claude Code reads

    // Simulate token refresh during the isolated session
    const refreshedCreds = JSON.stringify({ claudeAiOauth: { accessToken: 'new-refreshed-token' } })
    fs.writeFileSync(path.join(sDir, '.credentials.json'), refreshedCreds)

    syncSessionBack(tmpHome, 'session-acc', sDir)
    const updated = JSON.parse(fs.readFileSync(profilePath(tmpHome, 'session-acc'), 'utf-8'))
    assert.equal(updated.credentials, refreshedCreds)
  })

  test('swap keeps the live MCP logins instead of the profile snapshot', () => {
    const creds = (token, mcp) => JSON.stringify({ claudeAiOauth: { accessToken: token }, mcpOAuth: { srv: { accessToken: mcp } } })
    const credFile = path.join(tmpHome, '.claude', '.credentials.json')
    login(tmpHome, 'mcp_a', 'tok-a')
    fs.writeFileSync(credFile, creds('tok-a', 'old-mcp'))
    saveProfile(tmpHome, 'mcp-a')
    login(tmpHome, 'mcp_b', 'tok-b')
    fs.writeFileSync(credFile, creds('tok-b', 'old-mcp'))
    saveProfile(tmpHome, 'mcp-b')
    fs.writeFileSync(credFile, creds('tok-b', 'fresh-mcp')) // MCP re-authenticated while on mcp-b

    swapProfile(tmpHome, 'mcp-a')
    const live = JSON.parse(fs.readFileSync(credFile, 'utf-8'))
    assert.equal(live.claudeAiOauth.accessToken, 'tok-a') // account follows the profile
    assert.equal(live.mcpOAuth.srv.accessToken, 'fresh-mcp') // MCP logins follow the machine
    // unparsable or MCP-less input falls back to the profile as-is
    assert.equal(keepLiveMcpOAuth('not json', '{"a":1}'), '{"a":1}')
    assert.equal(keepLiveMcpOAuth('{"x":1}', '{"a":1}'), '{"a":1}')
  })

  test('run session shares skills, settings and memory with the real config dir', () => {
    const real = path.join(tmpHome, '.claude')
    fs.mkdirSync(path.join(real, 'skills'), { recursive: true })
    fs.writeFileSync(path.join(real, 'settings.json'), '{"x":1}')
    login(tmpHome, 'share_user', 'tok-share')
    saveProfile(tmpHome, 'share-acc')

    const sDir = prepareSession(tmpHome, 'share-acc')
    assert.equal(fs.readFileSync(path.join(sDir, 'settings.json'), 'utf-8'), '{"x":1}')
    assert.ok(fs.lstatSync(path.join(sDir, 'skills')).isSymbolicLink())
    assert.ok(!fs.existsSync(path.join(sDir, 'agents'))) // absent in the real dir, so nothing to link
    assert.notEqual(
      fs.realpathSync(path.join(sDir, '.credentials.json')),
      fs.realpathSync(path.join(real, '.credentials.json'))
    ) // credentials stay per profile
    prepareSession(tmpHome, 'share-acc') // second run must not fail on existing links
  })

  test('rename moves the profile and everything that points at it', async () => {
    login(tmpHome, 'rn_a', 'tok-a')
    saveProfile(tmpHome, 'old-name')
    login(tmpHome, 'rn_b', 'tok-b')
    saveProfile(tmpHome, 'other')
    swapProfile(tmpHome, 'old-name')
    const repo = path.join(tmpHome, 'repo')
    fs.mkdirSync(repo)
    setAlias(tmpHome, 'o', 'old-name')
    bindProfile(tmpHome, repo, 'old-name')
    bindBranch(tmpHome, repo, 'feat/*', 'old-name')
    disableProfile(tmpHome, 'old-name')
    setBudgetLimit(tmpHome, 'old-name', 50)
    saveAutoSwitchConfig(tmpHome, { ...loadAutoSwitchConfig(tmpHome), order: ['other', 'old-name'], primaryProfile: 'old-name' })
    swapProfile(tmpHome, 'other')
    swapProfile(tmpHome, 'old-name')
    const cacheFile = path.join(tmpHome, '.config', 'claude-cli-profiles', '.usage-cache.json')
    fs.writeFileSync(cacheFile, JSON.stringify({ 'old-name|rn_a@example.com': { limits: [] }, 'other|rn_b@example.com': { limits: [] } }))

    assert.throws(() => renameProfile(tmpHome, 'old-name', 'other'), /đã tồn tại/)
    assert.throws(() => renameProfile(tmpHome, 'old-name', 'o'), /alias/)
    assert.throws(() => renameProfile(tmpHome, 'old-name', 'bad name'), /không hợp lệ/)
    assert.throws(() => renameProfile(tmpHome, 'nope', 'x'), /Không có profile/)

    assert.deepEqual(renameProfile(tmpHome, 'old-name', 'new-name'), { from: 'old-name', to: 'new-name' })
    assert.ok(!fs.existsSync(profilePath(tmpHome, 'old-name')))
    assert.deepEqual(listProfiles(tmpHome).sort(), ['new-name', 'other'])
    assert.equal(currentProfile(tmpHome), 'new-name')
    assert.equal(loadAliases(tmpHome).o, 'new-name')
    assert.equal(Object.values(loadProjectBindings(tmpHome))[0], 'new-name')
    assert.equal(fs.readFileSync(path.join(repo, '.claude-profile'), 'utf-8').trim(), 'new-name')
    assert.equal(Object.values(loadBranchBindings(tmpHome))[0][0].profile, 'new-name')
    assert.deepEqual(loadDisabledProfiles(tmpHome), ['new-name'])
    assert.deepEqual(Object.keys(loadBudgetConfig(tmpHome).limits), ['new-name'])
    const auto = loadAutoSwitchConfig(tmpHome)
    assert.deepEqual(auto.order, ['other', 'new-name'])
    assert.equal(auto.primaryProfile, 'new-name')
    assert.ok(loadSwapHistory(tmpHome).every(h => h.from !== 'old-name' && h.to !== 'old-name'))
    assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(cacheFile, 'utf-8'))).sort(), ['new-name|rn_a@example.com', 'other|rn_b@example.com'])
    assert.equal(undoSwap(tmpHome).to, 'other') // history still resolves after the rename
    assert.equal(await runCli(['rename', 'new-name', 'final', '--no-color'], tmpHome), 0)
    assert.equal(await runCli(['rename', 'final'], tmpHome), 1) // missing the new name
  })

  test('rename survives corrupt state files and a stale session dir', () => {
    login(tmpHome, 'cs_a', 'tok-a')
    saveProfile(tmpHome, 'cs-old')
    const dir = path.join(tmpHome, '.config', 'claude-cli-profiles')
    fs.writeFileSync(path.join(dir, '.aliases.json'), '{ not json')
    fs.mkdirSync(path.join(dir, '.sessions', 'cs-new'), { recursive: true })
    fs.writeFileSync(path.join(dir, '.sessions', 'cs-new', 'stale'), 'x')
    prepareSession(tmpHome, 'cs-old')
    renameProfile(tmpHome, 'cs-old', 'cs-new')
    assert.equal(fs.readFileSync(path.join(dir, '.aliases.json'), 'utf-8'), '{ not json') // left untouched
    assert.ok(!fs.existsSync(path.join(dir, '.sessions', 'cs-new', 'stale')))
    assert.ok(fs.existsSync(path.join(dir, '.sessions', 'cs-new', '.credentials.json')))
    renameProfile(tmpHome, 'cs-new', 'CS-new') // case-only change
    assert.deepEqual(listProfiles(tmpHome).filter(n => /cs-new/i.test(n)), ['CS-new'])
  })

  test('rename carries the isolated run session along', () => {
    login(tmpHome, 'rs_a', 'tok-a')
    saveProfile(tmpHome, 'sess-old')
    const oldDir = prepareSession(tmpHome, 'sess-old')
    renameProfile(tmpHome, 'sess-old', 'sess-new')
    assert.ok(!fs.existsSync(oldDir))
    assert.ok(fs.existsSync(path.join(sessionDir(tmpHome, 'sess-new'), '.credentials.json')))
  })

  test('undo goes back to the profile before the last swap, and again', () => {
    login(tmpHome, 'u_a', 'tok-a')
    saveProfile(tmpHome, 'un-a')
    login(tmpHome, 'u_b', 'tok-b')
    saveProfile(tmpHome, 'un-b')
    assert.throws(() => undoSwap(tmpHome), /Không có lần chuyển/) // nothing swapped yet

    swapProfile(tmpHome, 'un-a')
    assert.deepEqual(undoSwap(tmpHome), { from: 'un-a', to: 'un-b' })
    assert.equal(currentProfile(tmpHome), 'un-b')
    assert.equal(undoSwap(tmpHome).to, 'un-a') // undo is itself a swap, so it toggles
    assert.equal(loadSwapHistory(tmpHome)[0].reason, 'undo')
  })

  test('forecast counts from the last measurement and drops a stale warning', () => {
    login(tmpHome, 'fs_a', 'tok-a')
    saveProfile(tmpHome, 'fs')
    const now = Date.now()
    const min = 60000
    const hist = (t1, u1, t2, u2) => ({ fs: [{ timestamp: now - t1 * min, util5h: u1 }, { timestamp: now - t2 * min, util5h: u2 }] })
    // 40% -> 83% in 60 min = 43%/h; 12% left to 95 = 16.7 min after the last reading
    const fresh = calculateForecast(tmpHome, 'fs', 95, hist(65, 40, 5, 83))
    assert.equal(fresh.minutesUntilThreshold, 12) // 16.7 - 5 min already elapsed (away from a .5 rounding edge)
    assert.equal(fresh.stale, false)
    // the same numbers measured an hour ago: the threshold has long passed, but the data is stale
    const old = calculateForecast(tmpHome, 'fs', 95, hist(125, 40, 65, 80))
    assert.equal(old.stale, true)
    assert.equal(old.minutesUntilThreshold, 0)
    assert.match(old.message, /Số liệu đã cũ/)
    fs.writeFileSync(usageHistoryFile(tmpHome), JSON.stringify(hist(125, 40, 65, 80)))
    assert.equal(forecastWarning(tmpHome), '') // no scary "~0p" from yesterday's numbers
    fs.writeFileSync(usageHistoryFile(tmpHome), JSON.stringify(hist(65, 40, 5, 83)))
    assert.equal(forecastWarning(tmpHome), '⚠ 5h ~12p')
  })

  test('forecastWarning only speaks when the threshold is minutes away', () => {
    login(tmpHome, 'f_a', 'tok-a')
    saveProfile(tmpHome, 'fc')
    const now = Date.now()
    const write = (a, b) => fs.writeFileSync(usageHistoryFile(tmpHome), JSON.stringify({ fc: [
      { timestamp: now - 3600000, util5h: a, util7d: 0 },
      { timestamp: now, util5h: b, util7d: 0 },
    ] }))
    write(40, 90) // +50%/h, 5% left to 95: ~6 minutes
    assert.match(forecastWarning(tmpHome), /^⚠ 5h ~\d+p$/)
    write(10, 20) // far from the threshold
    assert.equal(forecastWarning(tmpHome), '')
    write(90, 50) // cooling down
    assert.equal(forecastWarning(tmpHome), '')
  })

  test('doctor counts MCP logins and flags the ones that cannot renew', () => {
    login(tmpHome, 'd_a', 'tok-a')
    fs.writeFileSync(path.join(tmpHome, '.claude', '.credentials.json'), JSON.stringify({
      claudeAiOauth: { accessToken: 'tok-a' },
      mcpOAuth: {
        ok: { accessToken: 'x', expiresAt: Date.now() + 1e6, refreshToken: 'r' },
        renewable: { accessToken: 'x', expiresAt: 1, refreshToken: 'r' },
        dead: { accessToken: 'x', expiresAt: 1 },
      },
    }))
    saveProfile(tmpHome, 'doc')
    const p = diagnoseProfiles(tmpHome).profiles.find(x => x.name === 'doc')
    assert.deepEqual(p.mcp, { total: 3, expired: 1 })
    assert.equal(p.status, 'warn')
    assert.match(formatDiagnostics({ profiles: [p] }), /MCP: 3 đăng nhập, 1 hết hạn/)
  })

  test('statusline text shows both windows with reset times, and on/off hides it', async () => {
    login(tmpHome, 'sl_a', 'tok-a')
    saveProfile(tmpHome, 'sl')
    const soon = new Date(Date.now() + 2 * 3600000 + 60000).toISOString()
    const later = new Date(Date.now() + 3 * 86400000 + 5400000).toISOString()
    writeFreshCache(path.join(tmpHome, '.config', 'claude-cli-profiles', '.usage-cache.json'), {
      'sl|sl_a@example.com': { limits: [['5 giờ', 34, '', soon], ['7 ngày', 90, '', later]] },
    })
    const text = statusLineText(tmpHome)
    // a hot 7d window also shows its budget until the reset: 10% over ~3d1h
    assert.match(text, /^● sl │ 5h \[███░░░░░\] 34% ⏳2h0\dm │ 7d \[███████░\] 90%🔥 ⏳3d1h │ 7d ≈0\.1%\/h$/)
    assert.equal(isStatuslineEnabled(tmpHome), true)

    assert.equal(await runCli(['statusline', 'off'], tmpHome), 0)
    assert.equal(statusLineText(tmpHome), '')
    assert.equal(await runCli(['statusline', 'toggle'], tmpHome), 0) // off -> on
    assert.equal(isStatuslineEnabled(tmpHome), true)
    assert.match(statusLineText(tmpHome), /^● sl/)
  })

  test('coloured output sticks to the SGR codes the host is known to draw', async () => {
    login(tmpHome, 'k_a', 'tok-a')
    saveProfile(tmpHome, 'k1')
    writeFreshCache(path.join(tmpHome, '.config', 'claude-cli-profiles', '.usage-cache.json'), {
      'k1|k_a@example.com': { limits: [['5 giờ', 85, ''], ['7 ngày', 10, '']] },
    })
    const lines = ["❌ Lỗi: 'x'", '✨ ok', '⚠️ w', 'ℹ️ i', '📜 Lịch sử:', '• 1 | 👤 [manual] a ➔ b', 'BẬT TẮT 55%', '🏷️ t']
    const out = [profileListReport(tmpHome, true), await usageReport(tmpHome, async () => ({}), false, true), ...lines.map(colorizeLine)].join('\n')
    // the host printed `[37m` and `[38;5;248m` as text; only these were seen drawn properly
    const seen = new Set(['0', '1;31', '1;32', '1;33', '1;36', '1;37', '36', '90', '1;38;5;208', '38;5;240'])
    const used = new Set([...out.matchAll(/\x1b\[([0-9;]*)m/g)].map(m => m[1]))
    assert.deepEqual([...used].filter(c => !seen.has(c)), [])
  })

  test('a limit with no reset time shows a dash, not a huge countdown', () => {
    login(tmpHome, 'nr_a', 'tok-a')
    saveProfile(tmpHome, 'nr')
    writeFreshCache(path.join(tmpHome, '.config', 'claude-cli-profiles', '.usage-cache.json'), {
      'nr|nr_a@example.com': { limits: [['5 giờ', 10, ''], ['7 ngày', 20, '']] },
    })
    assert.doesNotMatch(profileListReport(tmpHome, false), /\d{6,}/)
    assert.equal(statusLineText(tmpHome), '● nr │ 5h [█░░░░░░░] 10% │ 7d [██░░░░░░] 20%')
  })

  test('statusline modes: band by default, plain line on request, ansi uses only drawable codes', async () => {
    login(tmpHome, 'sm_a', 'tok-a')
    saveProfile(tmpHome, 'sm')
    writeFreshCache(path.join(tmpHome, '.config', 'claude-cli-profiles', '.usage-cache.json'), {
      'sm|sm_a@example.com': { limits: [['5 giờ', 85, '', new Date(Date.now() + 3600000).toISOString()], ['7 ngày', 10, '']] },
    })
    assert.equal(statuslineMode(tmpHome), 'band')
    const d = statusLineData(tmpHome)
    assert.equal(d.mode, 'band')
    assert.ok(!d.text.includes('\x1b') && d.text.includes('85%')) // the pinned form must carry no ESC byte
    const seen = new Set(['0', '1;31', '1;32', '1;33', '1;36', '36', '90', '1;38;5;208', '38;5;240'])
    const used = [...d.ansi.matchAll(/\x1b\[([0-9;]*)m/g)].map(m => m[1])
    assert.deepEqual([...new Set(used)].filter(c => !seen.has(c)), [])
    assert.ok(d.ansi.includes('85%') && d.ansi.includes('🔥') && !d.ansi.includes('↻'))

    assert.equal(await runCli(['statusline', 'line'], tmpHome), 0)
    assert.equal(statusLineData(tmpHome).mode, 'line')
    assert.equal(await runCli(['statusline', 'off'], tmpHome), 0)
    assert.equal(statusLineData(tmpHome), null)
    assert.equal(await runCli(['statusline', 'toggle'], tmpHome), 0) // back on, mode kept
    assert.equal(statusLineData(tmpHome).mode, 'line')
    assert.equal(await runCli(['statusline', 'band'], tmpHome), 0)
    assert.equal(statuslineMode(tmpHome), 'band')
  })

  test('list shows both reset columns', () => {
    login(tmpHome, 'rs_a', 'tok-a')
    saveProfile(tmpHome, 'rs')
    writeFreshCache(path.join(tmpHome, '.config', 'claude-cli-profiles', '.usage-cache.json'), {
      'rs|rs_a@example.com': { limits: [['5 giờ', 10, '', new Date(Date.now() + 90 * 60000 + 30000).toISOString()], ['7 ngày', 20, '', new Date(Date.now() + 2 * 86400000 + 5 * 3600000).toISOString()]] },
    })
    const out = profileListReport(tmpHome, false)
    assert.match(out, /5h .* 10% .*⏳1h\d\dm → \d\d:\d\d .*│ 7d .* 20% .*⏳2d\dh → \d\d\/\d\d \d\d:\d\d/)
  })

  test('list: plan and refresh-token badges, a lapsed window reads as reset, a logged-out profile gets ⚫', () => {
    login(tmpHome, 'pl_a', 'tok-a')
    fs.writeFileSync(path.join(tmpHome, '.claude', '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'tok-a', refreshToken: 'r', subscriptionType: 'max', rateLimitTier: 'default_claude_max_20x', refreshTokenExpiresAt: Date.now() + 3 * 86400000 + 3600000 } }))
    saveProfile(tmpHome, 'pl')
    login(tmpHome, 'pl_b', 'tok-b')
    fs.writeFileSync(path.join(tmpHome, '.claude', '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: null, refreshToken: null } }))
    saveProfile(tmpHome, 'gone')
    writeFreshCache(path.join(tmpHome, '.config', 'claude-cli-profiles', '.usage-cache.json'), {
      'pl|pl_a@example.com': { limits: [['5 giờ', 70, '', new Date(Date.now() - 60000).toISOString()], ['7 ngày', 20, '', new Date(Date.now() + 86400000).toISOString()], ['7 ngày Fable', 40, '', new Date(Date.now() + 86400000).toISOString()]] },
    })
    const out = profileListReport(tmpHome, false)
    assert.match(out, /pl .*◆ Max 20x .*🔑 refresh token còn 3 ngày/)
    assert.match(out, /5h .*đã reset .*│ 7d .* 20% .*│ Fable .* 40% /)
    assert.match(out, /⚫ gone .*⛔ cần đăng nhập lại/)
  })

  test('list sorts and filters, and new --alias sets the alias', async () => {
    login(tmpHome, 'so_a', 'tok-a')
    assert.equal(await runCli(['new', 'hi', '--alias', 'h1'], tmpHome), 0)
    assert.equal(loadAliases(tmpHome).h1, 'hi')
    login(tmpHome, 'so_b', 'tok-b')
    saveProfile(tmpHome, 'lo')
    writeFreshCache(path.join(tmpHome, '.config', 'claude-cli-profiles', '.usage-cache.json'), {
      'hi|so_a@example.com': { limits: [['5 giờ', 90, '', new Date(Date.now() + 3600000).toISOString()], ['7 ngày', 10, '', '']] },
      'lo|so_b@example.com': { limits: [['5 giờ', 5, '', new Date(Date.now() + 3600000).toISOString()], ['7 ngày', 10, '', '']] },
    })
    const rows = profileListReport(tmpHome, false, null, { sort: '5h' }).split('\n').slice(2)
    assert.match(rows[0], /lo/)
    assert.match(profileListReport(tmpHome, false, null, { only: 'hot' }), /hi/)
    assert.doesNotMatch(profileListReport(tmpHome, false, null, { only: 'hot' }), /\blo\b/)
    assert.equal(await runCli(['list', '--sort', 'nope'], tmpHome), 1)
  })

  test('new warns on a duplicate account, swap - goes back, swap refuses a full profile, bare swap picks one', async () => {
    login(tmpHome, 'sw_a', 'tok-a')
    assert.equal(await runCli(['new', 'one'], tmpHome), 0)
    assert.deepEqual(duplicateProfiles(tmpHome, 'one'), [])
    assert.equal(await runCli(['new', 'one2'], tmpHome), 0)
    assert.deepEqual(duplicateProfiles(tmpHome, 'one2'), ['one'])
    login(tmpHome, 'sw_b', 'tok-b')
    assert.equal(await runCli(['new', 'two'], tmpHome), 0)
    assert.equal(await runCli(['swap', 'one'], tmpHome), 0)
    assert.equal(await runCli(['swap', 'two'], tmpHome), 0)
    assert.equal(await runCli(['swap', '-'], tmpHome), 0)
    assert.equal(currentProfile(tmpHome), 'one')
    writeFreshCache(path.join(tmpHome, '.config', 'claude-cli-profiles', '.usage-cache.json'), {
      'two|sw_b@example.com': { limits: [['5 giờ', 90, '', new Date(Date.now() + 3600000).toISOString()]] },
    })
    assert.match(swapRisk(tmpHome, 'two'), /90%/)
    assert.equal(await runCli(['swap', 'two'], tmpHome), 1)
    assert.equal(currentProfile(tmpHome), 'one')
    setSetting(tmpHome, 'swap.risk', 'off') // the refusal can be turned off
    assert.equal(await runCli(['swap', 'two'], tmpHome), 0)
    setSetting(tmpHome, 'swap.risk', 'on')
    assert.equal(await runCli(['swap', 'one'], tmpHome), 0)
    assert.equal(await runCli(['swap', 'two'], tmpHome), 1)
    assert.equal(await runCli(['swap', 'two', '--force'], tmpHome), 0)
    assert.equal(await runCli(['swap'], tmpHome), 0) // picks a profile other than the current one
    assert.notEqual(currentProfile(tmpHome), 'two')
  })

  test('swap saves a login no profile holds before switching; --force skips it', async () => {
    login(tmpHome, 'un_a', 'tok-a')
    assert.equal(await runCli(['new', 'keep'], tmpHome), 0)
    login(tmpHome, 'un_b', 'tok-b') // a /login after the last save
    assert.equal(unsavedLogin(tmpHome), 'un_b@example.com')
    assert.equal(await runCli(['swap', 'keep'], tmpHome), 0)
    assert.equal(loadProfileJson(tmpHome, 'un_b'), true)
    assert.equal(unsavedLogin(tmpHome), '')
    login(tmpHome, 'un_c', 'tok-c')
    assert.equal(await runCli(['swap', 'keep', '--force'], tmpHome), 0)
    assert.equal(loadProfileJson(tmpHome, 'un_c'), false)
  })

  test('dedupe keeps the freshest token, note and tags survive, alias follows', async () => {
    login(tmpHome, 'dd_a', 'tok-a')
    assert.equal(await runCli(['new', 'old'], tmpHome), 0)
    addProfileTag(tmpHome, 'old', 'team')
    setProfileNote(tmpHome, 'old', 'project X')
    setAlias(tmpHome, 'o', 'old')
    disableProfile(tmpHome, 'old')
    assert.equal(await runCli(['new', 'fresh'], tmpHome), 0)
    const dir = path.join(tmpHome, '.config', 'claude-cli-profiles')
    const f = JSON.parse(fs.readFileSync(path.join(dir, 'fresh.json'), 'utf-8'))
    f.credentials = JSON.stringify({ claudeAiOauth: { accessToken: 'x', expiresAt: Date.now() + 9e6 } })
    fs.writeFileSync(path.join(dir, 'fresh.json'), JSON.stringify(f))
    assert.deepEqual(dedupePlan(tmpHome), [{ keep: 'fresh', drop: ['old'] }])
    assert.equal(await runCli(['dedupe'], tmpHome), 0)
    assert.equal(loadProfileJson(tmpHome, 'old'), true) // dry run: nothing removed
    assert.equal(await runCli(['dedupe', '--apply'], tmpHome), 0)
    assert.equal(loadProfileJson(tmpHome, 'old'), false)
    assert.deepEqual(getProfileTags(tmpHome, 'fresh'), ['team'])
    assert.equal(profileNote(tmpHome, 'fresh'), 'project X')
    assert.equal(loadAliases(tmpHome).o, 'fresh')
    assert.equal(isProfileDisabled(tmpHome, 'fresh'), false) // the dropped profile's flag does not follow the remap
  })

  test('swap re-saves whichever profile holds the live account, not only .current', async () => {
    login(tmpHome, 'hd_a', 'tok-a')
    saveProfile(tmpHome, 'hold')
    login(tmpHome, 'hd_b', 'tok-b1')
    saveProfile(tmpHome, 'other')
    setCurrent(tmpHome, 'other')
    fs.rmSync(path.join(tmpHome, '.config', 'claude-cli-profiles', '.current')) // as after `delete` of the current profile
    login(tmpHome, 'hd_b', 'tok-b2') // Claude Code refreshed the token meanwhile
    swapProfile(tmpHome, 'hold')
    const profileFile = n => path.join(tmpHome, '.config', 'claude-cli-profiles', `${n}.json`)
    assert.match(JSON.parse(fs.readFileSync(profileFile('other'), 'utf-8')).credentials, /tok-b2/)

    // swapping to the profile that holds the live account writes its refreshed token, not the copy read before the re-save
    login(tmpHome, 'hd_b', 'tok-b3')
    swapProfile(tmpHome, 'other')
    assert.match(JSON.parse(fs.readFileSync(profileFile('other'), 'utf-8')).credentials, /tok-b3/)
    assert.match(fs.readFileSync(path.join(tmpHome, '.claude', '.credentials.json'), 'utf-8'), /tok-b3/)
  })

  test('note is kept by a re-save and shown in list', async () => {
    login(tmpHome, 'nt_a', 'tok-a')
    assert.equal(await runCli(['new', 'nt'], tmpHome), 0)
    assert.equal(await runCli(['note', 'nt', 'cho', 'project', 'Y'], tmpHome), 0)
    assert.equal(await runCli(['save', 'nt', '--force'], tmpHome), 0)
    assert.equal(profileNote(tmpHome, 'nt'), 'cho project Y')
    assert.match(profileListReport(tmpHome, false), /📝 cho project Y/)
    assert.equal(await runCli(['note', 'nt'], tmpHome), 0) // no text: shows, never wipes
    assert.equal(profileNote(tmpHome, 'nt'), 'cho project Y')
    assert.equal(await runCli(['note', '--clear', 'nt'], tmpHome), 0)
    assert.equal(profileNote(tmpHome, 'nt'), '')
  })

  test('logout guards: a logged-out or foreign token never overwrites a saved one; a stray token goes home', async () => {
    const creds = o => fs.writeFileSync(path.join(tmpHome, '.claude', '.credentials.json'), JSON.stringify({ claudeAiOauth: o }))
    const saved = n => credentialsInfo(JSON.parse(fs.readFileSync(profilePath(tmpHome, n), 'utf-8')).credentials)
    login(tmpHome, 'lg_a', 'tok-a')
    creds({ accessToken: 'tok-a', refreshToken: 'rt-a', accountUuid: 'uuid-lg_a' })
    assert.equal(await runCli(['new', 'la'], tmpHome), 0)
    // Claude Code logged out (null tokens): a re-save keeps the token that may still renew
    creds({ accessToken: null, refreshToken: null, accountUuid: 'uuid-lg_a' })
    assert.equal(await runCli(['save', 'la', '--force'], tmpHome), 0)
    assert.equal(saved('la').refreshToken, 'rt-a')
    login(tmpHome, 'lg_b', 'tok-b')
    creds({ accessToken: 'tok-b', refreshToken: 'rt-b', accountUuid: 'uuid-lg_b' })
    assert.equal(await runCli(['new', 'lb'], tmpHome), 0)
    // an old process still on lg_a refreshed lg_a's token into the file while .claude.json names lg_b
    creds({ accessToken: 'tok-a2', refreshToken: 'rt-a2', accountUuid: 'uuid-lg_a' })
    assert.equal(await runCli(['save', 'lb', '--force'], tmpHome), 0)
    assert.equal(saved('lb').refreshToken, 'rt-b') // never filed under lg_b
    assert.equal(sharesLiveGrant(tmpHome, 'la'), true) // the stray live token is lg_a's: no second Claude Code on it
    assert.equal(await runCli(['swap', 'la', '--force'], tmpHome), 0)
    assert.equal(saved('la').refreshToken, 'rt-a2') // the rotated token went to its own profile and is live now
    assert.equal(saved('lb').refreshToken, 'rt-b')
    assert.equal(credentialsInfo(fs.readFileSync(path.join(tmpHome, '.claude', '.credentials.json'), 'utf-8')).refreshToken, 'rt-a2')
    // `run`/`repair` must not share the live refresh token
    assert.equal(sharesLiveGrant(tmpHome, 'la'), true)
    assert.equal(sharesLiveGrant(tmpHome, 'lb'), false)
    assert.equal(await runCli(['run', 'la'], tmpHome), 1)
  })

  test('loginState: a refresh token past its own expiry cannot renew', () => {
    login(tmpHome, 'rx_a', 'tok-a')
    fs.writeFileSync(path.join(tmpHome, '.claude', '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'x', refreshToken: 'r', expiresAt: Date.now() - 1000, refreshTokenExpiresAt: Date.now() - 1000 } }))
    saveProfile(tmpHome, 'rx')
    // the current profile's saved copy is not renewed between swaps: the live login may well be fine
    assert.equal(loginState(tmpHome, 'rx'), 'expired')
    setCurrent(tmpHome, null)
    assert.equal(loginState(tmpHome, 'rx'), 'no_token')
    fs.writeFileSync(path.join(tmpHome, '.claude', '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'x', refreshToken: 'r', expiresAt: Date.now() - 1000, refreshTokenExpiresAt: Date.now() + 86400000 } }))
    saveProfile(tmpHome, 'rx', true)
    assert.equal(loginState(tmpHome, 'rx'), 'expired')
  })

  test('api-key attaches, masks and removes a key; the current profile updates the live login too', async () => {
    login(tmpHome, 'ak_a', 'tok-a')
    assert.equal(await runCli(['new', 'ak'], tmpHome), 0)
    assert.equal(await runCli(['api-key', 'ak', 'not-a-key'], tmpHome), 1)
    assert.equal(await runCli(['api-key', 'sk-ant-api03-X', 'ak'], tmpHome), 1) // key first: refused, never echoed
    assert.equal(await runCli(['api-key', 'ak', 'sk-ant-api03-SECRET1234'], tmpHome), 0)
    const prof = () => JSON.parse(fs.readFileSync(profilePath(tmpHome, 'ak'), 'utf-8'))
    const live = () => JSON.parse(fs.readFileSync(path.join(tmpHome, '.claude.json'), 'utf-8'))
    assert.equal(prof().claude_json.primaryApiKey, 'sk-ant-api03-SECRET1234')
    assert.ok(prof().claude_json.oauthAccount) // the OAuth login stays
    assert.equal(live().primaryApiKey, 'sk-ant-api03-SECRET1234')
    assert.equal(await runCli(['save', 'ak', '--force'], tmpHome), 0) // a re-save keeps it
    assert.equal(prof().claude_json.primaryApiKey, 'sk-ant-api03-SECRET1234')
    const items = featureItems(tmpHome).find(f => f.key === 'api-key').items
    assert.deepEqual(items, [{ text: 'ak: sk-ant-api…1234', remove: ['api-key', 'ak', '--remove'] }])
    assert.equal(await runCli(items[0].remove, tmpHome), 0)
    assert.equal(prof().claude_json.primaryApiKey, undefined)
    assert.equal(live().primaryApiKey, undefined)
  })

  test('api-key will not empty a key-only profile; secure toggles swap.risk', async () => {
    assert.equal(await runCli(['add-token', 'sk-ant-api03-ONLY', 'konly'], tmpHome), 0)
    assert.equal(await runCli(['api-key', 'konly', '--remove'], tmpHome), 1)
    assert.equal(await runCli(['secure', 'off'], tmpHome), 0)
    assert.equal(loadAutoSwitchConfig(tmpHome).risk, false)
    assert.equal(await runCli(['secure', 'on'], tmpHome), 0)
    assert.equal(loadAutoSwitchConfig(tmpHome).risk, true)
    assert.equal(await runCli(['secure', 'maybe'], tmpHome), 1)
  })

  test('delete keeps a trash copy that restore brings back; the only copy of a login needs --force', async () => {
    login(tmpHome, 'tr_a', 'tok-a')
    assert.equal(await runCli(['new', 'solo'], tmpHome), 0)
    assert.equal(await runCli(['delete', 'solo'], tmpHome), 1) // only copy of tr_a
    assert.equal(await runCli(['delete', 'solo', '--force'], tmpHome), 0)
    assert.equal(loadProfileJson(tmpHome, 'solo'), false)
    assert.deepEqual(trashedProfiles(tmpHome).map(t => t.name), ['solo'])
    assert.equal(await runCli(['restore', 'solo'], tmpHome), 0)
    assert.equal(loadProfileJson(tmpHome, 'solo'), true)
    assert.equal(trashedProfiles(tmpHome).length, 0)
    assert.equal(await runCli(['restore', 'solo'], tmpHome), 1) // already exists
  })

  test('export-config carries aliases, tags and notes but no tokens', async () => {
    login(tmpHome, 'ex_a', 'tok-secret')
    assert.equal(await runCli(['new', 'exp'], tmpHome), 0)
    setAlias(tmpHome, 'e', 'exp')
    setProfileNote(tmpHome, 'exp', 'note here')
    let out = ''
    const orig = console.log
    console.log = m => { out += m + '\n' }
    try {
      assert.equal(await runCli(['export-config'], tmpHome), 0)
    } finally {
      console.log = orig
    }
    assert.doesNotMatch(out, /tok-secret/)
    const cfg = JSON.parse(out)
    assert.equal(cfg.aliases.e, 'exp')
    assert.equal(cfg.profiles.exp.note, 'note here')
  })

  test('swap is refused while another session is live on the current profile', async () => {
    login(tmpHome, 'ps_a', 'tok-a')
    assert.equal(await runCli(['new', 'pa'], tmpHome), 0)
    login(tmpHome, 'ps_b', 'tok-b')
    assert.equal(await runCli(['new', 'pb'], tmpHome), 0)
    assert.equal(await runCli(['swap', 'pa'], tmpHome), 0)
    recordPresence(tmpHome, 'pa', 'other-session')
    assert.equal(await runCli(['swap', 'pb', '--session', 'mine'], tmpHome), 1)
    assert.equal(currentProfile(tmpHome), 'pa')
    assert.equal(await runCli(['swap', 'pb', '--session', 'other-session'], tmpHome), 0)
    assert.equal(await runCli(['swap', 'pa', '--force', '--session', 'mine'], tmpHome), 0)
    // swap.guard off: the manual swap goes through with another session live; the setting is in the table
    assert.equal(setSetting(tmpHome, 'swap.guard', 'off'), false)
    recordPresence(tmpHome, 'pa', 'other-session')
    assert.equal(await runCli(['swap', 'pb', '--session', 'mine'], tmpHome), 0)
    assert.equal(currentProfile(tmpHome), 'pb')
    // ... and `auto check` no longer warns about several sessions on one profile
    recordPresence(tmpHome, 'pb', 'other-session')
    const lines = []
    const orig = console.log
    console.log = (...a) => lines.push(a.join(' '))
    try {
      await runCli(['auto', 'check', '--session', 'mine'], tmpHome)
      assert.ok(!lines.some(l => l.startsWith('[presence]')))
      setSetting(tmpHome, 'swap.guard', 'on')
      await runCli(['auto', 'check', '--session', 'third'], tmpHome) // a session warns once a minute: use a fresh one
      assert.ok(lines.some(l => l.startsWith('[presence]')))
    } finally {
      console.log = orig
    }
  })

  test('review fixes: auto swaps keep an unsaved login, temp borrows survive auto-return, strict durations, safe names', async () => {
    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'rf-two')
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'rf-one') // current
    const cache = { 'rf-one|a@example.com': { limits: [['5 giờ', 97, '20:00']] }, 'rf-two|b@example.com': { limits: [['5 giờ', 0, '20:00']] } }
    const config = { enabled: true, threshold: 95, safeguardThreshold: null, order: [], step: null, autoReturn: false, primaryProfile: null }

    // a /login no profile holds, then an auto-switch: the login is saved under a name from its email, not lost
    login(tmpHome, 'c', 'tok-c')
    const res = await autoCheckAndSwap(tmpHome, { config, cache })
    assert.deepEqual([res.swapped, res.to], [true, 'rf-two'])
    assert.ok(listProfiles(tmpHome).includes('c'))

    // auto-return does not end a temp borrow on the next prompt
    swapProfile(tmpHome, 'rf-one')
    tempSwap(tmpHome, 'rf-two', '1h')
    const back = await autoCheckAndSwap(tmpHome, {
      config: { ...config, autoReturn: true, primaryProfile: 'rf-one' },
      cache: { 'rf-one|a@example.com': { limits: [['5 giờ', 0, '20:00']] }, 'rf-two|b@example.com': { limits: [['5 giờ', 0, '20:00']] } },
    })
    assert.equal(back.swapped, false)
    assert.equal(currentProfile(tmpHome), 'rf-two')

    // durations: "1.5h" is refused, not read as 5h
    assert.throws(() => parseDuration('1.5h'), /không hợp lệ/)
    assert.equal(parseDuration('2h 30m'), 9000000)
    // an email starting with "_" or "." still gives a valid profile name
    assert.equal(autoProfileName(tmpHome, '_x@y.com'), 'x')
    assert.equal(autoProfileName(tmpHome, '..@y.com'), 'account')
  })

  test('codex: save, switch and delete Codex logins; refreshed tokens are kept, an unsaved login is protected', async () => {
    const jwt = (email, user) =>
      ['h', Buffer.from(JSON.stringify({ email, 'https://api.openai.com/auth': { chatgpt_user_id: user, chatgpt_plan_type: 'plus' } })).toString('base64url'), 's'].join('.')
    const codexLogin = (email, user, refresh) => {
      fs.mkdirSync(path.dirname(AI_TOOLS.codex.file(tmpHome)), { recursive: true })
      const tokens = { id_token: jwt(email, user), access_token: 'at', refresh_token: refresh, account_id: `acc-${user}` }
      fs.writeFileSync(AI_TOOLS.codex.file(tmpHome), JSON.stringify({ auth_mode: 'chatgpt', OPENAI_API_KEY: null, tokens }))
    }
    const liveRefresh = () => JSON.parse(fs.readFileSync(AI_TOOLS.codex.file(tmpHome), 'utf-8')).tokens.refresh_token

    assert.throws(() => saveToolProfile(tmpHome, 'codex', 'work'), /Chưa đăng nhập Codex/)
    codexLogin('w@x.com', 'u1', 'r-w1')
    assert.deepEqual(saveToolProfile(tmpHome, 'codex', 'work'), { name: 'work', email: 'w@x.com', plan: 'plus' })
    codexLogin('p@x.com', 'u2', 'r-p1')
    assert.throws(() => saveToolProfile(tmpHome, 'codex', 'work'), /tài khoản khác/)
    saveToolProfile(tmpHome, 'codex', 'home')
    assert.deepEqual(listToolProfiles(tmpHome, 'codex'), ['home', 'work'])
    assert.equal(currentToolProfile(tmpHome, 'codex'), 'home')

    // Codex refreshed home's token since the save: switching away keeps it in the profile
    codexLogin('p@x.com', 'u2', 'r-p2')
    useToolProfile(tmpHome, 'codex', 'work')
    assert.equal(liveRefresh(), 'r-w1')
    assert.equal(currentToolProfile(tmpHome, 'codex'), 'work')
    useToolProfile(tmpHome, 'codex', 'home')
    assert.equal(liveRefresh(), 'r-p2')

    // a login no profile holds is not overwritten without --force
    codexLogin('new@x.com', 'u3', 'r-n')
    assert.throws(() => useToolProfile(tmpHome, 'codex', 'work'), /chưa lưu vào profile nào/)
    assert.equal(liveRefresh(), 'r-n')
    useToolProfile(tmpHome, 'codex', 'work', { force: true })
    assert.equal(liveRefresh(), 'r-w1')
    const codexTrash = path.join(tmpHome, '.config', 'claude-cli-profiles', '.codex', '.trash')
    const backup = fs.readdirSync(codexTrash).find(f => f.startsWith('_live.'))
    assert.match(fs.readFileSync(path.join(codexTrash, backup), 'utf-8'), /r-n/) // --force kept the unsaved login in the trash
    // an auth.json no identity can be read from is not overwritten without --force either
    fs.writeFileSync(AI_TOOLS.codex.file(tmpHome), '{"tokens":{}}')
    assert.throws(() => useToolProfile(tmpHome, 'codex', 'home'), /Không nhận ra tài khoản/)
    // --force before the name, as `codex --force work` / `codex save --force x` type it
    assert.equal(await runCli(['codex', '--force', 'work'], tmpHome), 0)
    assert.equal(liveRefresh(), 'r-w1')
    // save --force over another account trashes the login it held
    codexLogin('p@x.com', 'u2', 'r-p3')
    assert.equal(await runCli(['codex', 'save', '--force', 'work'], tmpHome), 0)
    assert.ok(fs.readdirSync(codexTrash).some(f => f.startsWith('work.')))
    codexLogin('w@x.com', 'u1', 'r-w2')
    saveToolProfile(tmpHome, 'codex', 'work', { force: true })

    // an API-key login is told apart without showing the key
    assert.equal(codexIdentity(JSON.stringify({ OPENAI_API_KEY: 'sk-secret-1234' })).email, 'API key …1234')

    // CLI, and a trash of its own: `restore` never brings a Codex profile back as a Claude one
    assert.match(formatToolList(tmpHome, 'codex'), /● 🟢 work\s+w@x\.com \(plus\)/)
    assert.equal(await runCli(['codex', 'delete', 'home'], tmpHome), 0)
    assert.deepEqual(listToolProfiles(tmpHome, 'codex'), ['work'])
    assert.equal(trashedProfiles(tmpHome).length, 0)
    assert.equal(await runCli(['codex', 'nope'], tmpHome), 1)
  })

  test('agy and opencode: their logins swap the same way; opencode keys stay hidden', async () => {
    const agyLogin = (sub, email, refresh) => {
      const idToken = ['h', Buffer.from(JSON.stringify({ sub, email })).toString('base64url'), 's'].join('.')
      fs.mkdirSync(path.dirname(AI_TOOLS.agy.file(tmpHome)), { recursive: true })
      fs.writeFileSync(AI_TOOLS.agy.file(tmpHome), JSON.stringify({ token: { access_token: 'a', refresh_token: refresh }, auth_method: 'consumer', id_token: idToken }))
    }
    assert.deepEqual(agyIdentity(JSON.stringify({ id_token: 'x.e30.y' })), null) // no `sub`: unknown
    agyLogin('g1', 'one@gmail.com', 'r1')
    saveToolProfile(tmpHome, 'agy', 'one')
    agyLogin('g2', 'two@gmail.com', 'r2')
    saveToolProfile(tmpHome, 'agy', 'two')
    agyLogin('g2', 'two@gmail.com', 'r2b') // agy refreshed in place
    useToolProfile(tmpHome, 'agy', 'one')
    assert.match(fs.readFileSync(AI_TOOLS.agy.file(tmpHome), 'utf-8'), /"r1"/)
    useToolProfile(tmpHome, 'agy', 'two')
    assert.match(fs.readFileSync(AI_TOOLS.agy.file(tmpHome), 'utf-8'), /"r2b"/)

    const ocFile = AI_TOOLS.opencode.file(tmpHome)
    assert.equal(ocFile, path.join(tmpHome, '.local', 'share', 'opencode', 'auth.json'))
    fs.mkdirSync(path.dirname(ocFile), { recursive: true })
    fs.writeFileSync(ocFile, JSON.stringify({ deepseek: { type: 'api', key: 'sk-deep-AAAA' } }))
    assert.equal(opencodeIdentity(fs.readFileSync(ocFile, 'utf-8')).email, 'deepseek …AAAA')
    saveToolProfile(tmpHome, 'opencode', 'ds-a')
    // an OAuth token rotating in place keeps the same identity; a different API key is another account
    fs.writeFileSync(ocFile, JSON.stringify({ deepseek: { type: 'api', key: 'sk-deep-BBBB' }, anthropic: { type: 'oauth', refresh: 'x' } }))
    saveToolProfile(tmpHome, 'opencode', 'ds-b')
    fs.writeFileSync(ocFile, JSON.stringify({ deepseek: { type: 'api', key: 'sk-deep-BBBB' }, anthropic: { type: 'oauth', refresh: 'y' } }))
    assert.equal(currentToolProfile(tmpHome, 'opencode'), 'ds-b')
    assert.equal(await runCli(['opencode', 'ds-a'], tmpHome), 0)
    assert.match(fs.readFileSync(ocFile, 'utf-8'), /AAAA/)
    assert.doesNotMatch(formatToolList(tmpHome, 'opencode'), /sk-deep/)
    assert.equal(await runCli(['agy', 'list'], tmpHome), 0)
  })

  test('verify reports a revoked token and a good one; import-config applies only to existing profiles', async () => {
    login(tmpHome, 'vf_a', 'tok-a')
    assert.equal(await runCli(['new', 'vfa'], tmpHome), 0)
    const rows = await verifyProfiles(tmpHome, ['vfa'], async () => {
      throw Object.assign(new Error('HTTP 401'), { status: 401 })
    })
    assert.equal(rows[0].status, 'fail')
    assert.match(rows[0].text, /thu hồi/)
    const ok = await verifyProfiles(tmpHome, ['vfa'], async () => ({}))
    assert.equal(ok[0].status, 'ok')
    const r = importConfig(tmpHome, {
      aliases: { al: 'vfa', bad: 'missing' },
      profiles: { vfa: { tags: ['t1'], note: 'imported' }, ghost: { note: 'x' } },
      disabled: ['vfa', 'ghost'],
      autoSwitch: { profiles: { vfa: 25, ghost: 10 } },
    })
    assert.deepEqual(loadAutoSwitchConfig(tmpHome).profiles, { vfa: 25 })
    assert.equal(r.aliases, 1)
    assert.equal(r.notes, 1)
    assert.deepEqual(getProfileTags(tmpHome, 'vfa'), ['t1'])
    assert.equal(loadAliases(tmpHome).al, 'vfa')
    assert.deepEqual(loadDisabledProfiles(tmpHome), ['vfa'])
    assert.equal(loadProfileJson(tmpHome, 'ghost'), false)
  })

  test('auto-switch holds while another session is live, and swaps once it is gone', async () => {
    login(tmpHome, 'h_a', 'tok-a')
    saveProfile(tmpHome, 'hot')
    login(tmpHome, 'h_b', 'tok-b')
    saveProfile(tmpHome, 'cool')
    swapProfile(tmpHome, 'hot')
    const cache = {
      'hot|h_a@example.com': { limits: [['5 giờ', 98, '20:00']], resets_at: '2026-10-08T20:00:00Z' },
      'cool|h_b@example.com': { limits: [['5 giờ', 10, '20:00']], resets_at: '2026-10-08T20:00:00Z' },
    }
    const config = { enabled: true, threshold: 90, order: [] }
    const held = await autoCheckAndSwap(tmpHome, { cache, config, hold: true })
    assert.equal(held.swapped, false)
    assert.equal(held.reason, 'held')
    assert.equal(currentProfile(tmpHome), 'hot')
    const free = await autoCheckAndSwap(tmpHome, { cache, config, hold: false })
    assert.equal(free.swapped, true)
    assert.equal(currentProfile(tmpHome), 'cool')
  })

  test('dedupe of the profile in use moves current and bindings; one email with two account ids is not a duplicate', async () => {
    login(tmpHome, 'dp_a', 'tok-a')
    assert.equal(await runCli(['new', 'in-use'], tmpHome), 0)
    assert.equal(await runCli(['new', 'copy'], tmpHome), 0) // same account, now current
    const dir = path.join(tmpHome, '.config', 'claude-cli-profiles')
    const f = JSON.parse(fs.readFileSync(path.join(dir, 'in-use.json'), 'utf-8'))
    f.credentials = JSON.stringify({ claudeAiOauth: { accessToken: 'x', expiresAt: Date.now() + 9e6 } })
    fs.writeFileSync(path.join(dir, 'in-use.json'), JSON.stringify(f))
    assert.equal(currentProfile(tmpHome), 'copy')
    assert.equal(await runCli(['dedupe', '--apply'], tmpHome), 0)
    assert.equal(currentProfile(tmpHome), 'in-use')

    login(tmpHome, 'dp_b', 'tok-b', { oauthAccount: { emailAddress: 'dp_a@example.com', accountUuid: 'other-uuid' } })
    assert.equal(await runCli(['new', 'org'], tmpHome), 0)
    assert.deepEqual(duplicateProfiles(tmpHome, 'org'), [])
    assert.deepEqual(dedupePlan(tmpHome), [])
  })

  test('verify treats an expired access token as renewable; delete --purge skips the trash; new --alias checks before saving', async () => {
    login(tmpHome, 'vp_a', 'tok-a')
    assert.equal(await runCli(['new', 'vp'], tmpHome), 0)
    const dir = path.join(tmpHome, '.config', 'claude-cli-profiles')
    const f = JSON.parse(fs.readFileSync(path.join(dir, 'vp.json'), 'utf-8'))
    f.credentials = JSON.stringify({ claudeAiOauth: { accessToken: 'x', refreshToken: 'r', expiresAt: Date.now() - 1000 } })
    fs.writeFileSync(path.join(dir, 'vp.json'), JSON.stringify(f))
    assert.equal((await verifyProfiles(tmpHome, ['vp']))[0].status, 'skip')
    assert.equal(await runCli(['new', 'second', '--alias', 'vp'], tmpHome), 1) // alias = existing profile name
    assert.equal(loadProfileJson(tmpHome, 'second'), false)
    assert.equal(await runCli(['delete', 'vp', '--force', '--purge'], tmpHome), 0)
    assert.equal(trashedProfiles(tmpHome).length, 0)
  })

  test('list --sort puts profiles without quota data last; import-config ignores values of the wrong type', async () => {
    login(tmpHome, 'so2_a', 'tok-a')
    assert.equal(await runCli(['new', 'known'], tmpHome), 0)
    login(tmpHome, 'so2_b', 'tok-b')
    assert.equal(await runCli(['new', 'unknown'], tmpHome), 0)
    writeFreshCache(path.join(tmpHome, '.config', 'claude-cli-profiles', '.usage-cache.json'), {
      'known|so2_a@example.com': { limits: [['5 giờ', 50, '', new Date(Date.now() + 3600000).toISOString()]] },
    })
    const rows = profileListReport(tmpHome, false, null, { sort: '5h' }).split('\n').slice(2)
    assert.match(rows[0], /known/)
    importConfig(tmpHome, { autoSwitch: { enabled: 'yes', threshold: 'high', pool: 5, autoReturn: true, risk: false, guard: 'no' } })
    const cfg = JSON.parse(fs.readFileSync(path.join(tmpHome, '.config', 'claude-cli-profiles', '.auto-switch.json'), 'utf-8'))
    assert.equal(typeof cfg.enabled, 'boolean')
    assert.equal(typeof cfg.threshold, 'number')
    assert.ok(cfg.pool === null || typeof cfg.pool === 'string')
    assert.equal(cfg.autoReturn, true)
    assert.equal(cfg.risk, false)
    assert.notEqual(cfg.guard, 'no')
  })

  test('notes, tags and aliases imported from a file cannot carry terminal escapes', async () => {
    login(tmpHome, 'esc_a', 'tok-a')
    assert.equal(await runCli(['new', 'esc'], tmpHome), 0)
    const evil = 'x\u001b[2J\u001b]0;pwned\u0007y'
    importConfig(tmpHome, { aliases: { [evil]: 'esc' }, profiles: { esc: { tags: [evil], note: evil } } })
    assert.doesNotMatch(profileNote(tmpHome, 'esc'), /[\u0000-\u001f]/)
    assert.deepEqual(Object.keys(loadAliases(tmpHome)), [])
    assert.doesNotMatch(profileListReport(tmpHome, false), /\u001b/)
  })

  test('human commands are coloured, machine-read ones and --no-color stay plain', async () => {
    login(tmpHome, 'c_a', 'tok-a')
    saveProfile(tmpHome, 'col-a')
    login(tmpHome, 'c_b', 'tok-b')
    saveProfile(tmpHome, 'col-b')
    const run = async args => {
      const lines = []
      const orig = console.log
      console.log = (...a) => lines.push(a.join(' '))
      try {
        await runCli(args, tmpHome)
      } finally {
        console.log = orig
      }
      return lines.join('\n')
    }
    assert.match(await run(['swap', 'col-a']), /\x1b\[/) // coloured
    assert.doesNotMatch(await run(['swap', 'col-b', '--no-color']), /\x1b\[/)
    assert.equal(await run(['current']), 'col-b') // the hook compares this string
    assert.match(await run(['auto', 'check']), /^(?!.*\x1b)/s) // `[status]` is parsed line by line
    assert.doesNotMatch(await run(['history', '--json']), /\x1b\[/)

    const err = colorizeLine("❌ Lỗi: Profile 'x' không tồn tại.")
    assert.ok(err.startsWith('\x1b[1;31m') && err.includes('\x1b[1;33m\'x\'')) // red line, yellow name
    assert.equal(colorizeLine('plain \x1b[32mgreen\x1b[0m'), 'plain \x1b[32mgreen\x1b[0m') // already styled lines are left alone
    assert.equal(colorizeLine("It's not 'x"), "It's not 'x") // an apostrophe in prose is not a quoted name
    // errors honour --no-color and NO_COLOR too
    const errs = []
    const origErr = console.error
    console.error = (...x) => errs.push(x.join(' '))
    try {
      await runCli(['swap', 'nope', '--no-color'], tmpHome)
      await runCli(['swap', 'nope'], tmpHome)
    } finally {
      console.error = origErr
    }
    assert.doesNotMatch(errs[0], /\x1b\[/)
    assert.match(errs[1], /\x1b\[1;31m/)
  })

  test('deleting a profile removes its run session but never the shared config it links to', () => {
    const real = path.join(tmpHome, '.claude')
    fs.mkdirSync(path.join(real, 'skills'), { recursive: true })
    fs.writeFileSync(path.join(real, 'skills', 'keep.md'), 'x')
    login(tmpHome, 'del_u', 'tok-del')
    saveProfile(tmpHome, 'del-acc')
    const sDir = prepareSession(tmpHome, 'del-acc')
    assert.ok(fs.existsSync(path.join(sDir, 'skills', 'keep.md'))) // visible through the link
    deleteProfile(tmpHome, 'del-acc')
    assert.ok(!fs.existsSync(sDir))
    assert.ok(fs.existsSync(path.join(real, 'skills', 'keep.md'))) // the target survives
  })

  test('JSON output mode for list and current', async () => {
    login(tmpHome, 'json_user', 'tok-json')
    saveProfile(tmpHome, 'json_user')

    // Capture stdout or run CLI
    assert.equal(await runCli(['list', '--json'], tmpHome), 0)
    assert.equal(await runCli(['current', '--json'], tmpHome), 0)
  })

  test('version and help flags, deleteProfile session cleanup', async () => {
    assert.equal(await runCli(['--version'], tmpHome), 0)
    assert.equal(await runCli(['-v'], tmpHome), 0)
    assert.equal(await runCli(['version'], tmpHome), 0)
    assert.equal(await runCli(['--help'], tmpHome), 0)
    assert.equal(await runCli(['-h'], tmpHome), 0)

    // Test deleteProfile cleaning up session directory and disabled list
    login(tmpHome, 'to_del', 'tok-del')
    saveProfile(tmpHome, 'to_del')
    disableProfile(tmpHome, 'to_del')
    prepareSession(tmpHome, 'to_del')
    assert.ok(fs.existsSync(sessionDir(tmpHome, 'to_del')))
    assert.ok(isProfileDisabled(tmpHome, 'to_del'))

    deleteProfile(tmpHome, 'to_del')
    assert.ok(!fs.existsSync(sessionDir(tmpHome, 'to_del')))
    assert.ok(!isProfileDisabled(tmpHome, 'to_del'))
  })

  test('utilization is a 0-100 percentage and reset times keep their date', async () => {
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'one')
    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'two')
    const config = { enabled: true, threshold: 95, safeguardThreshold: 85 }

    // 1% used must not read as 100%
    const low = { 'two|b@example.com': { limits: [['5 giờ', 1, ''], ['7 ngày', 1, '']] } }
    const res = await autoCheckAndSwap(tmpHome, { cache: low, config })
    assert.equal(res.swapped, false)
    assert.equal(res.util, 1)

    // a reset 2h from now (possibly after midnight) is still pending, from the raw ISO or the old "DD/MM HH:MM" form
    const later = new Date(Date.now() + 2 * 3600 * 1000)
    const ddmm = `${String(later.getDate()).padStart(2, '0')}/${String(later.getMonth() + 1).padStart(2, '0')}`
    const hhmm = `${String(later.getHours()).padStart(2, '0')}:${String(later.getMinutes()).padStart(2, '0')}`
    for (const lim of [['5 giờ', 40, '', later.toISOString()], ['5 giờ', 40, `${ddmm} ${hhmm}`]]) {
      const report = formatCooldowns(tmpHome, { 'two|b@example.com': { limits: [lim] } }, 'vi')
      assert.match(report, /two: 40% 🟢 \(Reset lúc .* - còn (1 giờ 5\d|2 giờ 0) phút\)/)
    }
    assert.equal(parseLimits({ five_hour: { utilization: 3, resets_at: later.toISOString() } })[0][3], later.toISOString())

    // a failed fetch backs off for USAGE_TTL instead of retrying on every prompt
    let calls = 0
    const failing = async () => {
      calls++
      throw new Error('offline')
    }
    await autoCheckAndSwap(tmpHome, { fetchFn: failing, config })
    await autoCheckAndSwap(tmpHome, { fetchFn: failing, config })
    assert.equal(calls, 1) // only the current profile, and only the first call (the failure is cached)
  })

  test('auto check fetches only the current profile until a swap needs the others', async () => {
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'r-one')
    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'r-two') // current
    login(tmpHome, 'c', 'tok-c')
    saveProfile(tmpHome, 'r-three')
    swapProfile(tmpHome, 'r-two')
    const config = { enabled: true, threshold: 95 }
    const fetched = []
    const usage = pct => ({ five_hour: { utilization: pct, resets_at: new Date(Date.now() + 3600000).toISOString() } })
    const fetchWith = pcts => async token => (fetched.push(token), usage(pcts[token] ?? 10))

    const calm = await autoCheckAndSwap(tmpHome, { config, fetchFn: fetchWith({ 'tok-b': 20 }) })
    assert.equal(calm.swapped, false)
    assert.deepEqual(fetched, ['tok-b']) // nobody else was asked

    // the cache entry is fresh, so a second prompt costs nothing; force it stale to cross the threshold
    fs.rmSync(path.join(tmpHome, '.config', 'claude-cli-profiles', '.usage-cache.json'))
    fetched.length = 0
    const hot = await autoCheckAndSwap(tmpHome, { config, fetchFn: fetchWith({ 'tok-b': 99, 'tok-a': 50, 'tok-c': 5 }) })
    assert.equal(hot.swapped, true)
    assert.equal(hot.to, 'r-three') // chosen from fresh numbers for everyone
    assert.deepEqual([...fetched].sort(), ['tok-a', 'tok-b', 'tok-c'])
  })

  test('status line flags stale quota and, with auto-switch off, suggests the next profile', async () => {
    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'st-two')
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'st-one') // current
    const cacheFile = path.join(tmpHome, '.config', 'claude-cli-profiles', '.usage-cache.json')
    const lim = (label, pct) => [label, pct, '', new Date(Date.now() + 3600000).toISOString()]
    const at = Date.now() / 1000 - 3 * 3600 // three hours old
    fs.writeFileSync(cacheFile, JSON.stringify({
      'st-one|a@example.com': { at, limits: [lim('5 giờ', 20), lim('7 ngày', 90)] },
      'st-two|b@example.com': { at, limits: [lim('5 giờ', 5), lim('7 ngày', 31)] },
    }))
    saveAutoSwitchConfig(tmpHome, { ...loadAutoSwitchConfig(tmpHome), enabled: false })
    let d = statusLineData(tmpHome)
    assert.match(d.stale, /^⚠ cũ 3h0\dm$/)
    assert.equal(d.suggest, '→ st-two 7d 31%')
    assert.match(d.text, /→ st-two 7d 31%/)

    // a failed fetch keeps the old limits: say so instead of the age; auto-switch on needs no hint
    const cache = JSON.parse(fs.readFileSync(cacheFile, 'utf-8'))
    cache['st-one|a@example.com'] = { ...cache['st-one|a@example.com'], at: Date.now() / 1000, note: 'lỗi mạng: fetch failed' }
    cache['st-two|b@example.com'].note = 'token đã hết hạn — chuyển sang profile này'
    fs.writeFileSync(cacheFile, JSON.stringify(cache))
    saveAutoSwitchConfig(tmpHome, { ...loadAutoSwitchConfig(tmpHome), enabled: true })
    d = statusLineData(tmpHome)
    assert.equal(d.stale, '⚠ lỗi mạng')
    assert.equal(d.suggest, '')

    // the list flags the stale row, and still finds its numbers with emails masked
    setMasking(tmpHome, true)
    const list = profileListReport(tmpHome, false, 'vi')
    assert.match(list, /st-two .*⚠ token đã hết hạn\n.* 31% /)

    // a profile without an OAuth token: the refresh replaces the old note, so `list` and `usage` agree
    const prof = path.join(tmpHome, '.config', 'claude-cli-profiles', 'st-two.json')
    fs.writeFileSync(prof, JSON.stringify({ ...JSON.parse(fs.readFileSync(prof, 'utf-8')), credentials: '{}' }))
    await refreshUsage(tmpHome, ['st-two'])
    assert.match(profileListReport(tmpHome, false, 'vi'), /⚫ st-two .*⛔ cần đăng nhập lại/)

    assert.equal(sparkline([0, 50, 100, 200, -5]), '▁▅██▁')
  })

  test('history keeps a week, thinned to hourly past 6h; slot sparklines; project usage; weekly pace', async () => {
    const now = Date.now()
    const H = 3600000
    const at = (h, u5 = 10, u7 = null) => ({ timestamp: now - h * H, util5h: u5, util7d: u7 })
    const hour = Math.floor((now - 30 * H) / H) * H // three readings inside one clock hour, 30h ago
    const inHour = m => ({ timestamp: hour + m * 60000, util5h: m, util7d: null })
    const thinned = thinHistory([at(200), inHour(5), inHour(20), inHour(50), at(2), at(1.5), at(1)], now)
    assert.equal(thinned.length, 4) // the 200h-old one dropped, the old hour kept as its last reading
    assert.equal(thinned[0].util5h, 50)
    assert.equal(slotSparkline([at(0.5, 100), at(0.2, 0), at(3, 50)], 'util5h', H, 4, now), '▅··█') // 3h ago is the oldest of 4 hourly slots

    // the 5h usage gained between readings is put down to the session's project; a reset counts the new value
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'pj-one')
    recordUsageSnapshot(tmpHome, 'pj-one', 10, 50, '/w/alpha')
    recordUsageSnapshot(tmpHome, 'pj-one', 25, 52, '/w/alpha')
    recordUsageSnapshot(tmpHome, 'pj-one', 30, 53, '/w/beta')
    recordUsageSnapshot(tmpHome, 'pj-one', 4, 54, '/w/beta')
    recordUsageSnapshot(tmpHome, 'pj-one', 90, 55) // another profile's fetch: no project
    const totals = Object.fromEntries(Object.entries(loadProjectUsage(tmpHome)).map(([d, v]) => [d, Object.values(v)[0]]))
    assert.deepEqual(totals, { '/w/alpha': 15, '/w/beta': 9 })
    assert.match(formatProjectUsage(tmpHome, 7, 'vi'), /alpha\s+15%.*\n.*beta\s+9%/)

    // 7-day budget: 10% left over 10h is 1%/h; the readings above climbed 5% in moments, too short to give a pace
    const cacheFile = path.join(tmpHome, '.config', 'claude-cli-profiles', '.usage-cache.json')
    writeFreshCache(cacheFile, { 'pj-one|a@example.com': { limits: [['7 ngày', 90, '', new Date(now + 10 * H + 60000).toISOString()]] } })
    const pace = weeklyPace(tmpHome, 'pj-one')
    assert.equal(Math.round(pace.budget * 100) / 100, 1)
    assert.equal(pace.rate, null)
    const fast = weeklyPace(tmpHome, 'pj-one', undefined, { 'pj-one': [at(2, 0, 80), at(0, 0, 90)] })
    assert.equal(Math.round(fast.rate), 5)
  })

  test('status line names profiles whose full window has reset since', () => {
    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'rc-two')
    login(tmpHome, 'c', 'tok-c')
    saveProfile(tmpHome, 'rc-three')
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'rc-one') // current
    const cacheFile = path.join(tmpHome, '.config', 'claude-cli-profiles', '.usage-cache.json')
    const past = new Date(Date.now() - 60000).toISOString()
    writeFreshCache(cacheFile, {
      'rc-one|a@example.com': { limits: [['5 giờ', 99, '', past]] }, // the current one is not "recovered"
      'rc-two|b@example.com': { limits: [['5 giờ', 97, '', past]] },
      'rc-three|c@example.com': { limits: [['5 giờ', 97, '', past]], note: 'token đã hết hạn' },
    })
    assert.deepEqual(statusLineData(tmpHome).recovered, ['rc-two'])
  })

  test('repair renews an expired profile in an isolated session, and says what a missing token needs', async () => {
    const profilesDirPath = path.join(tmpHome, '.config', 'claude-cli-profiles')
    const creds = (token, expiresAt, refreshToken) => JSON.stringify({ claudeAiOauth: { accessToken: token, expiresAt, refreshToken } })
    login(tmpHome, 'x', 'tok-x')
    saveProfile(tmpHome, 'rp-old')
    login(tmpHome, 'y', 'tok-y')
    saveProfile(tmpHome, 'rp-gone')
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'rp-cur') // current
    const setCreds = (name, c) => {
      const f = path.join(profilesDirPath, `${name}.json`)
      fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf-8')), credentials: c }))
    }
    setCreds('rp-old', creds('tok-x', Date.now() - 1000, 'r-x'))
    setCreds('rp-gone', '{}')
    assert.deepEqual(brokenProfiles(tmpHome).sort(), ['rp-gone', 'rp-old'])

    const runs = []
    // stands in for `claude -p`: Claude Code refreshes the session's token before its request
    const fakeClaude = (bin, args, opts) => {
      runs.push([bin, ...args])
      fs.writeFileSync(path.join(opts.env.CLAUDE_CONFIG_DIR, '.credentials.json'), creds('tok-x2', Date.now() + 3600000, 'r-x2'))
      return { status: 0, stdout: 'ok' }
    }
    assert.equal((await repairProfile(tmpHome, 'rp-old', fakeClaude)).state, 'repaired')
    assert.equal(runs[0][0], 'claude')
    const saved = JSON.parse(JSON.parse(fs.readFileSync(path.join(profilesDirPath, 'rp-old.json'), 'utf-8')).credentials)
    assert.equal(saved.claudeAiOauth.accessToken, 'tok-x2')
    assert.equal((await repairProfile(tmpHome, 'rp-gone', fakeClaude)).state, 'no_token')
    assert.equal((await repairProfile(tmpHome, 'rp-cur', fakeClaude)).state, 'current')
    assert.equal(runs.length, 1) // only the expired one ran claude

    // a renewed token left in the session dir (a run killed before its sync-back) is taken back without a request
    setCreds('rp-old', creds('tok-x', Date.now() - 1000, 'r-x'))
    assert.equal((await repairProfile(tmpHome, 'rp-old', () => assert.fail('no request needed'))).state, 'repaired')

    setCreds('rp-old', creds('tok-x', Date.now() - 1000, 'r-x'))
    fs.rmSync(path.join(profilesDirPath, '.sessions'), { recursive: true, force: true })
    const stillOld = await repairProfile(tmpHome, 'rp-old', () => ({ status: 1, stderr: 'network down\nmore' }))
    assert.deepEqual([stillOld.state, stillOld.detail], ['failed', 'network down'])
    // a refresh that fails and leaves the session without a token must not wipe the profile's refresh token
    fs.rmSync(path.join(profilesDirPath, '.sessions'), { recursive: true, force: true })
    const wiped = await repairProfile(tmpHome, 'rp-old', (bin, args, opts) => {
      fs.writeFileSync(path.join(opts.env.CLAUDE_CONFIG_DIR, '.credentials.json'), '{}')
      return { status: 1, stderr: '401' }
    })
    assert.equal(wiped.state, 'failed')
    const kept = JSON.parse(JSON.parse(fs.readFileSync(path.join(profilesDirPath, 'rp-old.json'), 'utf-8')).credentials)
    assert.deepEqual([kept.claudeAiOauth.accessToken, kept.claudeAiOauth.refreshToken], ['tok-x', 'r-x'])
  })

  test('stats --json carries swap counts and project usage', async () => {
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'js-one')
    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'js-two')
    swapProfile(tmpHome, 'js-one')
    recordUsageSnapshot(tmpHome, 'js-one', 10, null, '/w/p')
    recordUsageSnapshot(tmpHome, 'js-one', 12, null, '/w/p')
    const logs = []
    const orig = console.log
    console.log = m => logs.push(m)
    try {
      assert.equal(await runCli(['stats', '--json'], tmpHome), 0)
    } finally {
      console.log = orig
    }
    const out = JSON.parse(logs.join('\n'))
    assert.equal(out.swaps.total, swapStats(tmpHome).total)
    assert.equal(out.swaps.byProfile['js-one'], 1)
    assert.deepEqual(out.projects, [{ dir: '/w/p', pct: 2 }])
  })

  test('quota alerts go to the webhook once per window', async () => {
    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'al-two')
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'al-one') // current
    const past = new Date(Date.now() - 60000).toISOString()
    const later = new Date(Date.now() + 10 * 3600000).toISOString()
    const cache = {
      'al-one|a@example.com': { at: Date.now() / 1000, limits: [['7 ngày', 93, '', later]] },
      'al-two|b@example.com': { at: Date.now() / 1000, limits: [['5 giờ', 99, '', past]] },
    }
    recordUsageSnapshot(tmpHome, 'al-one', 0, 85)
    const history = JSON.parse(fs.readFileSync(usageHistoryFile(tmpHome), 'utf-8'))
    history['al-one'][0].timestamp = Date.now() - 2 * 3600000 // 85% → 93% in 2h: 4%/h against 0.7%/h left
    fs.writeFileSync(usageHistoryFile(tmpHome), JSON.stringify(history))
    recordUsageSnapshot(tmpHome, 'al-one', 0, 93)
    saveWebhookConfig(tmpHome, { generic: 'https://hooks.example.test/x' })

    const posted = []
    const origFetch = globalThis.fetch
    const origEnv = [process.env.NODE_ENV, process.env.CLAUDE_SWAP_SILENT]
    globalThis.fetch = async (url, init) => (posted.push(JSON.parse(init.body)), { status: 200 })
    process.env.NODE_ENV = ''
    process.env.CLAUDE_SWAP_SILENT = ''
    try {
      sendQuotaAlerts(tmpHome, cache)
      sendQuotaAlerts(tmpHome, cache) // same windows: nothing new
      await flushWebhooks()
    } finally {
      globalThis.fetch = origFetch
      ;[process.env.NODE_ENV, process.env.CLAUDE_SWAP_SILENT] = origEnv
    }
    // the weekly report rides along unless the test runs on a Monday before 08:00
    assert.deepEqual(posted.map(p => p.event).filter(e => e !== 'weekly_report').sort(), ['quota_pace', 'quota_recovered'])
    assert.ok(posted.filter(p => p.event === 'weekly_report').length <= 1)
    assert.match(posted.find(p => p.event === 'quota_recovered').text, /al-two đã hồi quota/)
  })

  test('help <keyword> keeps only the matching commands under their titles', () => {
    const out = formatHelpReport(false, 'vi', 'schedule')
    assert.match(out, /\/profile schedule <giờ> <p>/)
    assert.doesNotMatch(out, /\/profile list /)
    assert.match(formatHelpReport(false, 'vi', 'zzz-nothing'), /Không có lệnh nào khớp/)
  })

  test('schedule swaps once when a window starts, overnight windows included', () => {
    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'sc-night')
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'sc-day') // current
    assert.throws(() => addScheduleRule(tmpHome, '9-18', 'sc-day'), /Khung giờ không hợp lệ/)
    addScheduleRule(tmpHome, '22:00-06:00', 'sc-night')
    const at = (h, m = 0, day = 10) => new Date(2026, 9, day, h, m)
    assert.equal(activeScheduleRule(loadSchedule(tmpHome).rules, at(12)), null)
    // 02:00 on the 11th is the tail of the window that started on the 10th
    assert.equal(activeScheduleRule(loadSchedule(tmpHome).rules, at(2, 0, 11)).key, '2026-10-10|0')
    const config = { threshold: 95, safeguardThreshold: 85 }
    // a 429 on the target leaves the rule unapplied, so the next prompt retries
    const limited = { [`sc-night|${profileEmail(tmpHome, 'sc-night')}`]: { limits: [], retry_at: Date.now() / 1000 + 600 } }
    assert.equal(checkSchedule(tmpHome, config, limited, at(22, 15)), null)
    assert.equal(currentProfile(tmpHome), 'sc-day')
    assert.deepEqual(checkSchedule(tmpHome, config, {}, at(22, 30)), { from: 'sc-day', to: 'sc-night' })
    swapProfile(tmpHome, 'sc-day') // a manual swap inside the window is left alone
    assert.equal(checkSchedule(tmpHome, config, {}, at(23)), null)
    assert.equal(currentProfile(tmpHome), 'sc-day')
    // a target past its own limit is skipped, although it is far from the shared threshold
    const half = { [`sc-night|${profileEmail(tmpHome, 'sc-night')}`]: { limits: [['5 giờ', 60, '']] } }
    assert.equal(checkSchedule(tmpHome, { ...config, profiles: { 'sc-night': 50 } }, half, at(22, 30, 11)), null)
    assert.deepEqual(checkSchedule(tmpHome, config, half, at(22, 30, 12)), { from: 'sc-day', to: 'sc-night' })
    swapProfile(tmpHome, 'sc-day')
    renameProfile(tmpHome, 'sc-night', 'sc-late')
    assert.equal(loadSchedule(tmpHome).rules[0].profile, 'sc-late')
    removeScheduleRule(tmpHome, 'all')
    assert.equal(loadSchedule(tmpHome).rules.length, 0)
  })

  test('schedule: a swap held for confirmation keeps the rule unapplied, so the confirmed rerun swaps', async () => {
    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'sq-night')
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'sq-day') // current
    const hm = ms => { const d = new Date(Date.now() + ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
    addScheduleRule(tmpHome, `${hm(-3600000)}-${hm(3600000)}`, 'sq-night')
    const config = { enabled: false, threshold: 95, safeguardThreshold: null, order: [] }
    let res = await autoCheckAndSwap(tmpHome, { config, ask: true })
    assert.deepEqual([res.reason, res.to], ['confirm', 'sq-night'])
    assert.equal(currentProfile(tmpHome), 'sq-day')
    res = await autoCheckAndSwap(tmpHome, { config })
    assert.deepEqual([res.swapped, res.to, res.isSchedule], [true, 'sq-night', true])
  })

  test('status line names a model whose own 7-day limit runs out, with the profile that has most of it', () => {
    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'md-two')
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'md-one') // current
    writeFreshCache(path.join(tmpHome, '.config', 'claude-cli-profiles', '.usage-cache.json'), {
      'md-one|a@example.com': { limits: [['5 giờ', 10, ''], ['7 ngày Fable', 88, '']] },
      'md-two|b@example.com': { limits: [['7 ngày Fable', 12, '']] },
    })
    assert.equal(statusLineData(tmpHome).models, 'Fable 7d 88% → md-two 12%')
  })

  test('auto repair starts a background repair at most every 6h, only for an expired token', () => {
    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'ar-old')
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'ar-cur')
    const f = path.join(tmpHome, '.config', 'claude-cli-profiles', 'ar-old.json')
    fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf-8')), credentials: JSON.stringify({ claudeAiOauth: { accessToken: 'x', expiresAt: Date.now() - 1, refreshToken: 'r' } }) }))
    const spawned = []
    const spawn = (cmd, args) => spawned.push(args[1])
    assert.equal(maybeAutoRepair(tmpHome, spawn), false) // off by default
    setAutoRepair(tmpHome, true)
    assert.equal(maybeAutoRepair(tmpHome, spawn), true)
    assert.equal(maybeAutoRepair(tmpHome, spawn), false) // ran just now
    assert.deepEqual(spawned, ['repair'])
  })

  test('auto update runs at most every 6h, only while on, and reports only a real update', () => {
    const file = path.join(tmpHome, '.config', 'claude-cli-profiles', '.update.json')
    const calls = []
    const run = (cmd, args) => {
      calls.push(args[1])
      return { status: 0, stdout: args[1] === 'update' ? 'Plugin "profile-swap" updated from 0.4.9 to 0.4.10' : 'ok', stderr: '' }
    }
    assert.match(maybeAutoUpdate(tmpHome, run), /updated from/)
    assert.deepEqual(calls, ['marketplace', 'update'])
    assert.equal(maybeAutoUpdate(tmpHome, run), '') // ran just now
    assert.equal(calls.length, 2)
    setAutoUpdate(tmpHome, false)
    fs.writeFileSync(file, JSON.stringify({ auto: false, lastRun: 0 }))
    assert.equal(maybeAutoUpdate(tmpHome, run), '') // off
    assert.equal(calls.length, 2)
    fs.writeFileSync(file, JSON.stringify({ auto: true, lastRun: 0 }))
    assert.equal(maybeAutoUpdate(tmpHome, () => ({ status: 0, stdout: 'already up to date', stderr: '' })), '') // nothing new
    fs.writeFileSync(file, JSON.stringify({ auto: true, lastRun: 0 }))
    assert.equal(maybeAutoUpdate(tmpHome, () => ({ status: 1, stdout: '', stderr: 'offline' })), '') // a failure never throws
  })

  test('429 backs off: bad Retry-After never yields NaN, repeats double, saves do not clobber other sessions', async () => {
    const h = v => ({ get: () => v })
    assert.equal(retryAfter(h('120')), 120)
    assert.equal(retryAfter(h('1')), 30)
    assert.equal(retryAfter(h('999999')), 3600)
    assert.equal(retryAfter(h(new Date(Date.now() + 200000).toUTCString())) > 150, true) // HTTP-date
    assert.equal(retryAfter(h('garbage')), 600)
    assert.equal(retryAfter(h(null), 1), 1200)
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'rl-one')
    let calls = 0
    const fail429 = async () => {
      calls++
      const e = new Error('HTTP 429')
      e.status = 429
      e.headers = h('garbage')
      throw e
    }
    const cache = {}
    const row = await profileUsage(tmpHome, 'rl-one', false, fail429, cache)
    assert.match(row.note, /429/)
    const hit = Object.values(cache)[0]
    assert.equal(Number.isFinite(hit.retry_at), true)
    await profileUsage(tmpHome, 'rl-one', false, fail429, cache, true) // even forced, no second request
    assert.equal(calls, 1)
    // two runs in parallel: the one that saves later must keep the other's entry
    const file = path.join(tmpHome, '.config', 'claude-cli-profiles', '.usage-cache.json')
    fs.writeFileSync(file, JSON.stringify({ 'other|x@y': { limits: [], at: 1 } }))
    await refreshUsage(tmpHome, ['rl-one'], fail429)
    const disk = JSON.parse(fs.readFileSync(file, 'utf-8'))
    assert.ok(disk['other|x@y'])
  })

  test('regressions: alias vs profile name, failed-fetch candidate, schedule removal, auto repair stamp', () => {
    login(tmpHome, 'p', 'tok-p')
    saveProfile(tmpHome, 'rg-personal')
    login(tmpHome, 'w', 'tok-w')
    saveProfile(tmpHome, 'rg-work')
    saveProfile(tmpHome, 'constructor')
    // a real profile wins over an alias of the same name, and Object.prototype keys are not aliases
    assert.throws(() => setAlias(tmpHome, 'rg-work', 'rg-personal'), /đã là tên một profile/)
    fs.writeFileSync(path.join(tmpHome, '.config', 'claude-cli-profiles', '.aliases.json'), JSON.stringify({ 'rg-work': 'rg-personal' }))
    assert.equal(resolveProfileOrAlias(tmpHome, 'rg-work'), 'rg-work')
    assert.equal(resolveProfileOrAlias(tmpHome, 'constructor'), 'constructor')

    // a profile whose last fetch failed is not "0% used"
    swapProfile(tmpHome, 'constructor')
    const config = { enabled: true, threshold: 95, safeguardThreshold: null }
    const cache = {
      'rg-personal|p@example.com': { limits: [['5 giờ', 10, '']] },
      'rg-work|w@example.com': { at: Date.now() / 1000, note: 'lỗi HTTP 401 (token hết hạn/bị thu hồi)' },
    }
    assert.equal(findNextProfile(tmpHome, { config, cache }), 'rg-personal')

    // removing a rule clears the index-keyed `applied`
    addScheduleRule(tmpHome, '09:00-12:00', 'rg-personal')
    addScheduleRule(tmpHome, '13:00-18:00', 'rg-work')
    checkSchedule(tmpHome, config, {}, new Date(2026, 9, 10, 10))
    removeScheduleRule(tmpHome, '1')
    assert.deepEqual(checkSchedule(tmpHome, config, {}, new Date(2026, 9, 10, 13, 30)), { from: 'rg-personal', to: 'rg-work' })

    // a tick that finds nothing expired does not block repair for 6h
    setAutoRepair(tmpHome, true)
    const spawned = []
    assert.equal(maybeAutoRepair(tmpHome, () => spawned.push(1)), false)
    const f = path.join(tmpHome, '.config', 'claude-cli-profiles', 'rg-personal.json')
    fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf-8')), credentials: JSON.stringify({ claudeAiOauth: { accessToken: 'x', expiresAt: Date.now() - 1, refreshToken: 'r' } }) }))
    assert.equal(maybeAutoRepair(tmpHome, () => spawned.push(1)), true)
  })

  test('a fresh cache is served without reading the live credentials, and is not rewritten', async () => {
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'fc-one')
    const cacheFile = path.join(tmpHome, '.config', 'claude-cli-profiles', '.usage-cache.json')
    writeFreshCache(cacheFile, { 'fc-one|a@example.com': { limits: [['5 giờ', 42, '']] } })
    fs.rmSync(path.join(tmpHome, '.claude', '.credentials.json')) // reading it now would say "no token"
    const mtime = fs.statSync(cacheFile).mtimeMs
    await refreshUsage(tmpHome, ['fc-one'], () => assert.fail('fetched'))
    assert.equal(fs.statSync(cacheFile).mtimeMs, mtime)
    const row = await profileUsage(tmpHome, 'fc-one', true, () => assert.fail('fetched'), loadUsageCache(tmpHome))
    assert.equal(row.limits[0][1], 42)
  })

  test('regressions: unreadable live credentials, nested temp, DST night', () => {
    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'r2-b')
    login(tmpHome, 'c', 'tok-c')
    saveProfile(tmpHome, 'r2-c')
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'r2-a')
    // the live token cannot be read (locked Keychain): the saved one survives the re-save on swap
    fs.rmSync(path.join(tmpHome, '.claude', '.credentials.json'))
    swapProfile(tmpHome, 'r2-c')
    const saved = JSON.parse(fs.readFileSync(path.join(tmpHome, '.config', 'claude-cli-profiles', 'r2-a.json'), 'utf-8'))
    assert.match(saved.credentials, /tok-a/)

    // temp on top of temp returns to the profile before the first one
    tempSwap(tmpHome, 'r2-a', '10m')
    tempSwap(tmpHome, 'r2-b', '10m')
    assert.equal(loadTempProfile(tmpHome).originalProfile, 'r2-c')

    // an overnight window keeps one key across a 23-hour day (only bites where the TZ has DST)
    const rules = [{ from: '22:00', to: '06:00', profile: 'r2-b' }]
    const key = h => activeScheduleRule(rules, new Date(2026, 2, 30, h, 30)).key
    assert.equal(key(0), '2026-03-29|0')
    assert.equal(key(1), '2026-03-29|0')
  })

  test('macOS: Keychain first, every existing copy updated, a long payload never goes on argv', () => {
    // a fake `security` on PATH that keeps items as files and logs its argv
    const bin = path.join(tmpHome, 'bin')
    const kc = path.join(tmpHome, 'kc')
    fs.mkdirSync(bin)
    fs.mkdirSync(kc)
    fs.writeFileSync(
      path.join(bin, 'security'),
      `#!/usr/bin/env node
const fs = require('fs'), p = require('path'), a = process.argv.slice(2), kc = ${JSON.stringify(kc)}
fs.appendFileSync(p.join(kc, 'argv.log'), a.join(' ') + '\\n')
const item = s => p.join(kc, Buffer.from(s).toString('hex'))
if (a[0] === 'find-generic-password') { try { process.stdout.write(fs.readFileSync(item(a[a.indexOf('-s') + 1]), 'utf-8')) } catch { process.exit(44) } }
else if (a[0] === 'delete-generic-password') fs.rmSync(item(a[a.indexOf('-s') + 1]), { force: true })
else if (a[0] === '-i') { const m = fs.readFileSync(0, 'utf-8').match(/-s "([^"]+)" -X "([0-9a-f]+)"/); fs.writeFileSync(item(m[1]), Buffer.from(m[2], 'hex').toString('utf-8')) }
`,
      { mode: 0o755 }
    )
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')
    const PATH = process.env.PATH
    Object.defineProperty(process, 'platform', { value: 'darwin' })
    process.env.PATH = `${bin}${path.delimiter}${PATH}`
    try {
      const file = path.join(tmpHome, '.claude', '.credentials.json')
      const item = path.join(kc, Buffer.from('Claude Code-credentials').toString('hex'))
      login(tmpHome, 'a', 'tok-file') // leaves a stale file next to the Keychain
      fs.writeFileSync(item, JSON.stringify({ claudeAiOauth: { accessToken: 'tok-keychain' } }))
      assert.match(readCredentials(tmpHome), /tok-keychain/)
      writeCredentials(tmpHome, JSON.stringify({ claudeAiOauth: { accessToken: 'tok-new' } }))
      assert.match(fs.readFileSync(item, 'utf-8'), /tok-new/)
      assert.match(fs.readFileSync(file, 'utf-8'), /tok-new/)
      // too long for `security -i`: the stale item is deleted, the file holds it, argv never sees it
      const long = JSON.stringify({ claudeAiOauth: { accessToken: 'tok-long' }, mcpOAuth: { pad: 'x'.repeat(3000) } })
      writeCredentials(tmpHome, long)
      assert.ok(!fs.existsSync(item))
      assert.equal(fs.readFileSync(file, 'utf-8'), long)
      assert.equal(readCredentials(tmpHome), long)
      assert.doesNotMatch(fs.readFileSync(path.join(kc, 'argv.log'), 'utf-8'), /746f6b2d|tok-/)
      // only the file in use: it is updated and no Keychain item is created to shadow it
      writeCredentials(tmpHome, JSON.stringify({ claudeAiOauth: { accessToken: 'tok-file-only' } }))
      assert.ok(!fs.existsSync(item))
      assert.match(fs.readFileSync(file, 'utf-8'), /tok-file-only/)
    } finally {
      Object.defineProperty(process, 'platform', platform)
      process.env.PATH = PATH
    }
  })

  test('regressions (round 3): stale temp origin, unrelated rule removal, network-failed candidate, webhook flag order', async () => {
    for (const n of ['r3-a', 'r3-b', 'r3-c', 'r3-d']) {
      login(tmpHome, n, `tok-${n}`)
      saveProfile(tmpHome, n)
    }
    swapProfile(tmpHome, 'r3-a')
    tempSwap(tmpHome, 'r3-b', '1h')
    assert.throws(() => tempSwap(tmpHome, 'r3-a', '1h'), /untemp/)
    swapProfile(tmpHome, 'r3-d') // a manual swap leaves the temp behind
    tempSwap(tmpHome, 'r3-c', '1h')
    assert.equal(loadTempProfile(tmpHome).originalProfile, 'r3-d')

    // removing a rule after the applied one keeps it applied (a manual swap inside its window stays)
    const config = { threshold: 95, safeguardThreshold: null }
    addScheduleRule(tmpHome, '09:00-12:00', 'r3-a')
    addScheduleRule(tmpHome, '13:00-18:00', 'r3-b')
    checkSchedule(tmpHome, config, {}, new Date(2026, 9, 10, 10))
    swapProfile(tmpHome, 'r3-d')
    removeScheduleRule(tmpHome, '2')
    assert.equal(checkSchedule(tmpHome, config, {}, new Date(2026, 9, 10, 10, 30)), null)

    // a network failure keeps the last numbers usable; a rejected token does not
    const cache = {
      'r3-a|r3-a@example.com': { limits: [['5 giờ', 30, '']], note: 'lỗi mạng: fetch failed' },
      'r3-b|r3-b@example.com': { limits: [['5 giờ', 5, '']], note: 'lỗi HTTP 401 (token hết hạn/bị thu hồi)' },
      'r3-c|r3-c@example.com': { limits: [['5 giờ', 60, '']] },
    }
    assert.equal(findNextProfile(tmpHome, { config: { ...config, enabled: true }, cache }), 'r3-a')

    assert.match((await runSwapCli(tmpHome, ['webhook', '--no-color', 'set', 'telegram', 'https://x'])).output, /không được phép/)
  })

  test('weekly report sums up quota, projects and swaps', () => {
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'wr-one')
    writeFreshCache(path.join(tmpHome, '.config', 'claude-cli-profiles', '.usage-cache.json'), {
      'wr-one|a@example.com': { limits: [['5 giờ', 30, ''], ['7 ngày', 60, '']] },
    })
    recordUsageSnapshot(tmpHome, 'wr-one', 10, null, '/w/app')
    recordUsageSnapshot(tmpHome, 'wr-one', 15, null, '/w/app')
    const text = weeklyReport(tmpHome)
    assert.match(text, /wr-one: 5h 30% · 7d 60%/)
    assert.match(text, /app 5%/)
    assert.match(text, /Chuyển profile 7 ngày qua: \d+ lần/)
  })

  test('settings lists every option and writes each through its own validation', () => {
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'st-main')
    const get = key => settingsList(tmpHome).find(r => r.key === key)
    assert.equal(get('auto.threshold').value, 95)
    assert.deepEqual(get('auto.primary').choices, ['', 'st-main'])
    setSetting(tmpHome, 'auto.threshold', '88')
    setSetting(tmpHome, 'auto.enabled', 'off')
    setSetting(tmpHome, 'auto.primary', 'st-main')
    setSetting(tmpHome, 'statusline', 'off')
    setSetting(tmpHome, 'balance', 'round-robin')
    assert.deepEqual(
      ['auto.threshold', 'auto.enabled', 'auto.primary', 'statusline', 'balance'].map(k => get(k).value),
      [88, false, 'st-main', 'off', 'round-robin']
    )
    assert.equal(loadAutoSwitchConfig(tmpHome).threshold, 88)
    assert.throws(() => setSetting(tmpHome, 'auto.threshold', '500'), /từ 1 đến 100/)
    assert.throws(() => setSetting(tmpHome, 'auto.primary', 'ghost'), /không tồn tại/)
    assert.throws(() => setSetting(tmpHome, 'nope', '1'), /Không có cài đặt/)
  })

  test('bare /profile opens with an overview: current profile, quota bars and every setting', () => {
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'ov-main')
    const cacheFile = path.join(tmpHome, '.config', 'claude-cli-profiles', '.usage-cache.json')
    writeFreshCache(cacheFile, { 'ov-main|a@example.com': { limits: [['5 giờ', 34, '20:00'], ['7 ngày', 91, '20:00']] } })
    setSetting(tmpHome, 'notify', 'on')
    const d = overviewData(tmpHome)
    assert.equal(d.profile, 'ov-main')
    assert.deepEqual(d.windows.map(w => [w.name, w.pct]), [['5h', 34], ['7d', 91]])
    assert.equal(d.settings.find(r => r.key === 'notify').icon, '🔔')
    const text = formatOverview(tmpHome, false)
    assert.match(text, /👤 ov-main a@example\.com/)
    assert.match(text, /7 ngày .*\] {2}91% 🔥/)
    assert.match(text, /🔔 notify +● bật/)
    assert.match(text, /🔁 auto\.return +○ tắt/)
    assert.doesNotMatch(text, /\x1b/)
  })

  test('auto step: each profile uses N% of its 5h window per stint, then the next one in order takes over, round and round', async () => {
    for (const n of ['s1', 's2', 's3']) {
      login(tmpHome, n, `tok-${n}`)
      saveProfile(tmpHome, n)
    }
    swapProfile(tmpHome, 's1')
    const cache = pct => Object.fromEntries(Object.entries(pct).map(([n, v]) => [`${n}|${n}@example.com`, { limits: [['5 giờ', v, '20:00'], ['7 ngày', 1, '20:00']] }]))
    const config = { enabled: true, threshold: 95, safeguardThreshold: null, order: ['s1', 's3', 's2'], step: 5, autoReturn: true, primaryProfile: 's1' }
    // first look starts the stint, no swap
    let res = await autoCheckAndSwap(tmpHome, { config, cache: cache({ s1: 10, s2: 0, s3: 0 }) })
    assert.equal(res.swapped, false)
    assert.deepEqual([loadStint(tmpHome).profile, loadStint(tmpHome).start], ['s1', 10])
    res = await autoCheckAndSwap(tmpHome, { config, cache: cache({ s1: 14, s2: 0, s3: 0 }) })
    assert.equal(res.swapped, false)
    // 15 - 10 = 5 → next in order is s3; its stint starts at its own %
    res = await autoCheckAndSwap(tmpHome, { config, cache: cache({ s1: 15, s2: 0, s3: 2 }) })
    assert.deepEqual([res.swapped, res.to, res.isStep], [true, 's3', true])
    assert.deepEqual([loadStint(tmpHome).profile, loadStint(tmpHome).start], ['s3', 2])
    // auto-return is held off while stepping, or s1 would come straight back
    res = await autoCheckAndSwap(tmpHome, { config, cache: cache({ s1: 15, s2: 0, s3: 3 }) })
    assert.equal(res.swapped, false)
    res = await autoCheckAndSwap(tmpHome, { config, cache: cache({ s1: 15, s2: 0, s3: 7 }) })
    assert.equal(res.to, 's2')
    res = await autoCheckAndSwap(tmpHome, { config, cache: cache({ s1: 15, s2: 6, s3: 7 }) })
    assert.equal(res.to, 's1') // wraps around
    // a target with no cached % yet must not start at 0 and bounce straight back once its real 40% arrives
    res = await autoCheckAndSwap(tmpHome, { config, cache: cache({ s1: 21, s2: 7 }) })
    assert.equal(res.to, 's3')
    assert.equal(loadStint(tmpHome).profile, 's1')
    res = await autoCheckAndSwap(tmpHome, { config, cache: cache({ s1: 21, s2: 7, s3: 40 }) })
    assert.equal(res.swapped, false)
    assert.deepEqual([loadStint(tmpHome).profile, loadStint(tmpHome).start], ['s3', 40])
    // a new 5h window (new reset time) starts a new stint even when the % has already climbed past the old start
    const withReset = (v, at) => ({ 's3|s3@example.com': { limits: [['5 giờ', v, '20:00', at]] } })
    await autoCheckAndSwap(tmpHome, { config, cache: withReset(40, '2026-10-23T10:00:00Z') })
    res = await autoCheckAndSwap(tmpHome, { config, cache: withReset(46, '2026-10-23T15:00:00Z') })
    assert.equal(res.swapped, false)
    assert.equal(loadStint(tmpHome).start, 46)
    // nobody to hand over to: a new stint starts here instead of a rescan on every prompt
    res = await autoCheckAndSwap(tmpHome, { config, cache: { ...cache({ s1: 96, s2: 96 }), ...withReset(52, '2026-10-23T15:00:00Z') } })
    assert.equal(res.swapped, false)
    assert.equal(loadStint(tmpHome).start, 52)
    // setting and CLI
    assert.equal(setSetting(tmpHome, 'auto.step', '5'), 5)
    assert.equal(loadAutoSwitchConfig(tmpHome).step, 5)
    assert.equal(await runCli(['auto', 'step', 'off'], tmpHome), 0)
    assert.equal(loadAutoSwitchConfig(tmpHome).step, null)
  })

  test('auto profiles: only the chosen profiles take part, each leaving at its own % left', async () => {
    for (const n of ['ap1', 'ap2', 'ap3', 'ap4']) {
      login(tmpHome, n, `tok-${n}`)
      saveProfile(tmpHome, n)
    }
    swapProfile(tmpHome, 'ap1')
    const cache = pct => Object.fromEntries(Object.entries(pct).map(([n, v]) => [`${n}|${n}@example.com`, { limits: [['5 giờ', v, '20:00'], ['7 ngày', 1, '20:00']] }]))
    const config = { enabled: true, threshold: 95, safeguardThreshold: null, order: [], profiles: { ap1: 20, ap2: 50, ap3: null } }
    // 79% used is 21% left: stays; 80% used is 20% left: leaves
    let res = await autoCheckAndSwap(tmpHome, { config, cache: cache({ ap1: 79, ap2: 0, ap3: 0, ap4: 0 }) })
    assert.deepEqual([res.swapped, res.threshold], [false, 80])
    // ap4 is idle but not chosen; ap2 is past its own 50%; ap3 follows the shared threshold
    res = await autoCheckAndSwap(tmpHome, { config, cache: cache({ ap1: 80, ap2: 50, ap3: 90, ap4: 0 }) })
    assert.deepEqual([res.swapped, res.to], [true, 'ap3'])
    res = await autoCheckAndSwap(tmpHome, { config, cache: cache({ ap1: 80, ap2: 50, ap3: 94, ap4: 0 }) })
    assert.equal(res.swapped, false)
    // the most room before its own limit wins: ap1 has 40 points to go, ap2 only 30 although it used less
    res = await autoCheckAndSwap(tmpHome, { config, cache: cache({ ap1: 40, ap2: 20, ap3: 95, ap4: 0 }) })
    assert.equal(res.to, 'ap1')
    // nobody chosen has room: no fallback to a profile that was left out
    res = await autoCheckAndSwap(tmpHome, { config, cache: cache({ ap1: 80, ap2: 50, ap3: 95, ap4: 0 }) })
    assert.deepEqual([res.swapped, res.reason], [false, 'no_candidate'])
    // auto-return does not bring back a profile that was left out
    res = await autoCheckAndSwap(tmpHome, { config: { ...config, autoReturn: true, primaryProfile: 'ap4' }, cache: cache({ ap1: 10, ap2: 0, ap3: 0, ap4: 0 }) })
    assert.equal(res.swapped, false)

    // CLI: own %, a shared trailing %, `all`; bad input is refused and changes nothing
    const saved = () => loadAutoSwitchConfig(tmpHome).profiles
    assert.equal(await runCli(['auto', 'profiles', 'ap1:10,ap2:20%,ap3'], tmpHome), 0)
    assert.deepEqual(saved(), { ap1: 10, ap2: 20, ap3: null })
    for (const bad of ['ap1:', 'ap1:100', 'ap1:-5', 'ap1:abc', 'ap1:1:2', 'nobody:10']) {
      assert.equal(await runCli(['auto', 'profiles', bad], tmpHome), 1, bad)
    }
    assert.deepEqual(saved(), { ap1: 10, ap2: 20, ap3: null })
    assert.equal(await runCli(['auto', 'profiles', 'ap1,ap2:30', 'ap3', '15'], tmpHome), 0)
    assert.deepEqual(saved(), { ap1: 15, ap2: 30, ap3: 15 })
    assert.equal(settingsList(tmpHome).find(r => r.key === 'auto.profiles').value, 'ap1:15,ap2:30,ap3:15')

    for (const bad of ['ap1,none', 'ap1:10,ap1:20', ',']) {
      assert.equal(await runCli(['auto', 'profiles', bad], tmpHome), 1, bad)
    }
    assert.deepEqual(saved(), { ap1: 15, ap2: 30, ap3: 15 })
    // a number after a comma is a profile name, after a space the shared %; both at once is refused
    login(tmpHome, '7', 'tok-7')
    saveProfile(tmpHome, '7')
    assert.equal(await runCli(['auto', 'profiles', 'ap1,7'], tmpHome), 0)
    assert.deepEqual(Object.entries(saved()).sort(), [['7', null], ['ap1', null]])
    assert.equal(await runCli(['auto', 'profiles', 'ap1', '7'], tmpHome), 1)
    assert.equal(await runCli(['auto', 'profiles', 'ap1', '7%'], tmpHome), 0)
    assert.deepEqual(saved(), { ap1: 7 })
    // `all <%>`: that % for every profile there is
    assert.equal(await runCli(['auto', 'profiles', 'all', '10'], tmpHome), 0)
    assert.deepEqual([saved().ap4, saved()['7']], [10, 10])
    // a chosen profile deleted since is shown, and does not block saving the rest
    setSetting(tmpHome, 'auto.profiles', 'ap1:15,7:20')
    deleteProfile(tmpHome, '7')
    const row = settingsList(tmpHome).find(r => r.key === 'auto.profiles')
    assert.deepEqual([row.gone, row.choices.includes('7')], [['7'], true])
    setSetting(tmpHome, 'auto.profiles', 'ap1:12,7:20')
    assert.deepEqual(saved(), { ap1: 12, 7: 20 })
    // least-used compares plain usage, whatever each profile's own limit
    const lu = { config: { ...config, profiles: { ap2: 50, ap3: 5 } }, cache: cache({ ap1: 0, ap2: 20, ap3: 40 }) }
    assert.equal(findNextProfile(tmpHome, { ...lu, balance: { enabled: true, mode: 'least-used' } }), 'ap2')
    assert.equal(findNextProfile(tmpHome, { ...lu, balance: { enabled: false } }), 'ap3')
    setSetting(tmpHome, 'auto.profiles', 'ap1:15,ap2:30,ap3:15')

    // a rename keeps the choice; other settings do not wipe it
    renameProfile(tmpHome, 'ap2', 'ap2new')
    setSetting(tmpHome, 'auto.threshold', '90')
    assert.deepEqual(saved(), { ap1: 15, ap2new: 30, ap3: 15 })
    assert.equal(await runCli(['auto', 'profiles', 'all'], tmpHome), 0)
    assert.equal(saved(), null)
  })

  test('auto forecast: switches when the burn rate reaches the threshold within N minutes, not on stale readings', async () => {
    for (const n of ['f1', 'f2']) {
      login(tmpHome, n, `tok-${n}`)
      saveProfile(tmpHome, n)
    }
    swapProfile(tmpHome, 'f1')
    const now = Date.now()
    // 80% → 90% in 9 minutes: 60%/h, so 95% is about 5 minutes away from the last reading
    const burning = last => ({ f1: [{ timestamp: last - 9 * 60000, util5h: 80 }, { timestamp: last, util5h: 90 }] })
    fs.writeFileSync(usageHistoryFile(tmpHome), JSON.stringify(burning(now - 60000)))
    const cache = { 'f1|f1@example.com': { limits: [['5 giờ', 90, '20:00']] }, 'f2|f2@example.com': { limits: [['5 giờ', 0, '20:00']] } }
    const config = { enabled: true, threshold: 95, safeguardThreshold: null, order: [], step: null, autoReturn: false, primaryProfile: null, forecast: 30 }

    let res = await autoCheckAndSwap(tmpHome, { config, cache })
    assert.deepEqual([res.swapped, res.to], [true, 'f2'])
    assert.match(res.reason, /Dự báo chạm ngưỡng 95%/)

    // within 6 minutes of 95%, but not of f1's own 99%
    swapProfile(tmpHome, 'f1')
    res = await autoCheckAndSwap(tmpHome, { config: { ...config, forecast: 6, profiles: { f1: 1, f2: null } }, cache })
    assert.equal(res.swapped, false)

    // about 5 minutes away is not within 1 minute, and 0 (null) turns the check off
    swapProfile(tmpHome, 'f1')
    res = await autoCheckAndSwap(tmpHome, { config: { ...config, forecast: 1 }, cache })
    assert.equal(res.swapped, false)
    res = await autoCheckAndSwap(tmpHome, { config: { ...config, forecast: null }, cache })
    assert.equal(res.swapped, false)

    // a reading 30 minutes old is stale: the forecast is not trusted, so nothing moves
    fs.writeFileSync(usageHistoryFile(tmpHome), JSON.stringify(burning(now - 30 * 60000)))
    res = await autoCheckAndSwap(tmpHome, { config, cache })
    assert.equal(res.swapped, false)

    // setting and CLI
    assert.equal(setSetting(tmpHome, 'auto.forecast', '30'), 30)
    assert.equal(loadAutoSwitchConfig(tmpHome).forecast, 30)
    assert.throws(() => setSetting(tmpHome, 'auto.forecast', '0.5'), /1 đến 1440/)
    assert.equal(await runCli(['auto', 'forecast', 'off'], tmpHome), 0)
    assert.equal(loadAutoSwitchConfig(tmpHome).forecast, null)
  })

  test('auto confirm: an automatic swap waits for a yes, `auto check --yes` carries it out', async () => {
    for (const n of ['c1', 'c2']) {
      login(tmpHome, n, `tok-${n}`)
      saveProfile(tmpHome, n)
    }
    swapProfile(tmpHome, 'c1')
    const cache = { 'c1|c1@example.com': { limits: [['5 giờ', 97, '20:00']] }, 'c2|c2@example.com': { limits: [['5 giờ', 0, '20:00']] } }
    const config = { enabled: true, threshold: 95, safeguardThreshold: null, order: [], step: null, autoReturn: false, primaryProfile: null }

    let res = await autoCheckAndSwap(tmpHome, { config, cache, ask: true })
    assert.deepEqual([res.swapped, res.reason, res.from, res.to], [false, 'confirm', 'c1', 'c2'])
    assert.match(res.why, /97%/)
    assert.equal(currentProfile(tmpHome), 'c1') // nothing moved yet
    // hold (another live session) still wins over asking
    res = await autoCheckAndSwap(tmpHome, { config, cache, ask: true, hold: true })
    assert.equal(res.reason, 'held')
    res = await autoCheckAndSwap(tmpHome, { config, cache })
    assert.deepEqual([res.swapped, res.to], [true, 'c2'])

    // CLI: the pending swap is one machine-read line, and --yes skips the question
    swapProfile(tmpHome, 'c1')
    assert.equal(setSetting(tmpHome, 'auto.confirm', 'on'), true)
    writeFreshCache(path.join(tmpHome, '.config', 'claude-cli-profiles', '.usage-cache.json'), cache)
    const lines = []
    const orig = console.log
    console.log = (...a) => lines.push(a.join(' '))
    try {
      await runCli(['auto', 'check'], tmpHome)
      assert.equal(currentProfile(tmpHome), 'c1')
      await runCli(['auto', 'check', '--yes'], tmpHome)
    } finally {
      console.log = orig
    }
    const line = lines.find(l => l.startsWith('[auto-confirm] '))
    assert.equal(JSON.parse(line.slice('[auto-confirm] '.length)).to, 'c2')
    assert.equal(currentProfile(tmpHome), 'c2')
    assert.equal(await runCli(['auto', 'confirm', 'off'], tmpHome), 0)
    assert.equal(loadAutoSwitchConfig(tmpHome).confirm, false)
  })

  test('settings pane data: every profile with its cached quota, and each feature item with the argv that removes it', async () => {
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'pn-main')
    login(tmpHome, 'b', 'tok-b')
    saveProfile(tmpHome, 'pn-alt')
    const cacheFile = path.join(tmpHome, '.config', 'claude-cli-profiles', '.usage-cache.json')
    writeFreshCache(cacheFile, { 'pn-main|a@example.com': { limits: [['5 giờ', 40, '20:00'], ['7 ngày', 10, '20:00']] } })
    await runCli(['alias', 'pm', 'pn-main'], tmpHome)
    await runCli(['schedule', '09:00-18:00', 'pn-main'], tmpHome)
    await runCli(['webhook', 'set', 'slack', 'https://hooks.slack.com/services/SECRET'], tmpHome)
    const d = panelData(tmpHome)
    assert.equal(d.profile, 'pn-alt')
    assert.deepEqual(d.profileList.find(p => p.name === 'pn-main').windows.map(w => w.pct), [40, 10])
    const f = Object.fromEntries(d.features.map(x => [x.key, x.items]))
    assert.deepEqual(f.alias, [{ text: 'pm → pn-main', remove: ['unalias', 'pm'] }])
    assert.deepEqual(f.schedule[0].remove, ['unschedule', '09:00-18:00', 'pn-main'])
    await runCli(f.schedule[0].remove, tmpHome)
    assert.equal(loadSchedule(tmpHome).rules.length, 0)
    assert.deepEqual(f.webhook[0].remove, ['webhook', 'unset', 'slack'])
    assert.doesNotMatch(JSON.stringify(d), /SECRET/)
  })

  test('forecast reads a burst after an idle stretch at its real pace, not averaged over the idle hours', () => {
    const now = Date.now()
    const idle = Array.from({ length: 72 }, (_, i) => ({ timestamp: now - (72 - i) * 3600000 - 600000, util5h: 0, util7d: 0 }))
    const history = { burst: [...idle, { timestamp: now - 600000, util5h: 0 }, { timestamp: now - 300000, util5h: 10 }, { timestamp: now, util5h: 40 }] }
    const f = calculateForecast(tmpHome, 'burst', 95, history)
    assert.equal(f.trend, 'increasing')
    assert.ok(f.burnRatePerHour > 100, `burn rate ${f.burnRatePerHour}`)
  })

  test('auto check refreshes the current quota even with auto-switch off, so the status line is not stale', async () => {
    login(tmpHome, 'a', 'tok-a')
    saveProfile(tmpHome, 'off-one')
    const fetched = []
    const res = await autoCheckAndSwap(tmpHome, {
      config: { enabled: false },
      fetchFn: async token => (fetched.push(token), { five_hour: { utilization: 42, resets_at: new Date(Date.now() + 3600000).toISOString() } }),
    })
    assert.equal(res.reason, 'disabled')
    assert.deepEqual(fetched, ['tok-a'])
    assert.equal(statusLineData(tmpHome).windows[0].pct, 42)
  })

  test('upgrade refreshes the marketplace, then updates the plugin, and stops on failure', () => {
    const seen = []
    const ok = (bin, args) => (seen.push([bin, ...args]), { status: 0, stdout: `${args[1]} ok\n`, stderr: '' })
    assert.equal(upgradePlugin(ok), 'marketplace ok\nupdate ok')
    assert.deepEqual(seen, [
      ['claude', 'plugin', 'marketplace', 'update', 'claude-swap'],
      ['claude', 'plugin', 'update', 'profile-swap@claude-swap'],
    ])

    let n = 0
    const failFirst = () => (n++, { status: 1, stdout: '', stderr: 'network down' })
    assert.throws(() => upgradePlugin(failFirst), /marketplace update claude-swap' thất bại \(mã 1\):\nnetwork down/)
    assert.equal(n, 1)
    assert.throws(() => upgradePlugin(() => ({ error: new Error('ENOENT') })), /Không chạy được/)
  })

  test('smart load balancing: modes, config and CLI', async () => {
    login(tmpHome, 'bal_a', 'tok-bal-a')
    saveProfile(tmpHome, 'bal_a')
    login(tmpHome, 'bal_b', 'tok-bal-b')
    saveProfile(tmpHome, 'bal_b')

    const cfg = loadBalanceConfig(tmpHome)
    assert.equal(cfg.enabled, false)
    assert.equal(cfg.mode, 'least-used')

    saveBalanceConfig(tmpHome, { enabled: true, mode: 'round-robin' })
    const next1 = getNextBalancedProfile(tmpHome)
    assert.ok(['bal_a', 'bal_b'].includes(next1))

    assert.equal(await runCli(['balance', 'status'], tmpHome), 0)
    assert.equal(await runCli(['balance', 'on'], tmpHome), 0)
    assert.equal(await runCli(['balance', 'mode', 'least-used'], tmpHome), 0)
    assert.equal(await runCli(['balance', 'pool', 'all'], tmpHome), 0)
    assert.equal(await runCli(['balance', 'next'], tmpHome), 0)
    assert.equal(await runCli(['balance', 'off'], tmpHome), 0)
  })

  test('balance on drives auto-switch: round-robin rotates, least-used and pools apply, order is overridden', () => {
    for (const n of ['b1', 'b2', 'b3']) {
      login(tmpHome, n, `tok-${n}`)
      saveProfile(tmpHome, n)
    }
    swapProfile(tmpHome, 'b1')
    const config = { enabled: true, threshold: 95, order: ['b3'], safeguardThreshold: null }
    const cache = {
      'b2|b2@example.com': { limits: [['5 giờ', 50, '']] },
      'b3|b3@example.com': { limits: [['5 giờ', 10, '']] },
    }
    // off: `order` decides
    assert.equal(findNextProfile(tmpHome, { config, cache }), 'b3')
    // round-robin: next name after the current one, wrapping around
    const rr = { enabled: true, mode: 'round-robin', pool: 'all' }
    assert.equal(findNextProfile(tmpHome, { config, cache, balance: rr }), 'b2')
    swapProfile(tmpHome, 'b3')
    assert.equal(findNextProfile(tmpHome, { config, cache, balance: rr }), 'b1')
    // least-used: lowest 5h usage, `order` ignored
    swapProfile(tmpHome, 'b1')
    const lu = { enabled: true, mode: 'least-used', pool: 'all' }
    assert.equal(findNextProfile(tmpHome, { config: { ...config, order: ['b2'] }, cache, balance: lu }), 'b3')
    // balance pool filters candidates; exhausted profiles are never picked
    addProfileTag(tmpHome, 'b2', 'team')
    assert.equal(findNextProfile(tmpHome, { config, cache, balance: { ...lu, pool: 'team' } }), 'b2')
    const full = { ...cache, 'b2|b2@example.com': { limits: [['5 giờ', 99, '']] } }
    assert.equal(findNextProfile(tmpHome, { config, cache: full, balance: { ...lu, pool: 'team' } }), null)
  })

  test('CLAUDE_CONFIG_DIR is honoured for the real home and run sessions are protected', () => {
    const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, DIR: process.env.CLAUDE_CONFIG_DIR }
    const restore = () => {
      for (const [k, v] of [['HOME', saved.HOME], ['USERPROFILE', saved.USERPROFILE], ['CLAUDE_CONFIG_DIR', saved.DIR]]) {
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      }
    }
    try {
      process.env.HOME = process.env.USERPROFILE = tmpHome // os.homedir() === tmpHome
      const custom = path.join(tmpHome, 'custom-claude')
      process.env.CLAUDE_CONFIG_DIR = custom
      const loginCustom = (account, token) => {
        fs.mkdirSync(custom, { recursive: true })
        fs.writeFileSync(path.join(custom, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: `${account}@example.com`, accountUuid: `uuid-${account}` } }))
        fs.writeFileSync(path.join(custom, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: token } }))
      }
      loginCustom('a', 'tok-a')
      saveProfile(tmpHome, 'ca')
      loginCustom('b', 'tok-b')
      saveProfile(tmpHome, 'cb')
      swapProfile(tmpHome, 'ca')
      const live = JSON.parse(fs.readFileSync(path.join(custom, '.claude.json'), 'utf-8'))
      assert.equal(live.oauthAccount.emailAddress, 'a@example.com') // edited the dir Claude Code reads
      assert.ok(!fs.existsSync(path.join(tmpHome, '.claude.json'))) // not ~/.claude.json
      assert.equal(readCurrent(tmpHome), 'ca')

      // inside a `/profile run` session: swapping is refused, the pointer is the session's profile
      const sDir = prepareSession(tmpHome, 'cb')
      process.env.CLAUDE_CONFIG_DIR = sDir
      assert.equal(isolatedSession(tmpHome), 'cb')
      assert.equal(currentProfile(tmpHome), 'cb')
      assert.throws(() => swapProfile(tmpHome, 'ca'), /session cô lập/)

      // logging into another account inside the session must not overwrite profile cb on exit
      fs.writeFileSync(path.join(sDir, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'x@example.com', accountUuid: 'uuid-x' } }))
      syncSessionBack(tmpHome, 'cb', sDir)
      assert.equal(profileEmail(tmpHome, 'cb'), 'b@example.com')
    } finally {
      restore()
    }
    // a home other than os.homedir() is never redirected
    process.env.CLAUDE_CONFIG_DIR = path.join(tmpHome, 'elsewhere')
    try {
      assert.equal(isolatedSession(tmpHome), null)
    } finally {
      restore()
    }
  })

  test('webhook configuration, payload dispatch and CLI', async () => {
    const cfg = loadWebhookConfig(tmpHome)
    assert.equal(cfg.telegram, null)

    saveWebhookConfig(tmpHome, {
      discord: 'https://discord.com/api/webhooks/mock',
    })
    const updated = loadWebhookConfig(tmpHome)
    assert.equal(updated.discord, 'https://discord.com/api/webhooks/mock')

    assert.equal(await runCli(['webhook', 'status'], tmpHome), 0)
    assert.equal(await runCli(['webhook', 'set', 'discord', 'https://discord.com/api/webhooks/test'], tmpHome), 0)
    assert.equal(await runCli(['webhook', 'unset', 'discord'], tmpHome), 0)
    assert.equal(loadWebhookConfig(tmpHome).discord, null) // merge-on-save used to bring it back
    assert.equal(maskUrl('https://api.telegram.org/bot123:SECRET/sendMessage'), 'https://api.telegram.org/…')
  })

  test('budget limits, cost reporting and CLI', async () => {
    login(tmpHome, 'bud_user', 'tok-bud')
    saveProfile(tmpHome, 'bud_user')

    setBudgetLimit(tmpHome, 'bud_user', 45.5)
    const cfg = loadBudgetConfig(tmpHome)
    assert.equal(cfg.limits['bud_user'], 45.5)

    const rep = formatBudgetReport(tmpHome, 'vi')
    assert.match(rep, /bud_user: 45.50 USD/)

    assert.equal(await runCli(['budget', 'status'], tmpHome), 0)
    assert.equal(await runCli(['budget', 'set', 'bud_user', '60'], tmpHome), 0)
    assert.equal(await runCli(['budget', 'unset', 'bud_user'], tmpHome), 0)
  })

  test('masking and safe share configuration', async () => {
    assert.equal(isMaskingEnabled(tmpHome), false)
    setMasking(tmpHome, true)
    assert.equal(isMaskingEnabled(tmpHome), true)

    assert.equal(maskEmail('john.doe@example.com', true), 'jo***@example.com')

    login(tmpHome, 'share_acc', 'tok-secret')
    saveProfile(tmpHome, 'share_acc')

    const outPath = path.join(tmpHome, 'safe-share.json')
    const res = exportSafeShare(tmpHome, outPath)
    assert.ok(fs.existsSync(outPath))
    const parsed = JSON.parse(fs.readFileSync(outPath, 'utf-8'))
    assert.ok(parsed.profiles['share_acc'])
    assert.ok(!parsed.profiles['share_acc'].credentials)
    assert.ok(!parsed.profiles['share_acc'].claude_json)

    assert.equal(await runCli(['mask', 'on'], tmpHome), 0)
    assert.equal(await runCli(['mask', 'off'], tmpHome), 0)
    assert.equal(await runCli(['share'], tmpHome), 0)
  })

  test('shell completion generators', async () => {
    const bash = generateCompletion('bash')
    assert.match(bash, /complete -F _claude_swap_completions/)
    assert.match(bash, /balance/)
    assert.match(bash, /webhook/)
    assert.match(bash, /web/)

    const zsh = generateCompletion('zsh')
    assert.match(zsh, /compdef _claude_swap/)

    const fish = generateCompletion('fish')
    assert.match(fish, /complete -c swap.js/)

    assert.equal(await runCli(['completion', 'bash'], tmpHome), 0)
    assert.equal(await runCli(['completion', 'zsh'], tmpHome), 0)
    assert.equal(await runCli(['completion', 'fish'], tmpHome), 0)
  })

  test('web dashboard server and API endpoints', async () => {
    login(tmpHome, 'web_a', 'tok-web-a')
    saveProfile(tmpHome, 'web_a')
    login(tmpHome, 'web_b', 'tok-web-b')
    saveProfile(tmpHome, 'web_b')

    const data = getDashboardData(tmpHome)
    assert.ok(Array.isArray(data.profiles))
    assert.equal(data.profiles.length, 2)
    assert.ok(data.auto)
    assert.ok(data.balance)

    const dash = await startWebDashboard(tmpHome, { port: 3799, open: false })
    try {
    assert.ok(dash.url.includes('3799'))

    // Verify GET /
    const htmlRes = await fetch(dash.url)
    assert.equal(htmlRes.status, 200)
    const htmlText = await htmlRes.text()
    assert.match(htmlText, /claude-swap/)
    assert.match(htmlText, /Web UI/)

    // the API needs the per-launch token; GET / alone must not reveal it
    assert.ok(!htmlText.includes(dash.token))
    assert.equal((await fetch(`${dash.url}/api/data`)).status, 401)
    const auth = { 'X-Dashboard-Token': dash.token }

    // a malformed request target gets a 400 instead of killing the server
    const raw = await new Promise(resolve => {
      const sock = net.connect(dash.port, '127.0.0.1', () => sock.end('GET http://[ HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n'))
      let out = ''
      sock.on('data', d => (out += d)).on('close', () => resolve(out)).on('error', () => resolve(out))
    })
    assert.match(raw, /^HTTP\/1\.1 400/)
    assert.equal((await fetch(`${dash.url}/api/data`, { headers: auth })).status, 200)
    assert.match((await runSwapCli(tmpHome, ['webhook', 'set', 'telegram', 'https://x'])).output, /không được phép/)
    // the dashboard's API key card: the key travels on stdin (--password-stdin), never argv
    const keyHome = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-key-'))
    try {
      login(keyHome, 'wk_a', 'tok-a')
      saveProfile(keyHome, 'wk')
      assert.equal((await runSwapCli(keyHome, ['api-key', 'wk'], 'sk-ant-api03-WEBKEY')).code, 0)
      assert.equal(JSON.parse(fs.readFileSync(profilePath(keyHome, 'wk'), 'utf-8')).claude_json.primaryApiKey, 'sk-ant-api03-WEBKEY')
      assert.match((await runSwapCli(keyHome, ['api-key', 'wk', 'sk-ant-api03-ARGV'])).output, /ô mật khẩu/)
    } finally {
      fs.rmSync(keyHome, { recursive: true, force: true })
    }
    await assert.rejects(pickPath('nope'), /không hợp lệ/)
    const badPick = await fetch(`${dash.url}/api/action`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify({ action: 'pick_path', mode: 'nope' }) })
    assert.notEqual(badPick.status, 200)

    // Verify GET /api/data
    const dataRes = await fetch(`${dash.url}/api/data`, { headers: auth })
    assert.equal(dataRes.status, 200)
    const json = await dataRes.json()
    assert.equal(json.profiles.length, 2)
    assert.ok(json.settingsList.some(r => r.key === 'auto.step'))
    assert.ok(Array.isArray(json.featureItems) && json.featureItems.some(f => f.key === 'alias'))
    assert.match(await (await fetch(dash.url)).text(), /function renderAllSettings/)

    // Verify POST /api/action swap
    const actRes = await fetch(`${dash.url}/api/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify({ action: 'swap', profile: 'web_b' }),
    })
    assert.equal(actRes.status, 200)
    assert.equal(currentProfile(tmpHome), 'web_b')
    // a live session on the current profile refuses the swap; the confirm resends it with force
    recordPresence(tmpHome, 'web_b', 'other-session')
    const webSwap = (profile, force) => fetch(`${dash.url}/api/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify({ action: 'swap', profile, force }),
    })
    assert.match((await (await webSwap('web_a', false)).json()).error, /phiên khác đang dùng/)
    assert.equal((await webSwap('web_a', true)).status, 200)
    assert.equal(currentProfile(tmpHome), 'web_a')
    assert.equal((await webSwap('web_b', false)).status, 200) // no session is live on web_a
    assert.equal(currentProfile(tmpHome), 'web_b')
    fs.rmSync(path.join(tmpHome, '.config', 'claude-cli-profiles', '.presence.json'))
    assert.match(dash.url, /^http:\/\/127\.0\.0\.1:/)

    // stats tab data: the swap above is in the history, a usage snapshot shows up per profile
    assert.match(htmlText, /id="tab-stats"/)
    assert.match(htmlText, /id="tab-features"/)

    // "All features" tab: whitelisted subcommands run in a child against this home
    const cli = async (args, password) => (await fetch(`${dash.url}/api/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify({ action: 'cli', args, password }),
    })).json()
    const tagged = await cli(['tag', 'web_a', 'corp'])
    assert.equal(tagged.ok, true, tagged.output)
    assert.deepEqual(getProfileTags(tmpHome, 'web_a'), ['corp'])
    assert.equal((await cli(['run', 'web_a'])).ok, false) // interactive: CLI only
    assert.equal((await cli(['login', 'web_a'])).ok, false) // needs a TTY: CLI only
    assert.equal((await cli(['codex', 'list'])).ok, true)
    assert.equal((await cli(['note', 'web_a', 'việc công ty'])).ok, true)
    assert.match((await cli(['export-config'])).output, /việc công ty/)
    assert.equal((await cli(['export', 'x.enc', '--password', 'pw'])).ok, false) // never on argv
    const enc = path.join(tmpHome, 'web.enc')
    const exported = await cli(['export', enc], 'pw-web')
    assert.equal(exported.ok, true, exported.output)
    assert.ok(fs.existsSync(enc))
    assert.equal((await cli(['import-enc', enc], 'wrong')).ok, false)
    assert.equal((await cli(['swap', 'web_a'])).ok, true)

    recordUsageSnapshot(tmpHome, 'web_a', 30, 50)
    const stats = getDashboardData(tmpHome)
    assert.equal(stats.swapHistory[0].to, 'web_a')
    assert.equal(stats.usageHistory.web_a.length, 1)
    assert.equal(stats.forecast.web_a.hasData, false)

    // CSRF: a cross-site "simple" POST (text/plain) is refused
    const csrf = await fetch(`${dash.url}/api/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain', ...auth },
      body: JSON.stringify({ action: 'delete', profile: 'web_a' }),
    })
    assert.equal(csrf.status, 415)
    assert.ok(listProfiles(tmpHome).includes('web_a'))

    // "Thêm Profile" without a token must refuse an existing name instead of overwriting its tokens
    const before = fs.readFileSync(path.join(tmpHome, '.config', 'claude-cli-profiles', 'web_a.json'), 'utf-8')
    const dup = await fetch(`${dash.url}/api/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify({ action: 'add_profile', name: 'web_a' }),
    })
    assert.equal(dup.status, 400)
    assert.match((await dup.json()).error, /đã tồn tại/)
    assert.equal(fs.readFileSync(path.join(tmpHome, '.config', 'claude-cli-profiles', 'web_a.json'), 'utf-8'), before)

    // saving the form keeps auto-switch keys it does not show (order) and maps its short names
    const cfgFile = path.join(tmpHome, '.config', 'claude-cli-profiles', '.auto-switch.json')
    fs.writeFileSync(cfgFile, JSON.stringify({ enabled: true, threshold: 95, order: ['web_a'] }))
    await fetch(`${dash.url}/api/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify({ action: 'save_config', auto: { enabled: true, threshold: 90, safeguard: 70, primary: 'web_a', pool: 'all' } }),
    })
    // webhook URLs are secrets: stored in full, shown masked, and an empty field keeps the stored one
    const hook = 'https://api.telegram.org/bot123:SECRET/sendMessage?chat_id=1'
    const saveHook = webhook => fetch(`${dash.url}/api/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify({ action: 'save_config', webhook }),
    })
    await saveHook({ telegram: hook, evil: 'https://x.test', slack: 'javascript:alert(1)' })
    await saveHook({ telegram: '', discord: '' })
    assert.equal(loadWebhookConfig(tmpHome).telegram, hook)
    assert.equal(loadWebhookConfig(tmpHome).slack, null)
    assert.ok(!('evil' in JSON.parse(fs.readFileSync(path.join(tmpHome, '.config', 'claude-cli-profiles', '.webhook.json'), 'utf-8'))))
    const shown = await (await fetch(`${dash.url}/api/data`, { headers: auth })).text()
    assert.ok(!shown.includes('SECRET'))

    const saved = JSON.parse(fs.readFileSync(cfgFile, 'utf-8'))
    assert.deepEqual(saved.order, ['web_a'])
    assert.equal(saved.safeguardThreshold, 70)
    assert.equal(saved.primaryProfile, 'web_a')
    assert.equal(saved.pool, null)
    // who takes part, each with its own % left; a form without the field leaves the choice alone
    const saveAuto = auto => fetch(`${dash.url}/api/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify({ action: 'save_config', auto: { enabled: true, threshold: '90', safeguard: '70', primary: 'web_a', pool: 'all', ...auto } }),
    })
    assert.equal((await saveAuto({ profiles: { web_a: '12.5' } })).status, 200)
    assert.deepEqual(loadAutoSwitchConfig(tmpHome).profiles, { web_a: 12.5 })
    assert.equal((await saveAuto({})).status, 200)
    assert.deepEqual(loadAutoSwitchConfig(tmpHome).profiles, { web_a: 12.5 })
    // a refused % or name fails before any field is written
    for (const profiles of [{ web_a: '100' }, { nobody: null }]) assert.equal((await saveAuto({ threshold: '55', profiles })).status, 500)
    assert.equal(loadAutoSwitchConfig(tmpHome).threshold, 90)
    assert.equal((await saveAuto({ profiles: null })).status, 200)
    assert.equal(loadAutoSwitchConfig(tmpHome).profiles, null)
    // the page says why a profile would be skipped
    const blockOf = () => getDashboardData(tmpHome).profiles.find(p => p.name === 'web_a').autoBlock
    assert.equal(blockOf(), '')
    setSetting(tmpHome, 'auto.pool', 'team')
    assert.equal(blockOf(), 'pool')
    setSetting(tmpHome, 'auto.pool', 'all')
    // an empty number field is refused (it used to be stored as a null threshold), and no other key can be written
    const bad = await fetch(`${dash.url}/api/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify({ action: 'save_config', auto: { enabled: true, threshold: null, safeguard: 70, evil: 1 } }),
    })
    assert.equal(bad.status, 500)
    const after = JSON.parse(fs.readFileSync(cfgFile, 'utf-8'))
    assert.equal(after.threshold, 90)
    assert.ok(!('evil' in after))
    // deleting the only profile of an account is refused; the confirm resends it with force
    const webDelete = (force) => fetch(`${dash.url}/api/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify({ action: 'delete', profile: 'web_a', force }),
    })
    assert.match((await (await webDelete(false)).json()).error, /profile duy nhất giữ/)
    assert.ok(listProfiles(tmpHome).includes('web_a'))
    assert.equal((await webDelete(true)).status, 200)
    assert.ok(!listProfiles(tmpHome).includes('web_a'))
    } finally {
      dash.close() // a failed assertion must not leave the server holding the test process open
    }
  })

  test('a corrupt profile error never echoes the file content', () => {
    login(tmpHome, 'leak', 'tok-leak')
    saveProfile(tmpHome, 'leak')
    fs.writeFileSync(profilePath(tmpHome, 'leak'), '{"credentials": sk-ant-SECRET-TOKEN}')
    assert.throws(() => swapProfile(tmpHome, 'leak'), err => !err.message.includes('sk-ant') && /JSON/.test(err.message))
  })

  test('cross-platform helpers and quota labels', async () => {
    // a missing binary must not crash the process with an unhandled 'error' event
    spawnDetached('claude-swap-no-such-binary', [])
    await new Promise(r => setTimeout(r, 50))

    // model-specific labels containing digits must not be read as the 5h/7d quota
    login(tmpHome, 'q', 'tok-q')
    saveProfile(tmpHome, 'q')
    const cache = { 'q|q@example.com': { limits: [['5 giờ', 10, ''], ['7 ngày', 20, ''], ['7 ngày Opus 5.5', 99, '']] } }
    const snap = quotaSnapshot(tmpHome, cache, 'q')
    assert.equal(snap.util5h, 10)
    assert.equal(snap.util7d, 20)

    // run as the entry script: `web` dynamically imports web.js, which imports swap.js back;
    // a top-level await at the entry used to deadlock that and exit without doing anything
    const res = child_process.spawnSync(process.execPath, [fileURLToPath(new URL('../swap.js', import.meta.url)), 'web', 'stop'], {
      env: { ...process.env, HOME: tmpHome, USERPROFILE: tmpHome },
      encoding: 'utf-8',
      timeout: 10000,
    })
    assert.equal(res.status, 0, res.stderr)
    assert.match(res.stdout, /Web Dashboard/)
  })
})

