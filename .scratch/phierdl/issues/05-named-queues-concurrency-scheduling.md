# 05: Named queues, concurrency limits & time-window scheduling

**What to build:** Let users organize transfers into a built-in `Default` queue and custom named queues, each with its own concurrency cap, priority ordering, and optional recurring start/stop schedule.

**Blocked by:** 01: Tracer bullet — Single-stream download end-to-end

**Status:** ready-for-agent

- [ ] Built-in `Default` queue (concurrency default 3) is seeded automatically; users can create, rename, configure, and delete additional named queues persisted in SQLite
- [ ] Per-queue concurrency semaphores strictly cap active simultaneous downloads per queue while automatically promoting the next queued item in priority order as slots open
- [ ] Users can assign a queue when adding a download, move existing downloads between queues, and reorder queued items by priority
- [ ] Any queue can hold an optional schedule (start time, stop time, recurring days of the week) that automatically starts queued items when the window opens and pauses active queue items when it closes
- [ ] Sidebar lists queues with counts and exposes one-click Start Queue / Pause Queue manual override actions
- [ ] Engine integration tests verify concurrency enforcement, priority promotion, cross-queue moves, and schedule window start/stop transitions using an injectable clock
- [ ] Frontend tests verify creating a queue, switching sidebar queue views, and triggering queue start/pause actions
