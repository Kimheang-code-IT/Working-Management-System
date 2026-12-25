import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { ConfirmDialog, FormDialog } from "@/components/shared/kit"
import { ApiHttpError } from "@/lib/api/http-client"

vi.mock("@/lib/preferences", () => ({ useText: () => (text: unknown) => text }))
afterEach(cleanup)

const fields = [{ name: "name", label: "Name", required: true }, { name: "days", label: "Days", type: "number" as const }]

describe("FormDialog", () => {
  it("asks for required fields before sending anything", async () => {
    const onSubmit = vi.fn()
    render(<FormDialog title="New" fields={fields} onSubmit={onSubmit} onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(await screen.findByText("This field is required.")).toBeTruthy()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it("sends typed values and closes", async () => {
    const [onSubmit, onClose] = [vi.fn().mockResolvedValue(undefined), vi.fn()]
    render(<FormDialog title="New" fields={fields} onSubmit={onSubmit} onClose={onClose} />)
    fireEvent.change(screen.getByLabelText(/Name/), { target: { value: "Annual" } })
    fireEvent.change(screen.getByLabelText(/Days/), { target: { value: "1.5" } })
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(onSubmit).toHaveBeenCalledWith({ name: "Annual", days: 1.5 })
  })

  it("shows the API's problem next to its field and stays open", async () => {
    const onClose = vi.fn()
    const onSubmit = vi.fn().mockRejectedValue(new ApiHttpError(422, "invalid", "Check the fields.", null, { name: ["Already used."], other: ["Something else."] }))
    render(<FormDialog title="New" fields={fields} initial={{ name: "A" }} onSubmit={onSubmit} onClose={onClose} />)
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(await screen.findByText("Already used.")).toBeTruthy()
    // Problems with something that isn't on the form are still shown.
    expect(screen.getByText("Something else.")).toBeTruthy()
    expect(screen.getByLabelText(/Name/).getAttribute("aria-invalid")).toBe("true")
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe("ConfirmDialog", () => {
  it("needs the reason when it is required", async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined)
    render(<ConfirmDialog title="Reject?" description="They see it." confirmLabel="Reject" reason="required" onConfirm={onConfirm} onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole("button", { name: "Reject" }))
    expect(await screen.findByText("Enter a reason.")).toBeTruthy()
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: " Too busy " } })
    fireEvent.click(screen.getByRole("button", { name: "Reject" }))
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith("Too busy"))
  })
})
