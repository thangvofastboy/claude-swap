import { secretToStdin } from './register.tsx'
import { expect, test } from 'claude-code/testing'

const ok = (stdout: string) => ({
  value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
})

// what swap.js prints for the status line: `statusline json` and the `[status]` line of `auto check`
const data = (profile: string, pct = 34, warn = '') =>
  JSON.stringify({ profile, mode: 'band', rateLimited: false, windows: [{ name: '5h', pct, left: '2h10m' }, { name: '7d', pct: 90, left: '3d4h' }], warn })
const WORK = data('work')
const PERSONAL = data('personal', 0)

// draws the band above the prompt the way the terminal would and returns what it shows
async function band($: any, surface: 'terminal' | 'desktop' = 'terminal') {
  const ui = await $.ui.mount({ plugin: 'profile-swap', surface, component: 'AbovePrompt', props: { hasSurvey: false } })
  return ui
}

async function expectBand($: any, profile: string) {
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await band($, surface)
    expect(await ui.find({ type: 'Text', text: profile })).toBeDefined()
    await ui.unmount()
  }
}

test('/profile <name> swaps through swap.js and shows it on the status line', async ($, on) => {
  const calls: string[][] = []
  const scripts = new Set<string>()
  let redraws = 0
  on('process.run', async (_$, { argv }) => {
    scripts.add(argv[1].split('/').pop() ?? '')
    calls.push(argv.slice(2))
    return argv[2] === 'statusline' ? ok(`${WORK}\n`) : ok("Đã chuyển sang 'work'.\n")
  })
  on('ui.invalidate', () => {
    redraws++
    return { value: undefined }
  })
  on('ui.status', () => ({ value: undefined }))

  const ran = await $.command.run({ command: 'profile', args: 'work' })

  expect(ran.text).toContain("'work'")
  expect(calls).toEqual([['swap', 'work'], ['statusline', 'json']])
  expect([...scripts]).toEqual(['swap.js'])
  expect(redraws).toBe(1)
  await expectBand($, 'work')
})

test('/profile <name> current swaps nothing and answers with the isolated-session command', async ($, on) => {
  const calls: string[][] = []
  on('process.run', async (_$, { argv }) => {
    calls.push(argv.slice(2))
    return ok('')
  })
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))

  const ran = await $.command.run({ command: 'profile', args: 'work current' })

  expect(ran.text).toContain('swap.js')
  expect(ran.text).toContain('run work')
  expect(calls.some(c => c[0] === 'swap')).toBe(false)
})

test('/profile maps subcommands including auto and rejects junk', async ($, on) => {
  const calls: string[][] = []
  on('process.run', async (_$, { argv }) => {
    calls.push(argv.slice(2))
    return ok('')
  })
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))

  // empty args should invoke help
  await $.command.run({ command: 'profile', args: '' })
  await $.command.run({ command: 'profile', args: 'list' })
  await $.command.run({ command: 'profile', args: 'save work --force' })
  await $.command.run({ command: 'profile', args: 'new personal' })
  await $.command.run({ command: 'profile', args: 'auto threshold 80' })
  await $.command.run({ command: 'profile', args: 'auto order p1,p2' })
  expect((await $.command.run({ command: 'profile', args: 'a b' })).text).toContain('Dùng:')

  expect(calls).toEqual([
    ['help'],
    ['overview', '--json'],
    ['list'],
    ['statusline', 'json'], // `list` refreshes the quota cache
    ['save', 'work', '--force'],
    ['statusline', 'json'],
    ['new', 'personal'],
    ['statusline', 'json'],
    ['auto', 'threshold', '80'],
    ['statusline', 'json'],
    ['auto', 'order', 'p1,p2'],
    ['statusline', 'json'],
  ])
})

test('/profile import keeps a path with spaces as one argument', async ($, on) => {
  const calls: string[][] = []
  on('process.run', async (_$, { argv }) => {
    calls.push(argv.slice(2))
    return ok('Đã nhập: w')
  })
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))

  await $.command.run({ command: 'profile', args: 'import /home/me/old profiles --force' })
  expect(calls[0]).toEqual(['import', '/home/me/old profiles', '--force'])
  expect((await $.command.run({ command: 'profile', args: 'import' })).text).toContain('Dùng:')
})

test('prompt.submit automatically checks and switches profile if limit exceeded', async ($, on) => {
  const calls: string[][] = []
  let redraws = 0
  on('process.run', async (_$, { argv }) => {
    calls.push(argv.slice(2))
    if (argv[2] === 'auto' && argv[3] === 'check') {
      return ok(`[auto-swap] Đã tự động chuyển từ 'work' sang 'personal' (mức dùng: 96% >= ngưỡng 95%).\n[status] ${PERSONAL}\n`)
    }
    return ok('')
  })
  on('ui.invalidate', () => {
    redraws++
    return { value: undefined }
  })
  on('ui.status', () => ({ value: undefined }))
  on('prompt.submit', (_$, e) => ({ text: e.text }))

  // Submit prompt
  await $.prompt.submit({ text: 'test prompt' })

  expect(calls).toEqual([['auto', 'check']]) // the status text rides on the auto check output: no second process on the prompt path
  expect(redraws).toBe(1)
  await expectBand($, 'personal')
})

