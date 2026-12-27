import { test, expect } from '@playwright/test'
import { mkdirSync, readFileSync } from 'node:fs'

const guide = process.env.GUIDE === '1'
const live = process.env.LIVE_DEMO === '1'
const demo = live || process.env.SHOWCASE === '1'
const policy = 'Appointment Cancellation Policy'
const examples = 'docs/examples/'
if (demo && !live) {
  test.beforeEach(async ({ page }) => {
    // Exercise the public build against a real, isolated public-mode server.
    await page.route('https://truthsync-g1ya.onrender.com/**', async (route) => {
      const req = route.request()
      const url = new URL(req.url())
      const response = await route.fetch({
        url: 'http://127.0.0.1:8218' + url.pathname + url.search,
        headers: { ...req.headers(), origin: 'https://truthsync-demo.onrender.com' },
      })
      expect(response.headers()['access-control-allow-origin']).toBe(
        'https://truthsync-demo.onrender.com',
      )
      await route.fulfill({
        response,
        headers: { ...response.headers(), 'access-control-allow-origin': 'http://127.0.0.1:8217' },
      })
    })
  })
}

const answer = readFileSync(examples + 'cancellation-v1.txt', 'utf8').trim()

async function capture(page, name, section) {
  if (!guide) return
  mkdirSync('test-results/guide', { recursive: true })
  await page.evaluate(() => document.fonts.ready)
  await page.mouse.move(0, 0)
  if (section === 'dialog') await page.locator('dialog h2').click()
  await (section ? page.locator(section) : page).screenshot({
    path: 'test-results/guide/' + name + '.png',
    animations: 'disabled',
  })
}

test('Theme choices follow the device or override it across reloads', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  const theme = page.getByLabel('Theme', { exact: true })
  await expect(theme).toHaveValue('system')
  const background = () =>
    page.locator('html').evaluate((el) => getComputedStyle(el).backgroundColor)
  const dark = await background()
  await page.emulateMedia({ colorScheme: 'light' })
  const light = await background()
  expect(light).not.toBe(dark)
  await theme.selectOption('dark')
  await page.reload()
  await expect(theme).toHaveValue('dark')
  expect(await background()).toBe(dark)
  await capture(page, 'home-dark')
  await page.getByRole('button', { name: 'Open dashboard' }).click()
  await expect(page.locator('tbody tr').first()).toBeVisible()
  await capture(page, 'dashboard-dark')
  await theme.selectOption('light')
  await page.emulateMedia({ colorScheme: 'dark' })
  expect(await background()).toBe(light)
  await theme.selectOption('system')
  expect(await background()).toBe(dark)
})

test('Dropdowns fit a narrow phone and support keyboard selection', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  await page.goto('/#verifications')
  const status = page.getByLabel('Filter status')
  await status.selectOption('contradiction')
  await page.evaluate(() => document.fonts.ready)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  expect(await status.evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(
    await status.evaluate((el) => el.clientWidth),
  )
  if (await page.evaluate(() => CSS.supports('appearance', 'base-select'))) {
    await status.click()
    const selected = status.locator('option:checked')
    await expect(selected).toBeInViewport({ ratio: 1 })
    await page.keyboard.press('Home')
    await page.keyboard.press('Enter')
    await expect(status).toHaveValue('')
  }
})

test('Menu collapses on desktop and closes on mobile', async ({ page }) => {
  await page.goto('/#overview')
  const toggle = page.getByRole('button', { name: 'Toggle navigation' })
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await toggle.click()
  await expect(page.locator('aside')).toBeHidden()
  await page.reload()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await toggle.click()
  await expect(page.locator('aside')).toBeVisible()
  await page.setViewportSize({ width: 375, height: 812 })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await toggle.click()
  await page.getByRole('button', { name: 'Close navigation' }).click()
  await expect(toggle).toBeFocused()
  await toggle.click()
  await page.keyboard.press('Escape')
  await expect(page.locator('aside')).toBeHidden()
  await capture(page, 'mobile')
  if (demo) {
    await expect(page.getByText(/private 30-minute workspace/)).toBeVisible()
    await expect(page.getByRole('link', { name: 'Guide (PDF)' })).toHaveAttribute(
      'href',
      /TruthSync-Guide.pdf$/,
    )
    await page.getByRole('button', { name: 'Sample workspace' }).click()
    await page.locator('.menu').getByRole('button', { name: 'My workspace' }).click()
    await expect(page.getByRole('dialog')).toContainText('non-sensitive')
  }
})

