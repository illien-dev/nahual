import type { Page, Worker } from '@playwright/test'
import { expect, launch, test, Ui } from './fixtures.ts'

test('a private window never uses the cookies of the normal one, and everything works there', { tag: '@clipboard' }, async () => {
  const { context, worker, server, close } = await launch()
  try {
    const page = await context.newPage()
    const id = new URL(worker.url()).hostname
    await page.goto('chrome://extensions')
    // Allowing it restarts the extension, which needs the developer mode because it is not packed.
    await page.evaluate(async (id) => {
      const { developerPrivate } = (globalThis as any).chrome
      await developerPrivate.updateProfileConfiguration({ inDeveloperMode: true })
      await developerPrivate.updateExtensionConfiguration({ extensionId: id, incognitoAccess: true })
    }, id)
    // The person is known in the normal window.
    await page.goto(server.img('cookie/photo.jpg'))
    expect((await context.cookies(server.img(''))).map((c) => c.name)).toEqual(['who'])

    const normal = () => context.serviceWorkers().find((w) => w.url().includes(id))!
    await expect.poll(() => context.serviceWorkers().length).toBeGreaterThan(0)
    const address = server.page(`<img id=t src="${server.img('img/photo.webp')}" style="width:640px;height:480px;display:block">`)
    const opened = context.waitForEvent('page')
    await normal().evaluate((url) => chrome.windows.create({ url, incognito: true, width: 1000, height: 800 }) as Promise<unknown>, address)
    const secret: Page = await opened
    await secret.waitForLoadState()
    const workers: Worker[] = context.serviceWorkers()
    const inside = await Promise.all(workers.map((w) => w.evaluate(() => chrome.extension.inIncognitoContext)))
    const own = workers[inside.indexOf(true)]
    expect(own, 'the private window has a service worker of its own').toBeTruthy()
    const ui = new Ui(own!, secret)
    await secret.mouse.move(300, 200, { steps: 3 })
    await ui.expect({ chip: 'Original WebP' })
    // Under automation, downloads of private windows never end, not even the ones of a plain link.
    await ui.click('Copy as PNG')
    await ui.expect({ status: 'Copied as PNG' })
    const asked = server.log.filter((r) => r.url === '/img/photo.webp')
    expect(asked.length).toBeGreaterThan(1)
    expect(asked.map((r) => r.headers.cookie).filter(Boolean)).toEqual([])
  } finally {
    await close()
  }
})