test('the minute tick checks the quota too, so a long turn or background agents still swap', async ($, on) => {
  const calls: string[][] = []
  const toasts: string[] = []
  on('process.run', async (_$, { argv }) => {
    calls.push(argv.slice(2))
    if (argv[2] !== 'auto') return ok('')
    const first = calls.filter(c => c[0] === 'auto').length === 1
    return ok(`${first ? "[auto-swap] 🔀 Đã tự động chuyển từ 'work' sang 'personal' (96%).\n" : ''}[status] ${PERSONAL}\n`)
  })
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', (_$, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })

  on('command.register', () => ({ value: undefined }))
  on('clock.every', () => ({ value: undefined })) // the test clock fires the tick again and again
  on('session.start', (_$, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/proj' })
  await new Promise(r => setTimeout(r, 50))

  expect(calls.find(c => c[0] === 'auto')).toEqual(['auto', 'check']) // no --session: a tick is not a prompt, so an idle session never counts as live
  expect(toasts).toEqual(["🔀 Đã tự động chuyển từ 'work' sang 'personal' (96%)."])
  await expectBand($, 'personal')
})

test('auto.confirm: a pending automatic swap asks first; yes reruns the check with --yes, no is not asked again', async ($, on) => {
  const calls: string[][] = []
  const asked: string[] = []
  let answer = 'Đổi ngay'
  const pending = `[auto-confirm] ${JSON.stringify({ from: 'work', to: 'personal', why: 'Mức dùng 96% >= ngưỡng 95%' })}\n[status] ${WORK}\n`
  on('process.run', async (_$, { argv }) => {
    calls.push(argv.slice(2))
    return argv.includes('--yes') ? ok(`[auto-swap] 🔀 Đã tự động chuyển từ 'work' sang 'personal' (x).\n[status] ${PERSONAL}\n`) : ok(pending)
  })
  on('tool.call', { tool: 'AskUserQuestion' }, (_$, e: any) => {
    const q = e.questions[0].question
    asked.push(q)
    return { result: { questions: e.questions, answers: { [q]: answer } } } as any
  })
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('prompt.submit', (_$, e) => ({ text: e.text }))

  await $.prompt.submit({ text: 'hi' })
  expect(asked.length).toBe(1)
  expect(asked[0]).toContain("'personal'")
  expect(calls).toEqual([['auto', 'check'], ['auto', 'check', '--yes']])
  await expectBand($, 'personal')

  answer = 'Để sau'
  calls.length = 0
  await $.prompt.submit({ text: 'again' })
  await $.prompt.submit({ text: 'and again' }) // declined: the same swap does not ask on every prompt
  expect(asked.length).toBe(2)
  expect(calls).toEqual([['auto', 'check'], ['auto', 'check']])
})

test('session.start automatically switches to bound profile if different from current', async ($, on) => {
  const calls: string[][] = []
  let redraws = 0
  on('process.run', async (_$, { argv }) => {
    calls.push(argv.slice(2))
    if (argv[2] === 'bind' && argv[3] === 'get') {
      return ok("Thư mục '/proj' đang liên kết với profile: work (local)\n")
    }
    if (argv[2] === 'current') {
      return ok('personal\n')
    }
    if (argv[2] === 'statusline') {
      return ok('● personal\n')
    }
    if (argv[2] === 'swap') {
      return ok("Đã chuyển sang 'work'.\n")
    }
    return ok('')
  })
  on('ui.invalidate', () => {
    redraws++
    return { value: undefined }
  })
  on('ui.status', () => ({ value: undefined }))
  on('command.register', () => ({ value: undefined }))
  on('session.start', (_$, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/proj' })

  expect(calls).toEqual([
    ['bind', 'get', '/proj'],
    ['current'],
    ['swap', 'work', '--project'],
    ['autoupdate'],
    ['doctor', 'auto'],
    ['statusline', 'json'],
  ])
})

test('/profile dispatches advanced subcommands: bind, tag, notify, history, stats, export', async ($, on) => {
  const calls: string[][] = []
  on('process.run', async (_$, { argv }) => {
    calls.push(argv.slice(2))
    return ok('OK')
  })
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))

  await $.command.run({ command: 'profile', args: 'bind work' })
  await $.command.run({ command: 'profile', args: 'tag work company' })
  await $.command.run({ command: 'profile', args: 'notify on' })
  await $.command.run({ command: 'profile', args: 'history 5' })
  await $.command.run({ command: 'profile', args: 'stats' })
  await $.command.run({ command: 'profile', args: 'export backup.enc --password 123' })

  expect(calls).toEqual([
    ['bind', 'work'],
    ['statusline', 'json'],
    ['tag', 'work', 'company'],
    ['statusline', 'json'],
    ['notify', 'on'],
    ['statusline', 'json'],
    ['history', '5'],
    ['stats'],
    ['export', 'backup.enc', '--password-stdin'], // the password goes on stdin
  ])
})

test('/profile dispatches Batch 2 subcommands: cooldown, doctor, statusline, temp, untemp', async ($, on) => {
  const calls: string[][] = []
  on('process.run', async (_$, { argv }) => {
    calls.push(argv.slice(2))
    return ok('OK')
  })
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))

  await $.command.run({ command: 'profile', args: 'cooldown' })
  await $.command.run({ command: 'profile', args: 'doctor' })
  await $.command.run({ command: 'profile', args: 'statusline' })
  await $.command.run({ command: 'profile', args: 'temp work 30m' })
  await $.command.run({ command: 'profile', args: 'untemp' })

  expect(calls).toEqual([
    ['cooldown'],
    ['doctor'],
    ['statusline', 'toggle'],
    ['statusline', 'json'],
    ['temp', 'work', '30m'],
    ['statusline', 'json'],
    ['untemp'],
    ['statusline', 'json'],
  ])
})