test('A user upload changes a live answer, preserves a dated check and supports review', async ({
  page,
}) => {
  test.setTimeout(live ? 210000 : 90000)
  if (guide) await page.setViewportSize({ width: 1320, height: 1000 })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const nav = (name) => page.getByRole('navigation').getByRole('button', { name }).click()
  const dismissToast = async () => {
    if (await button('Dismiss').isVisible()) await button('Dismiss').click()
  }

  await page.goto('/')
  if (demo) {
    await expect(button('My workspace')).toBeVisible()
    await capture(page, 'start', '.own-documents')
    await button('My workspace').click()
    await capture(page, 'consent', 'dialog')
    await button('Start workspace').click()
    await expect(button('End session')).toBeVisible({ timeout: 105000 })
    await capture(page, 'bar', '.session-bar')
  } else {
    await button('Open dashboard').click()
    await button('Demo workspace').click()
    await page.locator('.menu').getByRole('button', { name: 'My workspace' }).click()
  }
  await expect(button('Add document')).toBeVisible()

  async function publish(version, day) {
    await dialog
      .locator('input[type=file]')
      .setInputFiles(examples + 'cancellation-v' + version + '.txt')
    await expect(dialog.getByLabel('Document text')).toHaveValue(/Customers must cancel/)
    if (version === 1) await dialog.getByLabel('Document title').fill(policy)
    await dialog.getByLabel('Effective from').fill(day)
    if (version === 1) await capture(page, 'v1', 'dialog')
    await button(version === 1 ? 'Publish document' : 'Publish version').click()
    await expect(page.getByText('Re-verification report')).toBeVisible()
    await dismissToast()
  }

  await button('Add document').click()
  await publish(1, '2025-01-01')
  const desktop = page.viewportSize()
  await page.setViewportSize({ width: 320, height: 720 })
  await expect(page.locator('.finding .link')).toContainText(policy)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.setViewportSize(desktop)
  if (demo) {
    await expect(page.getByText('Re-verification report')).toBeVisible()
    await page.reload()
    await expect(button('End session')).toBeVisible()
    await expect(page.getByText('Re-verification report')).toBeVisible()
  }
  await nav('Verifications')
  for (const pinned of [false, true]) {
    await page.getByRole('button', { name: /Verify response/ }).click()
    await dialog.getByLabel('AI-generated response').fill(answer)
    if (pinned) await dialog.getByLabel('As of date').fill('2025-06-15')
    if (pinned) await capture(page, 'pinned', 'dialog')
    await dialog.getByRole('button', { name: 'Verify response' }).click()
    await expect(dialog.locator('.badge')).toHaveText('Verified')
    if (!pinned) await capture(page, 'verified', 'dialog')
    await button('Close').click()
  }
  await nav('Knowledge base')
  await button(policy).click()
  await button('Add new version').click()
  await publish(2, '2025-12-01')
  await expect(page.locator('ins')).toContainText('24')
  await capture(page, 'impact', 'main')
  await nav('Verifications')
  await expect(page.getByText('Pinned to Jun 15, 2025')).toBeVisible()
  await expect(page.locator('tbody .badge.verified')).toHaveCount(1)
  await expect(page.locator('tbody .badge.outdated')).toHaveCount(1)
  await capture(page, 'history', 'main')
  await page.locator('tr').filter({ hasText: 'Outdated' }).click()
  await expect(dialog.locator('.correction')).toContainText('24 hours')
  await capture(page, 'outdated', 'dialog')
  await button('Review correction').click()
  await button('Approve & recheck').click()
  await expect(dialog.locator('.badge')).toHaveText('Verified')
  await button('History').click()
  await dismissToast()
  await expect(page.locator('.list-row').first()).toBeVisible()
  await capture(page, 'audit', 'main')
  await nav('Verifications')
  await page.getByRole('button', { name: /Verify response/ }).click()
  await button('Bulk verification').click()
  await dialog.locator('input[type=file]').setInputFiles(examples + 'answers.txt')
  await button('Verify batch').click()
  await expect(dialog.locator('tbody .badge')).toHaveText([
    'Verified',
    'Outdated',
    'Contradiction',
    'Unsupported',
  ])
  await capture(page, 'batch', 'dialog')
  if (demo) {
    await button('Close').click()
    const csv = page.waitForEvent('download')
    await button('Export CSV').click()
    expect(readFileSync(await (await csv).path(), 'utf8')).toContain(policy)
    await button('End session').click()
    await capture(page, 'delete', 'dialog')
    await button('Delete workspace').click()
    await expect(button('Sample workspace')).toBeVisible()
    await expect(button('End session')).toHaveCount(0)
  }
})

