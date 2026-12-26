import { test, expect } from '@playwright/test'
import { mkdirSync, readFileSync } from 'node:fs'

const guide = process.env.GUIDE === '1'
const demo = process.env.SHOWCASE === '1'
const policy = 'Appointment Cancellation Policy'
const examples = 'docs/examples/'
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
  const background = () => page.locator('html').evaluate((el) => getComputedStyle(el).backgroundColor)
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
    await expect(page.getByText(/Run the app locally and switch to/)).toBeVisible()
    await expect(page.getByRole('link', { name: 'Local setup' })).toHaveAttribute(
      'href',
      /#run-locally$/,
    )
  }
})

test('A user upload changes a live answer, preserves a dated check and supports review', async ({
  page,
}) => {
  test.skip(demo, 'Publishing requires a local workspace')
  if (guide) await page.setViewportSize({ width: 1320, height: 1000 })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const nav = (name) => page.getByRole('navigation').getByRole('button', { name }).click()
  const dismissToast = async () => {
    if (await button('Dismiss').isVisible()) await button('Dismiss').click()
  }

  await page.goto('/')
  await button('Open dashboard').click()
  await button('Demo workspace').click()
  await capture(page, 'switcher', '.switcher .menu')
  await page.locator('.menu').getByRole('button', { name: 'My workspace' }).click()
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
})
