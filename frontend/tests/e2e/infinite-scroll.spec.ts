import { expect, test, type Page } from "@playwright/test"

/** Long lists in the shared table: 5,000 employees and 1,200 documents in the sample data. */

async function openWith(page: Page, path: string, grow: () => void) {
  await page.goto(`/login?next=${encodeURIComponent("/dashboard")}`)
  await page.getByLabel("Email").fill("sokha@example.com")
  await page.getByLabel("Password", { exact: true }).fill("sample-password")
  await page.getByRole("button", { name: "Sign in", exact: true }).click()
  await page.waitForURL("**/dashboard")
  await page.addInitScript(grow)
  await page.goto(path)
}

function manyEmployees() {
  const data = JSON.parse(localStorage.getItem("wms_mock_db")!)
  if (data.employees.length > 1000) return
  for (let i = 0; i < 5000; i++) {
    data.employees.push({ id: `x${i}`, code: `X-${i}`, name: `Zz Person ${String(i).padStart(4, "0")}`, name_local: null, email: null, phone: null, department_id: null, position_id: null, manager_id: null, user_id: null, hire_date: "2026-01-05", end_date: null, status: "active", notes: null })
  }
  localStorage.setItem("wms_mock_db", JSON.stringify(data))
}

const footer = (page: Page) => page.getByText(/^[\d,]+ of [\d,]+ records?$/)
const loaded = async (page: Page) => Number((await footer(page).textContent())!.split(" ")[0].replace(",", ""))
const toEnd = (page: Page) => page.locator("[data-list-scroll]").evaluate((el) => el.scrollTo(0, el.scrollHeight))

test("a long list loads while scrolling, draws few rows and starts again for a search", async ({ page }) => {
  await openWith(page, "/employees", manyEmployees)
  await expect(footer(page)).toHaveText(/^50 of 5,0\d\d records$/)
  for (const name of ["Next", "Previous"]) await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0)

  const box = page.locator("[data-list-scroll]")
  const widths = () => page.locator("thead th").evaluateAll((all) => all.map((th) => (th as HTMLElement).offsetWidth))
  const tools = await page.getByRole("searchbox").first().boundingBox()
  while ((await loaded(page)) < 1000) {
    const before = await loaded(page)
    await toEnd(page)
    await expect.poll(() => loaded(page)).toBeGreaterThan(before)
  }
  const locked = await widths()

  // Smooth: only the rows around the visible part exist, and one jump is drawn quickly.
  expect(await page.locator("tbody tr").count()).toBeLessThan(60)
  const slowest = await box.evaluate(async (el) => {
    let worst = 0
    for (let i = 0; i < 40; i++) {
      const start = performance.now()
      el.scrollTo(0, (el.scrollHeight * ((i * 7) % 40)) / 45)
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)))
      worst = Math.max(worst, performance.now() - start)
    }
    return worst
  })
  console.log(`slowest scroll step with 1,000 rows: ${Math.round(slowest)} ms`)
  expect(slowest).toBeLessThan(250)
  expect(await widths()).toEqual(locked)

  // The page stays, the header and tools too; every row is there once and in order.
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0)
  const top = (await box.boundingBox())!.y
  expect(Math.abs((await page.locator("thead").boundingBox())!.y - top)).toBeLessThanOrEqual(1)
  expect(await page.getByRole("searchbox").first().boundingBox()).toEqual(tools)
  await box.evaluate((el) => el.scrollTo(0, 20_000))
  await expect(page.locator("tbody tr[data-index]").first()).toBeVisible()
  const drawn = await page.locator("tbody tr[data-index]").evaluateAll((all) => all.map((tr) => [Number((tr as HTMLElement).dataset.index), (tr as HTMLElement).innerText.split("\n")[0]] as const))
  expect(drawn.map(([i]) => i)).toEqual(drawn.map((_, i) => drawn[0][0] + i))
  expect(new Set(drawn.map(([, name]) => name)).size).toBe(drawn.length)
  expect(drawn.map(([, name]) => name)).toEqual(drawn.map(([, name]) => name).sort())

  await page.getByRole("searchbox").first().fill("Person 49")
  await expect(footer(page)).toHaveText("50 of 100 records")
  await expect.poll(() => box.evaluate((el) => el.scrollTop)).toBe(0)
  await toEnd(page)
  await expect(footer(page)).toHaveText("100 of 100 records")
  await expect(page.getByText("End of list")).toBeVisible()
  await page.getByRole("searchbox").first().fill("nobody at all")
  await expect(page.getByText("No employees found")).toBeVisible()
})

test("documents load past 200 in both views, and selection covers what is loaded", async ({ page }) => {
  await openWith(page, "/documents", () => {
    const data = JSON.parse(localStorage.getItem("wms_mock_db")!)
    if (data.documents.length > 1000) return
    const own = data.documents[0]
    for (let i = 0; i < 1200; i++) data.documents.push({ ...own, id: `d${i}`, name: `Zz file ${String(i).padStart(4, "0")}.pdf`, parent_id: null, owner_id: data.current_user_id, trashed_at: null })
    localStorage.setItem("wms_mock_db", JSON.stringify(data))
  })
  await expect(footer(page)).toBeVisible()
  const total = Number((await footer(page).textContent())!.split(" ")[2].replace(",", ""))
  expect(total).toBeGreaterThanOrEqual(1200)
  while ((await loaded(page)) < 250) {
    const before = await loaded(page)
    await toEnd(page)
    await expect.poll(() => loaded(page)).toBeGreaterThan(before)
  }
  const count = await loaded(page)
  await page.getByRole("checkbox", { name: "Select all loaded rows" }).click()
  await expect(page.getByText(new RegExp(`^${count} `)).first()).toBeVisible()
  await page.getByRole("checkbox", { name: "Select all loaded rows" }).click()

  await page.getByRole("button", { name: "Grid view" }).click()
  await toEnd(page)
  await expect.poll(() => loaded(page)).toBeGreaterThan(count)
})

for (const size of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
  test(`every table stays inside a window ${size.width} wide`, async ({ page }) => {
    await page.setViewportSize(size)
    await openWith(page, "/employees", () => undefined)
    for (const path of ["/projects", "/projects/prj-evt", "/tasks", "/employees", "/departments", "/attendance", "/attendance/records", "/attendance/stations", "/requests", "/documents", "/meetings", "/reports", "/users"]) {
      await page.goto(path)
      await expect(footer(page).or(page.locator("tbody td[colspan]")).first(), path).toBeVisible()
      const box = (await page.locator("[data-list-scroll]").first().boundingBox())!
      expect(box.y + box.height, path).toBeLessThanOrEqual(size.height)
      expect(box.height, `${path} at ${size.width}`).toBeGreaterThan(150)
    }
  })
}