if (demo) {
  test('A text PDF is read in the browser and cannot inherit a sample result', async ({ page }) => {
    test.setTimeout(live ? 160000 : 45000)
    const button = (name) => page.getByRole('button', { name, exact: true })
    const dialog = page.getByRole('dialog')
    const posted = []
    page.on('request', (req) => {
      if (req.method() === 'POST') posted.push(new URL(req.url()).pathname)
    })
    await page.goto('/')
    await button('My workspace').click()
    await button('Start workspace').click()
    await expect(button('Add document')).toBeVisible({ timeout: 105000 })
    await button('Add document').click()
    const files = dialog.locator('input[type=file]')
    await files.setInputFiles({
      name: 'invalid.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('invalid'),
    })
    await expect(dialog.getByRole('alert')).toContainText('valid PDF')
    await files.setInputFiles(examples + 'library-policy.pdf')
    await expect(dialog.getByLabel('Document text')).toHaveValue(
      /Library books can be borrowed for 21 days.*5 books\./,
      { timeout: 15000 },
    )
    expect(posted).toEqual(['/api/sessions'])
    await button('Publish document').click()
    await expect(page.getByText('Re-verification report')).toBeVisible()
    await button('Verifications').click()
    await page.getByRole('button', { name: /Verify response/ }).click()
    await button('Bulk verification').click()
    await dialog
      .getByLabel(/Responses ·/)
      .fill('Library books can be borrowed for 21 days.\nYou can request a refund within 30 days.')
    await button('Verify batch').click()
    await expect(dialog.locator('tbody .badge')).toHaveText(['Verified', 'Unsupported'])
    await button('Close').click()
    await button('My workspace').click()
    await button('Sample workspace').click()
    await expect(page.locator('.session-bar')).toBeHidden()
    await page.locator('.own-documents').getByRole('button', { name: 'My workspace' }).click()
    await expect(button('library-policy')).toBeVisible()
    await page.setViewportSize({ width: 360, height: 750 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
    await button('End session').click()
    await button('Delete workspace').click()
    await expect(button('Sample workspace')).toBeVisible()
  })

  test('Expired server session returns to samples without saving to them', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'My workspace' }).click()
    await page.getByRole('button', { name: 'Start workspace' }).click()
    await expect(page.getByText(/Private session ·/)).toBeVisible()
    await page.route('**/temporary/summary*', (r) =>
      r.fulfill({
        status: 410,
        json: { detail: 'Expired' },
        headers: { 'access-control-allow-origin': '*' },
      }),
    )
    await page.reload()
    await expect(page.getByRole('button', { name: 'Sample workspace' })).toBeVisible()
    await page.locator('.own-documents button').click()
    await expect(page.getByRole('button', { name: 'Start workspace' })).toBeVisible()
  })
}
