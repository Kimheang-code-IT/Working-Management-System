import { expect, test, type Locator, type Page } from "@playwright/test"

/** Every test has its own browser storage, so its own copy of the sample data. */
async function signIn(page: Page, who: string, next = "/dashboard") {
  await page.goto(`/login?next=${encodeURIComponent(next)}`)
  await page.getByLabel("Email").fill(`${who}@example.com`)
  await page.getByLabel("Password", { exact: true }).fill("sample-password")
  await page.getByRole("button", { name: "Sign in", exact: true }).click()
  await page.waitForURL((url) => url.pathname === next.split("?")[0])
}

async function choose(page: Page, label: string | RegExp, option: string) {
  await page.getByRole("dialog").getByLabel(label).click()
  await page.getByRole("option", { name: option, exact: true }).click()
}

const PAGES: [string, string][] = [
  ["/projects", "All Projects"], ["/tasks", "My Tasks"], ["/employees", "Employee List"], ["/departments", "Departments"], ["/attendance", "Attendance"], ["/attendance/records", "Attendance"], ["/attendance/scan", "Attendance"], ["/attendance/stations", "Attendance"], ["/requests", "Leave & Permission"],
  ["/documents", "My documents"], ["/meetings", "Meetings"], ["/reports", "Reports"], ["/users", "Users & Roles"],
]

/** Opens a date picker and chooses a day through its year and month lists. */
async function pickDate(page: Page, field: Locator, day: string) {
  await field.click()
  const calendar = page.locator('[data-slot="calendar"]')
  await calendar.getByLabel("Choose the Year").selectOption(day.slice(0, 4))
  await calendar.getByLabel("Choose the Month").selectOption(String(Number(day.slice(5, 7)) - 1))
  await calendar.locator(`td[data-day="${day}"] button`).click()
  await expect(calendar).toHaveCount(0)
}

test("an administrator can open every page without errors", async ({ page }) => {
  const problems: string[] = []
  page.on("pageerror", (error) => problems.push(error.message))
  page.on("console", (message) => message.type() === "error" && problems.push(message.text()))
  await signIn(page, "sokha")
  await expect(page.getByText("Active projects").first()).toBeVisible()
  for (const [path, heading] of PAGES) {
    await page.goto(path)
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible()
    await expect(page.getByRole("alert").filter({ hasText: /./ })).toHaveCount(0)
  }
  expect(problems).toEqual([])
})

test("an employee sees no administration", async ({ page }) => {
  await signIn(page, "bopha")
  const sidebar = page.locator('[data-slot="sidebar"]').first()
  await expect(sidebar.getByText("Documents")).toBeVisible()
  await expect(sidebar.getByText("Users & Roles")).toHaveCount(0)
  await expect(sidebar.getByText("Reports")).toHaveCount(0)
  await page.goto("/users")
  await expect(page.getByText(/permission/i).first()).toBeVisible()
})