test('/profile dispatches Batch 3 subcommands: alias, bind-branch, forecast, pick, sync, affinity, cleanup', async ($, on) => {
  const calls: string[][] = []
  on('process.run', async (_$, { argv }) => {
    calls.push(argv.slice(2))
    return ok('OK')
  })
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))

  await $.command.run({ command: 'profile', args: 'alias w work' })
  await $.command.run({ command: 'profile', args: 'bind-branch feat/* work' })
  await $.command.run({ command: 'profile', args: 'forecast' })
  await $.command.run({ command: 'profile', args: 'pick' })
  await $.command.run({ command: 'profile', args: 'sync push' })
  await $.command.run({ command: 'profile', args: 'affinity opus work' })
  await $.command.run({ command: 'profile', args: 'cleanup' })

  expect(calls).toEqual([
    ['alias', 'w', 'work'],
    ['statusline', 'json'],
    ['bind-branch', 'feat/*', 'work'],
    ['statusline', 'json'],
    ['forecast'],
    // pick: no TTY in the hook, answered with the terminal command, nothing spawned
    ['sync', 'push'],
    ['statusline', 'json'],
    ['affinity', 'opus', 'work'],
    ['statusline', 'json'],
    ['cleanup'],
    ['statusline', 'json'],
  ])
})

test('/profile dispatches lang subcommands', async ($, on) => {
  const calls: string[][] = []
  on('process.run', async (_$, { argv }) => {
    calls.push(argv.slice(2))
    return ok('OK')
  })
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))

  await $.command.run({ command: 'profile', args: 'lang' })
  await $.command.run({ command: 'profile', args: 'lang en' })
  await $.command.run({ command: 'profile', args: 'language vi' })

  expect(calls).toEqual([
    ['lang'],
    ['statusline', 'json'],
    ['lang', 'en'],
    ['statusline', 'json'],
    ['language', 'vi'],
    ['statusline', 'json'],
  ])
})

test('/profile dispatches new Batch 4 subcommands: disable, enable, disabled, add-token, run', async ($, on) => {
  const calls: string[][] = []
  on('process.run', async (_$, { argv }) => {
    calls.push(argv.slice(2))
    return ok('OK')
  })
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))

  await $.command.run({ command: 'profile', args: 'disable work' })
  await $.command.run({ command: 'profile', args: 'enable work' })
  await $.command.run({ command: 'profile', args: 'disabled' })
  await $.command.run({ command: 'profile', args: 'add-token sk-ant-api03-test my-api' })
  await $.command.run({ command: 'profile', args: 'run work -- claude -p hi' })
  const login = await $.command.run({ command: 'profile', args: 'login work' })
  expect(String(login.text)).toContain('swap.js" login work') // no TTY in the hook: no process spawned

  expect(calls).toEqual([
    ['disable', 'work'],
    ['statusline', 'json'],
    ['enable', 'work'],
    ['statusline', 'json'],
    ['disabled'],
    ['add-token', '--token-stdin', 'my-api'], // the token itself goes on stdin
    ['statusline', 'json'],
    ['run', 'work', '--', 'claude', '-p', 'hi'],
    ['statusline', 'json'],
  ])
})

test('/profile dispatches new Batch 5 subcommands: web, balance, webhook, budget, mask, share, completion', async ($, on) => {
  const calls: string[][] = []
  on('process.run', async (_$, { argv }) => {
    calls.push(argv.slice(2))
    return ok('OK')
  })
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))

  await $.command.run({ command: 'profile', args: 'web' })
  await $.command.run({ command: 'profile', args: 'balance status' })
  await $.command.run({ command: 'profile', args: 'webhook status' })
  await $.command.run({ command: 'profile', args: 'budget status' })
  await $.command.run({ command: 'profile', args: 'mask on' })
  await $.command.run({ command: 'profile', args: 'share out.json' })
  await $.command.run({ command: 'profile', args: 'completion bash' })

  expect(calls).toEqual([
    ['web', '--daemon'],
    ['balance', 'status'],
    ['statusline', 'json'],
    ['webhook', 'status'],
    ['statusline', 'json'],
    ['budget', 'status'],
    ['statusline', 'json'],
    ['mask', 'on'],
    ['statusline', 'json'],
    ['share', 'out.json'],
    ['completion', 'bash'],
  ])
})




