import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"

import { expect, test, type Page } from "@playwright/test"
import encodeQR from "qr"

/** Scanning with Chrome's fake camera, which plays a picture of the printed code of the sample station. */

function sampleCode(): string {
  const body = "static|sta-main|1|0"
  const sum = [...body].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0, 0x811c9dc5).toString(36)
  return Buffer.from(`${body}|${sum}`).toString("base64url")
}

/** One 640×480 frame: the code in the middle of a grey wall. */
function cameraFile(): string {
  const [width, height, scale] = [640, 480, 7]
  const rows = encodeQR(`https://wms.example/attendance/scan?code=${sampleCode()}`, "raw", { border: 3 })
  const luma = Buffer.alloc(width * height, 150)
  const [left, top] = [width, height].map((side) => Math.floor((side - rows.length * scale) / 2))
  rows.forEach((row, y) => row.forEach((dark, x) => {
    for (let line = 0; line < scale; line++) luma.fill(dark ? 20 : 235, (top + y * scale + line) * width + left + x * scale, (top + y * scale + line) * width + left + (x + 1) * scale)
  }))
  const file = path.resolve("test-results", `camera-${process.pid}.y4m`)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, Buffer.concat([Buffer.from(`YUV4MPEG2 W${width} H${height} F10:1 Ip A1:1 C420jpeg\nFRAME\n`), luma, Buffer.alloc((width * height) / 2, 128)]))
  return file
}

test.use({
  viewport: { width: 390, height: 844 },
  permissions: ["camera"],
  launchOptions: { args: ["--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${cameraFile()}`] },
})

async function signIn(page: Page, who: string, next = "/dashboard") {
  await page.goto(`/login?next=${encodeURIComponent(next)}`)
  await page.getByLabel("Email").fill(`${who}@example.com`)
  await page.getByLabel("Password", { exact: true }).fill("sample-password")
  await page.getByRole("button", { name: "Sign in", exact: true }).click()
  await page.waitForURL((url) => url.pathname === next.split("?")[0])
}

/** Signs the administrator in, changes something, and signs out. */
async function asAdmin(page: Page, work: () => Promise<void>) {
  await signIn(page, "sokha", "/attendance/stations")
  await work()
  await page.context().clearCookies()
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem("wms_mock_db")!)
    localStorage.setItem("wms_mock_db", JSON.stringify({ ...data, current_user_id: null }))
  })
}

async function usePrintedCodes(page: Page) {
  await page.goto("/settings?tab=attendance")
  const dialog = page.getByRole("dialog", { name: "Settings" })
  await dialog.getByLabel("Code", { exact: true }).click()
  await page.getByRole("option", { name: "Printed" }).click()
  await expect(dialog.getByText("A code works for")).toHaveCount(0)
}

test("an employee scans in with the camera, and holding the phone longer changes nothing", async ({ page }) => {
  await asAdmin(page, () => usePrintedCodes(page))
  await signIn(page, "bopha")
  await page.getByRole("button", { name: "Scan to check in" }).click()
  await page.waitForURL("**/attendance/scan")
  await page.getByRole("button", { name: "Scan to check in" }).click()
  await expect(page.getByRole("heading", { name: "You are checked in" })).toBeVisible()
  await expect(page.locator("video")).toHaveCount(0)

  // The next scan has to be asked for, says what it does, and is refused this soon.
  await page.reload()
  await page.getByRole("button", { name: "Scan to check out" }).click()
  await expect(page.getByText("You checked in a moment ago. Nothing was changed.")).toBeVisible()

  await page.goto("/attendance")
  await expect(page.getByRole("tab", { name: "My attendance" })).toHaveAttribute("aria-selected", "true")
  await expect(page.getByRole("tab", { name: "QR stations" })).toHaveCount(0)
  await page.getByRole("button", { name: /^Actions: / }).first().click()
  await page.getByRole("menuitem", { name: "Open" }).click()
  await expect(page.getByRole("dialog")).toContainText("Main entrance")
})

test("the phone's own camera app opens the scan page, also through sign-in", async ({ page }) => {
  await asAdmin(page, () => usePrintedCodes(page))
  await page.goto(`/attendance/scan?code=${sampleCode()}`)
  await page.getByLabel("Email").fill("bopha@example.com")
  await page.getByLabel("Password", { exact: true }).fill("sample-password")
  await page.getByRole("button", { name: "Sign in", exact: true }).click()
  // Nothing happens before the person taps.
  await page.getByRole("button", { name: "Check in", exact: true }).click()
  await expect(page.getByRole("heading", { name: "You are checked in" })).toBeVisible()
  await expect(page).toHaveURL(/\/attendance\/scan$/)
})

test("problems with the camera and the location are explained", async ({ page, context }) => {
  await asAdmin(page, async () => {
    await usePrintedCodes(page)
    const location = page.getByRole("switch", { name: "Check the location" })
    await location.click()
    await expect(location).toBeChecked()
  })
  await signIn(page, "bopha", "/attendance/scan")
  const start = page.getByRole("button", { name: "Scan to check in" })
  const again = page.getByRole("button", { name: "Try again" })

  await context.grantPermissions(["camera", "geolocation"])
  await context.setGeolocation({ latitude: 11.6, longitude: 104.9282, accuracy: 10 })
  await start.click()
  await expect(page.getByText("You are too far from the office to check in or out.")).toBeVisible()

  await again.click()
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("no", "NotAllowedError"))
  })
  await start.click()
  await expect(page.getByText(/Camera access is blocked/)).toBeVisible()

  await page.reload()
  await context.setGeolocation({ latitude: 11.5565, longitude: 104.9282, accuracy: 10 })
  await start.click()
  await expect(page.getByRole("heading", { name: "You are checked in" })).toBeVisible()
})

test("a station's screen shows a code that changes, until the station is turned off", async ({ page, context }) => {
  await signIn(page, "sokha", "/attendance/stations")
  const menu = async (item: string) => {
    await page.getByRole("button", { name: "Actions: Main entrance" }).click()
    await page.getByRole("menuitem", { name: item }).click()
  }
  const opened = context.waitForEvent("page")
  await menu("Open QR screen")
  const screen = await opened
  await expect(screen.getByRole("heading", { name: "Main entrance" })).toBeVisible()
  const picture = screen.getByRole("img", { name: /Attendance QR code/ })
  const first = await picture.locator("path").getAttribute("d")
  await expect.poll(() => picture.locator("path").getAttribute("d"), { timeout: 30_000 }).not.toBe(first)

  await menu("Turn off")
  await expect(page.getByRole("row", { name: /Main entrance/ })).toContainText("Off")
  await screen.reload()
  await expect(screen.getByText("This station is turned off. Ask an administrator.")).toBeVisible()
  await expect(picture).toHaveCount(0)
})
