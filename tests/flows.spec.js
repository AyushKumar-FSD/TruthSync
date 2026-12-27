import { test, expect } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'

if (process.env.SHOWCASE === '1') {
  test.beforeEach(async ({ page }) => {
    // The entire tour must work without the inference service.
    await page.route('https://truthsync-g1ya.onrender.com/**', (route) => route.abort())
  })

  test('A sleeping verifier never blocks the tour or fabricates a custom verdict', async ({ page }) => {
    let health
    await page.route('**/api/health', (route) => {
      health = route
    })
    await page.goto('/')
    await expect(page.locator('.proof .badge')).toHaveText('Outdated')
    await page.getByRole('button', { name: '60-second tour' }).click()
    await page.getByRole('button', { name: 'Publish v2 & recheck' }).click()
    await expect(page.locator('dialog .correction')).toContainText('15 days')
    await health.abort()
    await page.unroute('**/api/health')
    await page.goto('/')
    await page.getByRole('button', { name: 'My workspace' }).click()
    await page.getByRole('button', { name: 'Start workspace' }).click()
    await expect(page.getByRole('alert')).toContainText('Could not reach the private workspace')
    await expect(page.getByRole('button', { name: 'Add document' })).toHaveCount(0)
    await page.goto('/?test=custom#lab')
    await page.getByLabel('Assistant answer').fill('A brand new policy claim.')
    await page.getByRole('button', { name: 'Check answer' }).click()
    await expect(page.getByText(/Live verification is unavailable/)).toBeVisible()
    await expect(page.locator('article.finding')).toHaveCount(0)
    await page.goto('/#verifications')
    await page.getByLabel('Search responses').fill('refund')
    await expect(page.locator('tbody tr').first()).toContainText(/refund/i)
    await page.locator('tbody tr').first().click()
    await expect(page.locator('dialog .evidence').first()).toBeVisible()
  })
}

test('Walk through a policy change, replay, correction and evaluation', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const captions = []
  const button = (name) => page.getByRole('button', { name, exact: true })
  const jump = async (hash) => {
    await page.goto('/#' + hash)
    await expect(page.locator('main')).toBeVisible()
  }
  async function frame(caption) {
    captions.push(caption)
    if (!process.env.TOUR) return
    mkdirSync('test-results/tour', { recursive: true })
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(400)
    await page.screenshot({
      path: 'test-results/tour/' + String(captions.length).padStart(2, '0') + '.png',
      animations: 'disabled',
    })
  }
  await page.goto('/')
  await expect(page.locator('.proof .badge')).toHaveText('Outdated')
  await frame(
    'A customer asks how long they have to request a refund. Can the assistant still promise 30 days?',
  )
  await button('January 2026').click()
  await expect(page.locator('.proof .badge')).toHaveText('Verified')
  await frame(
    'In January, the original policy supported the answer. TruthSync checks the date as well as the claim.',
  )
  await button('60-second tour').click()
  await button('Publish v2 & recheck').waitFor()
  await frame(
    'Two answers start out verified. One follows the live policy and one stays pinned to January.',
  )
  await button('Publish v2 & recheck').click()
  await button('Apply correction').waitFor()
  await frame(
    'The window drops to 15 days. The live answer changes, while the historical answer stays verified.',
  )
  await button('Apply correction').click()
  await button('Verify a response').waitFor()
  await frame('TruthSync checks the corrected answer again using the new policy and cites its source.')
  await page.keyboard.press('Escape')
  await jump('time')
  await expect(page.locator('article.finding.outdated')).toHaveCount(1)
  await page.locator('article.finding.outdated').scrollIntoViewIfNeeded()
  await frame(
    'The time machine compares the same claim on two dates. The two citations explain the change.',
  )
  await page.getByLabel('Comparison date').fill('2026-03-01')
  await expect(page.locator('article.finding.verified')).toHaveCount(2)
  await jump('impact?id=2')
  await expect(page.getByText('Historical replay')).toBeVisible()
  await expect(page.locator('ins')).toContainText('15')
  await frame(
    'The version comparison highlights the change. A replay estimates its effect on the last 100 live checks.',
  )
  await jump('lab')
  await button('Ask & verify').click()
  await expect(page.locator('article.finding.outdated')).toHaveCount(1)
  await frame('Ask the sample chatbot about a refund. Monitor mode flags the old answer as it arrives.')
  await button('Suggest corrections').click()
  await expect(page.locator('.correction')).toContainText('15 days')
  await frame(
    'Switch to suggestions. The proposed answer quotes the current policy, with the older evidence below.',
  )
  await button('Apply suggestions & recheck').click()
  await expect(page.locator('article.finding.verified')).toHaveCount(1)
  await frame(
    'Rechecking verifies the revised answer. Previews stay separate from saved checks until you choose to save.',
  )
  await jump('knowledge?conflicts')
  await expect(page.locator('.conflict')).toContainText('Official')
  await frame(
    'A reference FAQ disagrees with the handbook. The higher authority wins. A tie requires human review.',
  )
  await jump('overview')
  await expect(page.getByText('Verification activity', { exact: false }).first()).toBeVisible()
  await frame(
    'The dashboard separates verified, outdated, contradictory and unsupported answers in a fictional workspace.',
  )
  await jump('benchmarks')
  await expect(page.locator('.matrix')).toBeAttached()
  await frame(
    'Compare the hybrid verifier with two baselines on dated policy examples. The report includes failures.',
  )
  await page.locator('.matrix .wrong:enabled').first().click()
  await expect(page.getByText(/selected cases/)).toBeVisible()
  await page.getByText(/selected cases/).evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await frame(
    'Choose a cell in the confusion matrix to inspect the exact mistakes and the expected verdicts.',
  )
  await jump('api')
  await button('Send request').click()
  await expect(page.locator('pre').first()).toContainText('outdated')
  await frame(
    'Send a sandbox request without writing data. Integrate the same check with a chatbot through the API.',
  )
  expect(errors).toEqual([])
  if (process.env.TOUR) writeFileSync('test-results/tour/captions.json', JSON.stringify(captions))
})
test('Phone layout and keyboard navigation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  for (const hash of [
    'home',
    'overview',
    'time',
    'impact',
    'benchmarks',
    'lab',
    'knowledge',
    'verifications',
    'audit',
    'api',
    'review',
  ]) {
    await page.goto('/#' + hash)
    await expect(page.locator('main')).toBeVisible()
    await page.waitForTimeout(500)
    expect(await page.evaluate(() => document.documentElement.scrollWidth), hash).toBeLessThanOrEqual(
      390,
    )
    if (hash === 'knowledge') {
      await page.getByLabel('Include past versions').check()
      const documents = page.locator('.documents')
      await expect(documents.locator('.tag').first()).toBeVisible()
      const fits = await documents.evaluate((table) => table.scrollWidth <= table.parentElement.clientWidth)
      expect(fits).toBe(true)
    }
    if (process.env.TOUR) await page.screenshot({ path: 'test-results/' + hash + '-mobile.png' })
  }
  await page.getByRole('button', { name: 'Toggle navigation' }).click()
  await page.getByRole('button', { name: 'Time machine', exact: true }).click()
  await expect(page.getByLabel('Comparison date')).toBeVisible()
})