test('/profile upgrade reloads plugins afterwards, and only when the upgrade succeeded', async ($, on) => {
  const reloads: string[] = []
  let exitCode = 0
  on('process.run', async (_$, { argv }) => ({
    value: { exitCode: argv[2] === 'upgrade' ? exitCode : 0, stdout: 'ok\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('clock.after', () => ({ value: undefined })) // fire the timer at once
  on('command.run', { command: 'reload-plugins' }, (_$, e) => {
    reloads.push(e.command)
    return { value: { text: 'reloaded' } }
  })

  const ran = await $.command.run({ command: 'profile', args: 'upgrade' })
  expect(ran.text).toContain('reload-plugins')
  await new Promise(r => setTimeout(r, 50))
  expect(reloads).toEqual(['reload-plugins'])

  exitCode = 1
  await $.command.run({ command: 'profile', args: 'upgrade' })
  await new Promise(r => setTimeout(r, 50))
  expect(reloads).toEqual(['reload-plugins'])
})

test('/profile list starts on its own line so the table lines up', async ($, on) => {
  on('process.run', async (_$, { argv }) => {
    return ok(argv[2] === 'list' ? 'HEAD\nrow\n' : '')
  })
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  expect((await $.command.run({ command: 'profile', args: 'list' })).text).toBe('\nHEAD\nrow')

})

test('prompt.submit redraws the status band only when its data changes', async ($, on) => {
  let check = `✅ ok\n[status] ${data('work', 34, '⚠ 5h ~12p')}`
  let redraws = 0
  on('process.run', async () => ok(check))
  on('ui.invalidate', () => {
    redraws++
    return { value: undefined }
  })
  on('ui.status', () => ({ value: undefined }))
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  on('ui.render', ($, e) => $.ui.resolve(e).Box({})) // the engine's own (empty) band, drawn when the plugin has nothing to show

  await $.prompt.submit({ text: 'hi' })
  await $.prompt.submit({ text: 'again' }) // same data: no redraw
  expect(redraws).toBe(1)
  const ui = await band($)
  expect(await ui.find({ type: 'Text', text: '⚠ 5h ~12p' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /34%/ })).toBeDefined()
  await ui.unmount()

  check = `✅ ok\n[status] ${WORK}`
  await $.prompt.submit({ text: 'later' })
  expect(redraws).toBe(2)
  check = '✅ ok\n[status] null' // `/profile statusline off`
  await $.prompt.submit({ text: 'off' })
  expect(redraws).toBe(3)
  const hidden = await band($)
  expect(await hidden.find({ type: 'Text', text: 'work' })).toBeUndefined()
  await hidden.unmount()
  check = 'ℹ️ skipped' // no [status] line in the output: leave the band alone
  await $.prompt.submit({ text: 'skip' })
  expect(redraws).toBe(3)
})

test('bare /profile statusline toggles, and the list keeps its colour', async ($, on) => {
  const calls: string[][] = []
  const envs: unknown[] = []
  on('process.run', async (_$, { argv, init }) => {
    calls.push(argv.slice(2))
    envs.push(init?.env)
    return ok('')
  })
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  await $.command.run({ command: 'profile', args: 'statusline' })
  await $.command.run({ command: 'profile', args: 'statusline off' })
  await $.command.run({ command: 'profile', args: 'rename a b' })
  expect(calls[0]).toEqual(['statusline', 'toggle'])
  expect(calls[2]).toEqual(['statusline', 'off'])
  expect(calls[4]).toEqual(['rename', 'a', 'b']) // a known subcommand, not "swap to a profile called rename"
  expect(envs.every(e => e === undefined)).toBe(true) // no NO_COLOR: escape codes are meant to be drawn
})

test('read-only commands do not spawn a second process for the status band', async ($, on) => {
  const calls: string[][] = []
  on('process.run', async (_$, { argv }) => {
    calls.push(argv.slice(2))
    return ok(argv[2] === 'statusline' ? WORK : 'out')
  })
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  await $.command.run({ command: 'profile', args: 'cooldown' })
  await $.command.run({ command: 'profile', args: 'history 5' })
  expect(calls).toEqual([['cooldown'], ['history', '5']])
  await $.command.run({ command: 'profile', args: 'undo' }) // may change the profile: refresh
  expect(calls[2]).toEqual(['undo'])
  expect(calls[3]).toEqual(['statusline', 'json'])
})

test('line mode pins plain text under the prompt, band mode clears it and draws above', async ($, on) => {
  const pinned: (string | undefined)[] = []
  let out = ''
  const line = (mode: string) =>
    JSON.stringify({ profile: 'work', mode, rateLimited: false, windows: [], warn: '', text: '● work' })
  on('process.run', async () => ok(out))
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.status', (_$, { text }) => {
    pinned.push(text)
    return { value: undefined }
  })
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  on('ui.render', ($, e) => $.ui.resolve(e).Box({}))

  out = `[status] ${line('line')}`
  await $.prompt.submit({ text: 'a' })
  expect(pinned).toEqual(['● work'])
  const none = await band($)
  expect(await none.find({ type: 'Text', text: 'work' })).toBeUndefined() // no band in line mode
  await none.unmount()

  out = `[status] ${line('band')}`
  await $.prompt.submit({ text: 'b' })
  expect(pinned).toEqual(['● work', undefined]) // the pinned line is cleared
  await expectBand($, 'work')
})

test('an auto-swap and a profile running out each toast once; the suggestion shows on the band', async ($, on) => {
  const toasts: string[] = []
  const hot = (next: string) =>
    JSON.stringify({ ...JSON.parse(data('work', 34)), stale: '⚠ lỗi mạng', suggest: `→ ${next} 7d 31%`, next })
  let check = `[auto-swap] 🔀 Đã tự động chuyển từ 'a' sang 'work' (x).\n[status] ${hot('spare')}`
  on('process.run', async () => ok(check))
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', (_$, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('prompt.submit', (_$, e) => ({ text: e.text }))

  await $.prompt.submit({ text: 'hi' })
  expect(toasts.length).toBe(2)
  expect(toasts[0]).toContain('🔀')
  expect(toasts[1]).toContain('/profile spare')
  const ui = await band($)
  expect(await ui.find({ type: 'Text', text: '→ spare 7d 31%' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '⚠ lỗi mạng' })).toBeDefined()
  await ui.unmount()

  check = `✅ ok\n[status] ${JSON.stringify({ ...JSON.parse(hot('spare')), windows: [] })}` // data changed, same suggestion
  await $.prompt.submit({ text: 'again' })
  expect(toasts.length).toBe(2)
  check = `✅ ok\n[status] ${hot('other')}` // a different profile is suggested
  await $.prompt.submit({ text: 'later' })
  expect(toasts.length).toBe(3)
})

test('the band switch button swaps to the suggested profile; a recovered profile toasts once', async ($, on) => {
  const calls: string[][] = []
  const toasts: string[] = []
  const status = JSON.stringify({
    ...JSON.parse(data('work', 34)), suggest: '→ spare 7d 31%', next: 'spare', pace: '7d ≈0.7%/h', recovered: ['old'],
  })
  on('process.run', async (_$, { argv }) => {
    calls.push(argv.slice(2))
    return ok(argv[2] === 'swap' ? "🔀 Đã chuyển sang 'spare'\n" : `✅ ok\n[status] ${status}`)
  })
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', (_$, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('prompt.submit', (_$, e) => ({ text: e.text }))

  await $.prompt.submit({ text: 'hi' })
  await $.prompt.submit({ text: 'again' })
  expect(toasts.filter(t => t.includes('old')).length).toBe(1)

  const ui = await band($)
  expect(await ui.find({ type: 'Text', text: '7d ≈0.7%/h' })).toBeDefined()
  await ui.press({ key: 'swap-next' })
  await new Promise(r => setTimeout(r, 20))
  await ui.unmount()
  expect(calls).toContainEqual(['swap', 'spare', '--no-color'])
  expect(toasts).toContain("🔀 Đã chuyển sang 'spare'")
})

test('the /profile help draws each command as a button that fills the prompt box', async ($, on) => {
  const help = [
    '🔀 \x1b[1;36mclaude-swap\x1b[0m — help:',
    '',
    '📌 \x1b[1;36mProfiles:\x1b[0m',
    '  \x1b[1;33m/profile list\x1b[0m              List profiles',
    '  \x1b[1;33m/profile <tên|alias>\x1b[0m       Swap',
    '  \x1b[1;33m/profile alias <tên> <p>\x1b[0m   Set an alias',
    '  \x1b[1;33m/profile auto on|off\x1b[0m       Toggle auto',
    '  \x1b[1;33m/profile run <tên> [-- cmd]\x1b[0m Run isolated',
  ].join('\n')
  const fills: string[] = []
  on('ui.render', ($, e) => $.ui.resolve(e).Box({})) // the engine's own row, drawn when the plugin passes
  on('prompt.fill', (_$, e) => {
    fills.push(e.text)
    return { isFilled: true, text: e.text }
  })
  const mount = (args: string, text: string) =>
    $.ui.mount({ plugin: 'profile-swap', surface: 'terminal', component: 'CommandOutput', props: { command: 'profile', args, text, isErrored: false } })

  const ui = await mount('', help)
  expect(await ui.find({ type: 'Text', text: 'List profiles' })).toBeDefined()
  for (const key of ['help:/profile list', 'help:/profile alias <tên> <p>', 'help:/profile auto on|off', 'help:/profile <tên|alias>']) {
    await ui.press({ key })
  }
  await ui.unmount()
  expect(fills).toEqual(['/profile list ', '/profile alias ', '/profile auto ', '/profile '])

  const other = await mount('list', help) // only the help gets buttons
  expect(await other.find({ type: 'Button' })).toBeUndefined()
  await other.unmount()
})

test('bare /profile draws the overview (profile, quota, settings) in colour above the help', async ($, on) => {
  const data = {
    profile: 'work', email: 'a@b.c', profiles: 3, disabled: 1, rateLimited: false, stale: '',
    windows: [{ name: '5h', pct: 34, left: '2h10m' }, { name: '7d', pct: 91, left: '3d4h' }],
    settings: [
      { key: 'auto.enabled', type: 'bool', value: true, desc: 'auto', icon: '🤖' },
      { key: 'notify', type: 'bool', value: false, desc: 'notify', icon: '🔔' },
      { key: 'balance', type: 'choice', value: 'off', desc: 'balance', icon: '🔄' },
    ],
  }
  const help = '🔀 claude-swap · Tổng quan\n  👤 work\n\n🔀 \x1b[1;36mclaude-swap\x1b[0m — help:\n  \x1b[1;33m/profile list\x1b[0m   List profiles'
  on('process.run', async (_$, { argv }) => ok(argv[2] === 'overview' ? JSON.stringify(data) : help))
  on('ui.render', ($, e) => $.ui.resolve(e).Box({}))
  await $.command.run({ command: 'profile', args: '' })
  const ui = await $.ui.mount({ plugin: 'profile-swap', surface: 'terminal', component: 'CommandOutput', props: { command: 'profile', args: '', text: help, isErrored: false } })
  expect(await ui.find({ type: 'Text', text: 'work' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: ' 91%' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /● bật/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /○ tắt/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '  👤 work' })).toBeUndefined() // swap.js's text copy is dropped
  expect(await ui.find({ type: 'Button', key: 'help:/profile list' })).toBeDefined()
  await ui.unmount()
})

test('without node on PATH it tries the usual install places, then sticks with the one that worked', async ($, on) => {
  const tried: string[] = []
  on('process.run', async (_$, { argv }) => {
    tried.push(argv[0])
    if (argv[0] !== '/usr/local/bin/node') throw new Error('ENOENT')
    return ok(argv[2] === 'auto' ? `[status] ${WORK}` : 'done')
  })
  on('env.get', () => ({ value: undefined }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  await $.prompt.submit({ text: 'hi' })
  expect(tried).toEqual(['node', 'nodejs', '/opt/homebrew/bin/node', '/usr/local/bin/node'])
  tried.length = 0
  await $.prompt.submit({ text: 'again' })
  expect(tried).toEqual(['/usr/local/bin/node'])
})

test('the band shows the Fable 7-day usage, even when it is low', async ($, on) => {
  const withFable = JSON.stringify({ ...JSON.parse(WORK), fable: { pct: 14, left: '3d' } })
  on('process.run', async () => ok(`[status] ${withFable}`))
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  await $.prompt.submit({ text: 'hi' })
  const ui = await band($)
  expect(await ui.find({ type: 'Text', text: 'Fable 7d ' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '14%' })).toBeDefined()
  await ui.unmount()
})

test('a narrow band drops the bars; /profile help <keyword> keeps its buttons', async ($, on) => {
  on('process.run', async () => ok(`[status] ${WORK}`))
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  await $.prompt.submit({ text: 'hi' })
  const narrow = await $.ui.mount({ plugin: 'profile-swap', surface: 'terminal', component: 'AbovePrompt', props: { hasSurvey: false, bodyColumns: 30 } })
  expect(await narrow.find({ type: 'Text', text: /█|░/ })).toBeUndefined()
  expect(await narrow.find({ type: 'Text', text: '34%' })).toBeDefined()
  await narrow.unmount()

  const help = '🔀 x:\n\n🤖 \x1b[1;36mAuto:\x1b[0m\n  \x1b[1;33m/profile auto on|off\x1b[0m       Toggle auto'
  const ui = await $.ui.mount({ plugin: 'profile-swap', surface: 'terminal', component: 'CommandOutput', props: { command: 'profile', args: 'help auto', text: help, isErrored: false } })
  expect(await ui.find({ type: 'Button' })).toBeDefined()
  await ui.unmount()
})

test('/profile settings opens an editor; Save writes only the changed rows through `settings set`', async ($, on) => {
  const calls: string[][] = []
  const rows = [
    { key: 'auto.enabled', type: 'bool', value: false, desc: 'auto' },
    { key: 'auto.threshold', type: 'number', value: 95, desc: 'threshold' },
    { key: 'statusline', type: 'choice', choices: ['band', 'line', 'off'], value: 'band', desc: 'status' },
    { key: 'lang', type: 'choice', choices: ['vi', 'en'], value: 'vi', desc: 'language' },
  ]
  on('process.run', async (_$, { argv }) => {
    calls.push(argv.slice(2))
    const panel = {
      profile: 'work', email: 'w@x', profiles: 2, disabled: 0, rateLimited: false, stale: '', windows: [], settings: rows,
      profileList: [
        { name: 'work', email: 'w@x', active: true, disabled: false, tags: [], windows: [{ name: '5h', pct: 34, left: '1h' }] },
        { name: 'home', email: 'h@x', active: false, disabled: false, tags: ['me'], windows: [] },
      ],
      features: [{ key: 'alias', title: 'Alias', items: [{ text: 'w → work', remove: ['unalias', 'w'] }] }],
    }
    return ok(argv[2] === 'panel' ? JSON.stringify(panel) : argv[2] === 'help' ? '🔀 x:\n  \x1b[1;33m/profile list\x1b[0m   List' : '✅ ok')
  })
  const opened: string[] = []
  const closed: string[] = []
  on('ui.open', (_$, e) => (opened.push(e.id), { value: { isPlaced: true } }))
  on('ui.close', (_$, e) => (closed.push(e.id), { value: undefined }))
  let panes: { id: string }[] = [{ id: 'settings' }]
  on('ui.panes', () => ({ value: panes }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))

  const ran = await $.command.run({ command: 'profile', args: 'settings' })
  expect(ran.text).toContain('bảng điều khiển')
  expect(opened).toEqual(['settings'])
  const ui = await $.ui.mount({ plugin: 'profile-swap', surface: 'terminal', component: 'Pane', requestId: 'settings', props: { title: 'x', isFocused: true, bodyColumns: 120, placement: 'dock' } })
  await ui.press({ key: 'set:auto.enabled' })
  await ui.press({ key: 'set:statusline' })
  await ui.input({ key: 'set:auto.threshold', text: '90' })
  calls.length = 0
  await ui.press({ key: 'settings-save' })
  await new Promise(r => setTimeout(r, 30))
  await ui.unmount()
  const sets = calls.filter(c => c[0] === 'settings' && c[1] === 'set').map(c => c.slice(2, 4))
  expect(sets).toEqual([['auto.enabled', 'on'], ['statusline', 'line'], ['auto.threshold', '90']])
  expect(closed).not.toContain('settings') // the pane stays: its other tabs are still in use

  // Esc closed the pane (no event reaches the plugin): a later command no longer reloads its data
  panes = []
  calls.length = 0
  await $.command.run({ command: 'profile', args: 'tag work x' })
  await $.command.run({ command: 'profile', args: 'tag work y' })
  expect(calls.filter(c => c[0] === 'panel')).toEqual([])
})

test('/profile settings: auto.profiles ticks profiles and takes a % left for each', async ($, on) => {
  const calls: string[][] = []
  const settings = [{ key: 'auto.profiles', type: 'profiles', choices: ['work', 'home', 'spare'], value: 'work:10,gone:5', desc: 'pick' }]
  const panel = { profile: 'work', email: 'w@x', profiles: 3, disabled: 0, rateLimited: false, stale: '', windows: [], settings, profileList: [], features: [] }
  on('process.run', async (_$, { argv }) => {
    calls.push(argv.slice(2))
    return ok(argv[2] === 'panel' ? JSON.stringify(panel) : argv[2] === 'help' ? '🔀 x:\n  \x1b[1;33m/profile list\x1b[0m   List' : '✅ ok')
  })
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [{ id: 'settings' }] }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  const save = async (ui: { press: (t: { key: string }) => Promise<unknown> }) => {
    calls.length = 0
    await ui.press({ key: 'settings-save' })
    await new Promise(r => setTimeout(r, 30))
    return calls.filter(c => c[0] === 'settings').map(c => c.slice(2, 4))
  }

  await $.command.run({ command: 'profile', args: 'settings' })
  const mount = () => $.ui.mount({ plugin: 'profile-swap', surface: 'terminal', component: 'Pane', requestId: 'settings', props: { title: 'x', isFocused: true, bodyColumns: 120, placement: 'dock' } })
  let ui = await mount()
  await ui.press({ key: 'ap-on:home' })
  await ui.unmount()
  ui = await mount() // redraw: the ticked row now has its % box
  await ui.input({ key: 'ap-pct:home', text: '20' })
  // `gone` was deleted since: it is dropped, or the save would be refused
  expect(await save(ui)).toEqual([['auto.profiles', 'work:10,home:20']])
  await ui.press({ key: 'ap-on:work' })
  expect(await save(ui)).toEqual([['auto.profiles', '']])
  await ui.unmount()
})

test('/profile settings pane: profiles tab swaps and disables, features tab removes an item, commands tab lists the help', async ($, on) => {
  const calls: string[][] = []
  const panel = {
    profile: 'work', email: 'w@x', profiles: 2, disabled: 0, rateLimited: false, stale: '', windows: [], settings: [],
    profileList: [
      { name: 'work', email: 'w@x', active: true, disabled: false, tags: [], windows: [] },
      { name: 'home', email: 'h@x', active: false, disabled: false, tags: [], windows: [] },
    ],
    features: [{ key: 'alias', title: 'Alias', items: [{ text: 'w → work', remove: ['unalias', 'w'] }] }],
  }
  on('process.run', async (_$, { argv }) => {
    calls.push(argv.slice(2))
    return ok(argv[2] === 'panel' ? JSON.stringify(panel) : argv[2] === 'help' ? '🔀 x:\n  \x1b[1;33m/profile list\x1b[0m   List' : '✅ ok')
  })
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  await $.command.run({ command: 'profile', args: 'settings' })
  const ui = await $.ui.mount({ plugin: 'profile-swap', surface: 'terminal', component: 'Pane', requestId: 'settings', props: { title: 'x', isFocused: true, bodyColumns: 160, placement: 'dock' } })
  await ui.press({ key: 'tab:profiles' })
  await ui.press({ key: 'p-swap:home' })
  await ui.press({ key: 'p-dis:home' })
  await new Promise(r => setTimeout(r, 30))
  await ui.press({ key: 'tab:features' })
  await ui.press({ key: 'f-rm:alias:0' })
  await new Promise(r => setTimeout(r, 30))
  await ui.press({ key: 'tab:commands' })
  expect(await ui.find({ key: 'cmd:/profile list' })).toBeDefined()
  await ui.unmount()
  const acts = calls.filter(c => ['swap', 'disable', 'unalias'].includes(c[0])).map(c => c.slice(0, 2))
  expect(acts).toEqual([['swap', 'home'], ['disable', 'home'], ['unalias', 'w']])
})

test('/profile settings features tab: the alias form adds what was typed; the webhook URL goes on stdin, never argv', async ($, on) => {
  const calls: { argv: string[]; stdin?: string }[] = []
  const panel = {
    profile: 'work', email: 'w@x', profiles: 2, disabled: 0, rateLimited: false, stale: '', windows: [], settings: [],
    profileList: [
      { name: 'work', email: 'w@x', active: true, disabled: false, tags: [], windows: [] },
      { name: 'home', email: 'h@x', active: false, disabled: false, tags: [], windows: [] },
    ],
    features: [{ key: 'alias', title: 'Alias', items: [] }, { key: 'webhook', title: 'Webhook', items: [] }],
  }
  on('process.run', async (_$, payload) => {
    const argv = payload.argv.slice(2)
    calls.push({ argv, stdin: payload.init?.stdin })
    return ok(argv[0] === 'panel' ? JSON.stringify(panel) : argv[0] === 'help' ? '🔀 x:' : '✅ ok')
  })
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  await $.command.run({ command: 'profile', args: 'settings' })
  const ui = await $.ui.mount({ plugin: 'profile-swap', surface: 'terminal', component: 'Pane', requestId: 'settings', props: { title: 'x', isFocused: true, bodyColumns: 160, placement: 'dock' } })
  await ui.press({ key: 'tab:features' })
  await ui.input({ key: 'in:alias.name', text: 'pm' })
  await ui.press({ key: 'add:alias' })
  await ui.press({ key: 'add:alias' }) // a double press runs the command once
  await new Promise(r => setTimeout(r, 30))
  expect(calls.filter(c => c.argv[0] === 'alias').length).toBe(1)
  await ui.input({ key: 'in:webhook.url', text: 'https://hooks.slack.com/services/SECRET' })
  await ui.press({ key: 'add:webhook' })
  await new Promise(r => setTimeout(r, 30))
  await ui.unmount()
  expect(calls.find(c => c.argv[0] === 'alias')?.argv.slice(0, 3)).toEqual(['alias', 'pm', 'work'])
  const hook = calls.find(c => c.argv[0] === 'webhook')
  expect(hook?.argv.slice(0, 3)).toEqual(['webhook', 'set', 'telegram'])
  expect(hook?.argv.join(' ')).not.toContain('SECRET')
  expect(hook?.stdin).toBe('https://hooks.slack.com/services/SECRET')
})

test('secrets typed into /profile go on stdin, never argv', () => {
  expect(secretToStdin(['webhook', 'set', 'telegram', 'https://api.telegram.org/botX/y'])).toEqual([['webhook', 'set', 'telegram', '--url-stdin'], 'https://api.telegram.org/botX/y'])
  expect(secretToStdin(['sync', 'push', '--password', 'pw', '--force'])).toEqual([['sync', 'push', '--password-stdin', '--force'], 'pw'])
  expect(secretToStdin(['add-token', 'sk-ant-x', 'me'])).toEqual([['add-token', '--token-stdin', 'me'], 'sk-ant-x'])
  expect(secretToStdin(['add-token', '--force', '--email', 'a@b', 'sk-ant-x', 'me'])).toEqual([['add-token', '--token-stdin', '--force', '--email', 'a@b', 'me'], 'sk-ant-x'])
  expect(secretToStdin(['api-key', 'me', 'sk-ant-api03-x'])).toEqual([['api-key', '--key-stdin', 'me'], 'sk-ant-api03-x'])
  expect(secretToStdin(['api-key', 'me', '--remove'])).toEqual([['api-key', 'me', '--remove'], undefined])
  expect(secretToStdin(['api-key', 'sk-ant-api03-x', 'me'])).toEqual([['api-key', '--key-stdin', 'me'], 'sk-ant-api03-x'])
  expect(secretToStdin(['list'])).toEqual([['list'], undefined])
})
