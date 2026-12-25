import { expect, test } from "@playwright/test"

const PRIVATE = ["/dashboard", "/projects", "/projects/prj-web", "/tasks", "/employees", "/employees/emp-01", "/departments", "/attendance", "/attendance/records", "/attendance/scan", "/attendance/stations", "/requests", "/documents", "/documents/doc-3", "/meetings", "/meetings/mtg-1", "/reports", "/users", "/settings"]

test("only the sign-in page may be listed by search engines", async ({ request, baseURL }) => {
  const login = await (await request.get("/login")).text()
  expect(login).toContain('<meta name="robots" content="index, nofollow"/>')
  expect(login).toMatch(/<link rel="canonical" href="https:\/\/[^"]+\/login"\/>/)
  expect(login).toMatch(/<meta name="description" content="Sign in to /)
  expect(await (await request.get("/robots.txt")).text()).toMatch(/Allow: \/$/m)

  for (const path of [...PRIVATE, "/forgot-password", "/display", "/no-such-page"]) {
    const html = await (await request.get(path, { headers: { Cookie: "wms_signed_in=1" } })).text()
    expect(html, path).toContain('content="noindex')
    expect(html, path).not.toContain('content="index')
    expect(html, path).toMatch(/<title>[^<|]+ \| Work Management<\/title>/)
  }
  for (const path of PRIVATE) {
    const answer = await request.get(path, { maxRedirects: 0 })
    expect(answer.status(), path).toBe(307)
    expect(new URL(answer.headers().location, baseURL).pathname, path).toBe("/login")
  }
  for (const [, url] of login.matchAll(/(?:href|src)="(\/[^"]+\.(?:js|css|svg|png|ico|woff2)[^"]*)"/g)) expect((await request.get(url.replaceAll("&amp;", "&"))).status(), url).toBe(200)
  const preview = login.match(/property="og:image" content="([^"]+)"/)?.[1]
  expect((await request.get(new URL(preview!).pathname)).headers()["content-type"]).toBe("image/png")
})

for (const [width, height] of [[360, 740], [768, 1024], [1440, 900]]) {
  test(`no page is wider than a ${width} px screen`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    const fits = async (path: string) => expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(width)
    await page.goto("/forgot-password")
    await fits("/forgot-password")
    await page.goto("/login")
    await fits("/login")
    await page.getByLabel("Email").fill("sokha@example.com")
    await page.getByLabel("Password", { exact: true }).fill("sample-password")
    await page.getByRole("button", { name: "Sign in", exact: true }).click()
    await page.waitForURL("**/dashboard")
    for (const path of PRIVATE) {
      await page.goto(path)
      await expect(page.locator('[data-slot="sidebar-inset"]')).toBeVisible()
      await page.waitForTimeout(300)
      await fits(path)
    }
  })
}
