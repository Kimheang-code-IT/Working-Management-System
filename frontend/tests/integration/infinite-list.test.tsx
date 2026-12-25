import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ListTable } from "@/components/shared/list-table"
import { api, clearApiCache, lookForNews, refreshQueries } from "@/lib/api/api-client"
import { useList } from "@/components/shared/kit"
import { ApiHttpError, type HttpRequest } from "@/lib/api/http-client"

/** How a list loads piece by piece, against a small server that counts its requests. */

type Row = { id: string; name: string }
let rows: Row[] = []
let calls: string[] = []
let failing = false
const people = (n: number, from = 0): Row[] => Array.from({ length: n }, (_, i) => ({ id: `p${from + i}`, name: `Person ${from + i}` }))

vi.mock("@/lib/preferences", () => ({ useText: () => (text: unknown) => text }))
vi.mock("@/lib/mock/server", () => ({
  handle: async (_path: string, { method = "GET", query }: HttpRequest) => {
    if (method !== "GET") return undefined
    const { q, sort, page, page_size } = query as { q?: string; sort?: string; page: number; page_size: number }
    calls.push(`${q ?? ""}|${sort ?? ""}|${page}x${page_size}`)
    await new Promise((resolve) => setTimeout(resolve, 5))
    if (failing) throw new ApiHttpError(503, "down", "Not reachable.")
    const found = rows.filter((r) => r.name.includes(q ?? ""))
    if (sort?.startsWith("-")) found.reverse()
    return { items: found.slice((page - 1) * page_size, page * page_size), total: found.length, page, page_size }
  },
}))

beforeEach(() => {
  clearApiCache()
  rows = people(230)
  calls = []
  failing = false
})

async function open() {
  const hook = renderHook(() => useList<Row>("/people", { sort: "name" }))
  const table = () => hook.result.current.table
  await waitFor(() => expect(table().rows).toHaveLength(50))
  const more = async () => {
    const before = table().rows.length
    act(() => table().onLoadMore())
    await waitFor(() => expect(table().rows.length).toBeGreaterThan(before))
  }
  return { hook, table, more, ids: () => table().rows.map((r) => r.id) }
}

describe("a list that loads while scrolling", () => {
  it("loads page after page until the end, each once", async () => {
    const { table, more, ids } = await open()
    expect(table()).toMatchObject({ total: 230, hasMore: true })
    for (let i = 0; i < 4; i++) await more()
    expect(ids()).toEqual(rows.map((r) => r.id))
    expect(table().hasMore).toBe(false)
    act(() => table().onLoadMore())
    expect(calls).toEqual(["|name|1x50", "|name|2x50", "|name|3x50", "|name|4x50", "|name|5x50"])
  })

  it("asks once however often the end is reported", async () => {
    const { table } = await open()
    act(() => {
      for (let i = 0; i < 5; i++) table().onLoadMore()
    })
    await waitFor(() => expect(table().rows).toHaveLength(100))
    expect(calls).toHaveLength(2)
  })

  it("starts again for another search or order, and drops the old answer", async () => {
    const { hook, table, more } = await open()
    await more()
    act(() => table().onLoadMore())
    act(() => table().onSortChange({ id: "name", direction: "desc" }))
    expect(table()).toMatchObject({ stale: true, hasMore: false })
    await waitFor(() => expect(table().stale).toBe(false))
    expect(table().rows).toHaveLength(50)
    expect(table().rows[0].id).toBe("p229")
    act(() => hook.result.current.setQ("Person 22"))
    await waitFor(() => expect(table().total).toBe(11))
    expect(table().rows.every((r) => r.name.startsWith("Person 22"))).toBe(true)
    expect(table().hasMore).toBe(false)
  })

  it("neither repeats nor skips records when the list changed meanwhile", async () => {
    const { table, more, ids } = await open()
    rows = [...people(1, 999), ...rows] // everything moved down by one
    await more()
    expect(ids()).toEqual(rows.slice(0, 100).map((r) => r.id))
    rows = rows.slice(3) // and up by three
    await more()
    expect(ids()).toEqual(rows.slice(0, 150).map((r) => r.id))
    expect(table().total).toBe(228)
  })

  it("keeps what is loaded, up to date, after a change", async () => {
    const { table, more, ids } = await open()
    await more()
    await more()
    calls = []
    rows = rows.filter((r) => r.id !== "p3")
    await act(() => api.post("/people/p3/remove"))
    await waitFor(() => expect(table().total).toBe(229))
    expect(ids()).toEqual(rows.slice(0, 150).map((r) => r.id))
    expect(calls).toEqual(["|name|1x200"]) // one large page instead of three
  })

  it("leaves very long lists alone when only a timer looks for news", async () => {
    rows = people(1300)
    const { table, more } = await open()
    while (table().rows.length <= 1000) await more()
    calls = []
    act(() => lookForNews())
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(calls).toEqual([])
    act(() => refreshQueries())
    await waitFor(() => expect(calls).toHaveLength(6))
  })

  it("keeps the rows when loading more fails, and continues on request", async () => {
    const { table } = await open()
    failing = true
    act(() => table().onLoadMore())
    await waitFor(() => expect(table().error).toBe("Not reachable."))
    expect(table().rows).toHaveLength(50)
    act(() => table().onLoadMore()) // not by itself
    expect(calls).toHaveLength(2)
    failing = false
    act(() => table().onRetry())
    await waitFor(() => expect(table().rows).toHaveLength(100))
    expect(table().error).toBeUndefined()
  })
})

describe("the table's states", () => {
  const props = { columns: [{ id: "name", header: "Name", cell: (r: Row) => r.name }], rowKey: (r: Row) => r.id, emptyTitle: "No people" }

  it("shows how much is loaded, the end, and problems with a way out", () => {
    vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} })
    const onRetry = vi.fn()
    const more = { onRetry, onLoadMore: vi.fn(), total: 230, hasMore: true }
    const { rerender } = render(<ListTable {...props} {...more} rows={people(50)} />)
    expect(screen.getByText("50 of 230 records")).toBeTruthy()
    rerender(<ListTable {...props} {...more} loadingMore rows={people(50)} />)
    expect(screen.getByRole("status").textContent).toContain("Loading…")
    rerender(<ListTable {...props} {...more} error="Not reachable." rows={people(50)} />)
    expect(screen.getByText("Person 0")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(onRetry).toHaveBeenCalledOnce()
    rerender(<ListTable {...props} rows={people(3)} />)
    expect(screen.getByRole("status").textContent).toBe("End of list")
    rerender(<ListTable {...props} rows={[]} />)
    expect(screen.getByText("No people")).toBeTruthy()
    rerender(<ListTable {...props} rows={[]} error="Not reachable." onRetry={onRetry} />)
    expect(screen.getByText("Couldn't load this list")).toBeTruthy()
    vi.unstubAllGlobals()
  })
})