test("all settings are in one dialog, by role", async ({ page }) => {
  await signIn(page, "sokha")
  await page.locator('[data-slot="sidebar"]').first().getByRole("button", { name: "Settings", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Settings" })
  for (const name of ["Account & Security", "Appearance", "Language & Region", "General", "Work schedule", "Attendance", "Holidays", "Leave types", "Workspace notifications", "Telegram Integration", "Backup & Restore", "Audit history"]) {
    await dialog.getByRole("button", { name, exact: true }).click()
    await expect(dialog.getByRole("heading", { level: 2, name })).toBeVisible()
  }
  await dialog.getByRole("button", { name: "Holidays" }).click()
  await dialog.getByRole("button", { name: "New holiday" }).click()
  const form = page.getByRole("dialog", { name: "New holiday" })
  await form.getByLabel(/^Name/).fill("Company Day")
  await pickDate(page, form.getByLabel(/^Date/), "2027-06-15")
  await expect(form.getByLabel(/^Date/)).toHaveText("15 Jun 2027")
  await form.getByRole("button", { name: "Save" }).click()
  await expect(dialog.getByText("Company Day")).toBeVisible()

  // Old bookmarks still work.
  await page.goto("/settings?tab=audit")
  await expect(dialog.getByRole("heading", { level: 2, name: "Audit history" })).toBeVisible()
})

test("an employee only gets personal settings", async ({ page }) => {
  await signIn(page, "bopha", "/dashboard")
  await page.goto("/settings?tab=general")
  const dialog = page.getByRole("dialog", { name: "Settings" })
  await expect(dialog.getByRole("heading", { level: 2, name: "Profile" })).toBeVisible()
  await expect(dialog.getByText("Workspace", { exact: true })).toHaveCount(0)
  await expect(dialog.getByRole("button", { name: "Audit history" })).toHaveCount(0)
})

test("signed-out visitors return to the page they asked for", async ({ page }) => {
  await page.goto("/meetings")
  await expect(page).toHaveURL(/\/login\?next=%2Fmeetings/)
  await signIn(page, "sreymom", "/meetings")
  await expect(page.getByRole("heading", { level: 1, name: "Meetings" })).toBeVisible()
})

test("a manager creates a project with a task and moves it on the board", async ({ page }) => {
  await signIn(page, "sreymom", "/projects")
  await page.getByRole("button", { name: "New project" }).click()
  await page.getByLabel(/^Name/).fill("Office move")
  await page.getByLabel(/^Code/).fill("MOVE")
  await page.getByRole("button", { name: "Create project" }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Office move" })).toBeVisible()
  await page.getByRole("button", { name: "New task" }).click()
  await page.getByLabel(/^Title/).fill("Book the van")
  await page.getByRole("button", { name: "Create task" }).click()
  await page.getByRole("button", { name: "Board" }).click()
  await page.getByRole("button", { name: "Actions: Book the van" }).click()
  await page.getByRole("menuitem", { name: "Done" }).click()
  await expect(page.getByRole("region", { name: "Done" }).getByText("Book the van")).toBeVisible()
  await page.getByRole("tab", { name: "Overview" }).click()
  await expect(page.getByText("1/1 tasks done")).toBeVisible()
})

test("breadcrumbs lead home and to the folders above", async ({ page }) => {
  await signIn(page, "sreymom", "/documents")
  await page.getByRole("row").filter({ hasText: "Website Project" }).click()
  const crumbs = page.getByRole("navigation", { name: "breadcrumb" })
  await expect(crumbs.getByText("Website Project")).toBeVisible()
  await expect(crumbs.getByRole("listitem")).toHaveText(["Home", "Documents", "Website Project"])

  await page.goto("/projects")
  await page.getByRole("row").filter({ hasText: "Company Website Refresh" }).click()
  await crumbs.getByRole("button", { name: "More pages" }).click()
  await expect(page.getByRole("menuitem", { name: "Projects" })).toBeVisible()
  await page.keyboard.press("Escape")
  await crumbs.getByRole("link", { name: "Home" }).click()
  await page.waitForURL("**/dashboard")
})

test("a permission request is sent and then approved by the manager", async ({ page }) => {
  await signIn(page, "bopha", "/requests")
  await page.getByRole("button", { name: "New request" }).click()
  await choose(page, /^Kind/, "Permission")
  await choose(page, /^Type/, "Temporary absence")
  // The Wednesday after next is a normal working day in the sample data.
  const day = new Date(Date.now() + 14 * 86_400_000)
  day.setUTCDate(day.getUTCDate() + ((3 - day.getUTCDay() + 7) % 7))
  await pickDate(page, page.getByRole("dialog").getByLabel(/^Date/), day.toISOString().slice(0, 10))
  await page.getByRole("dialog").getByLabel(/^From/).fill("10:00")
  await page.getByRole("dialog").getByLabel(/^To/).fill("11:00")
  await page.getByLabel(/^Reason/).fill("Bank appointment")
  await page.getByRole("button", { name: "Send request" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)

  await page.goto("/dashboard")
  await page.getByRole("button", { name: /account|menu/i }).last().click()
  await page.getByRole("menuitem", { name: /sign out/i }).click()
  await page.waitForURL(/\/login/)
  await signIn(page, "sokha", "/requests")
  await page.getByRole("tab", { name: "All requests" }).click()
  await page.getByPlaceholder("Search requests").fill("Bank appointment")
  // The header and the one match, once the search has run.
  await expect(page.getByRole("row")).toHaveCount(2)
  await page.getByRole("row").filter({ hasText: "Temporary absence" }).click()
  await page.getByRole("button", { name: "Approve" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Approve" }).click()
  await expect(page.getByRole("dialog").getByText("Approved").first()).toBeVisible()
})

test("a document is uploaded, previewed, shared and put in the trash", async ({ page }) => {
  await signIn(page, "sreymom", "/documents")
  await page.getByRole("button", { name: "New", exact: true }).click()
  await page.getByRole("menuitem", { name: "Upload files" }).click()
  await page.locator('input[type="file"]').setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("Bring the keys") })
  await page.getByRole("button", { name: /^Upload \(1\)/ }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await page.getByRole("row").filter({ hasText: "notes.txt" }).click()
  await expect(page.getByText("Bring the keys")).toBeVisible()
  await page.keyboard.press("Escape")

  await page.getByRole("button", { name: "Actions: notes.txt" }).click()
  await page.getByRole("menuitem", { name: "Share" }).click()
  await choose(page, "Share with", "Everyone")
  await page.getByRole("button", { name: "Add" }).click()
  await page.getByRole("button", { name: "Save" }).click()
  await expect(page.getByLabel("Shared", { exact: true }).first()).toBeVisible()

  await page.getByRole("button", { name: "Actions: notes.txt" }).click()
  await page.getByRole("menuitem", { name: "Move to trash" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to trash" }).click()
  await page.getByRole("link", { name: "Trash" }).click()
  await expect(page.getByText("notes.txt").first()).toBeVisible()
})

for (const format of ["Excel", "PDF"] as const) {
  test(`a report downloads as ${format}`, async ({ page }) => {
    await signIn(page, "sokha", "/reports")
    await page.getByRole("button", { name: "Export" }).click()
    await page.getByRole("radio", { name: format }).click()
    const download = page.waitForEvent("download")
    await page.getByRole("button", { name: "Download" }).click()
    const file = await download
    expect(file.suggestedFilename()).toMatch(format === "PDF" ? /^projects-.*\.pdf$/ : /^projects-.*\.xlsx$/)
    const chunks: Buffer[] = []
    for await (const chunk of await file.createReadStream()) chunks.push(chunk as Buffer)
    expect(Buffer.concat(chunks).subarray(0, 4).toString("latin1")).toBe(format === "PDF" ? "%PDF" : "PK\u0003\u0004")
  })
}

test("a new user signs in with a temporary password and chooses their own", async ({ page }) => {
  await signIn(page, "sokha", "/users")
  await page.getByRole("button", { name: "New user" }).click()
  await page.getByLabel(/^Name/).fill("Nita Chan")
  await page.getByLabel(/^Email/).fill("nita@example.com")
  await page.getByRole("button", { name: "Create user" }).click()
  await expect(page.locator("code")).toHaveText(/^Wms-/)
  await page.getByRole("button", { name: "Done" }).click()
  await page.goto("/dashboard")
  await page.getByRole("button", { name: /account|menu/i }).last().click()
  await page.getByRole("menuitem", { name: /sign out/i }).click()
  await page.waitForURL(/\/login/)
  await signIn(page, "nita")
  await expect(page.getByRole("heading", { name: "Choose your password" })).toBeVisible()
  await page.getByLabel("Temporary password").fill("sample-password")
  await page.getByLabel("New password", { exact: true }).fill("my-own-password")
  await page.getByLabel("Confirm new password").fill("my-own-password")
  await page.getByRole("button", { name: "Change password" }).click()
  await expect(page.getByRole("heading", { level: 1, name: /Nita Chan/ })).toBeVisible()
})

test("dates are filtered with the calendar and can be cleared", async ({ page }) => {
  await signIn(page, "sokha", "/meetings")
  const from = page.getByRole("combobox", { name: "From" })
  await pickDate(page, from, "2030-02-28")
  await expect(from).toContainText("28 Feb 2030")
  await expect(page.getByText(/^No /).first()).toBeVisible()
  await from.click()
  await page.getByRole("button", { name: "Clear", exact: true }).click()
  await expect(from).toContainText("Any")
  await expect(page.getByRole("row").nth(1)).toBeVisible()
})

test("every row has its actions in the last column", async ({ page }) => {
  await signIn(page, "sokha", "/projects")
  for (const path of ["/projects", "/tasks", "/employees", "/meetings", "/documents", "/departments", "/users", "/requests", "/attendance", "/attendance/records", "/attendance/stations"]) {
    await page.goto(path)
    await expect(page.getByRole("columnheader").last(), path).toHaveText("Actions")
  }
  await page.goto("/projects")
  await page.getByRole("button", { name: "Actions: Company Website Refresh" }).click()
  await page.getByRole("menuitem", { name: "Edit" }).click()
  const form = page.getByRole("dialog", { name: "Edit project" })
  // A click on the dialog must not open the row behind it.
  await form.getByRole("heading").click()
  await expect(page).toHaveURL(/\/projects$/)
  await form.getByLabel(/^Name/).fill("Website Relaunch")
  await form.getByRole("button", { name: "Save" }).click()
  await expect(form).toHaveCount(0)
  await expect(page.getByRole("row").filter({ hasText: "Website Relaunch" })).toBeVisible()
  await expect(page).toHaveURL(/\/projects$/)
})

test("tabs sit beside the title and never scroll up and down", async ({ page }) => {
  await signIn(page, "sokha", "/departments")
  for (const path of ["/departments", "/users", "/requests", "/documents"]) {
    await page.goto(path)
    const tabs = path === "/documents" ? page.getByRole("navigation", { name: "Documents" }) : page.getByRole("tablist")
    await expect(tabs).toBeVisible()
    const [title, bar] = [await page.getByRole("heading", { level: 1 }).boundingBox(), await tabs.boundingBox()]
    expect(Math.abs(title!.y + title!.height / 2 - (bar!.y + bar!.height / 2)), path).toBeLessThan(6)
    expect(await tabs.evaluate((el) => { el.scrollTop = 50; return [el.scrollTop, (el as HTMLElement).offsetWidth - el.clientWidth] }), path).toEqual([0, 0])
  }
})

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true })

  test("row actions work without hovering and the page doesn't scroll sideways", async ({ page }) => {
    await signIn(page, "sokha", "/users")
    for (const path of ["/requests", "/projects", "/employees", "/documents", "/users"]) {
      await page.goto(path)
      await expect(page.getByRole("button", { name: /^Actions: / }).first(), path).toBeInViewport({ ratio: 1 })
    }
    await page.getByRole("button", { name: "Actions: Bopha Sok" }).click()
    await expect(page.getByRole("menuitem", { name: "Deactivate" })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  })
})
