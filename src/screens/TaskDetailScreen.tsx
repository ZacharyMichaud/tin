import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useUid } from '../auth/useSession'
import { AddTaskSheet } from '../components/AddTaskSheet'
import { BackdateSheet } from '../components/BackdateSheet'
import { GroupBadge } from '../components/GroupRow'
import { DaysBadge, DueBadge, ProgressRing, SubtaskRow } from '../components/TaskRow'
import {
  BackButton,
  cardCls,
  inputCls,
  PinIcon,
  primaryBtn,
  secondaryBtn,
  Section,
} from '../components/ui'
import { useLogDone, usePin } from '../data/helpers'
import {
  useAddTask,
  useDeleteTask,
  useHistory,
  useMemberNames,
  useTasks,
  useUndoCompletion,
  useUpdateTask,
} from '../data/queries'
import { daysBetween, daysSince, fmtAgo, fmtDay, fmtDue, todayLocal } from '../lib/dates'
import { itemDone, nextSubtaskOrder } from '../lib/subtasks'
import { dueText, taskState } from '../lib/task-state'
import type { TaskWithLast } from '../lib/types'

export function TaskDetailScreen() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const uid = useUid()
  const { data: tasks, isLoading } = useTasks()
  const { data: history } = useHistory(id ?? '')
  const nameFor = useMemberNames(uid)
  const logDone = useLogDone()
  const pin = usePin()
  const addTask = useAddTask()
  const updateTask = useUpdateTask()
  const deleteTask = useDeleteTask()
  const undo = useUndoCompletion()
  const [editing, setEditing] = useState(false)
  const [backdating, setBackdating] = useState<TaskWithLast | null>(null)
  const [newSubtask, setNewSubtask] = useState('')

  const task = tasks?.find((t) => t.id === id)

  const subtasks = useMemo(
    () =>
      (tasks ?? [])
        .filter((t) => t.parent_id === id && !t.archived)
        .sort((a, b) => a.sort_order - b.sort_order || (a.created_at < b.created_at ? -1 : 1)),
    [tasks, id],
  )
  const parent = tasks?.find((t) => t.id === task?.parent_id)

  const cadence = useMemo(() => {
    if (!history || history.length < 3) return null
    const days = history.map((h) => h.done_on).sort()
    const gaps: number[] = []
    for (let i = 1; i < days.length; i++) gaps.push(daysBetween(days[i - 1], days[i]))
    gaps.sort((a, b) => a - b)
    return { median: gaps[Math.floor(gaps.length / 2)], count: history.length }
  }, [history])

  if (!task) {
    return (
      <div className="px-4 pt-6">
        <p className="text-stone-500">{isLoading ? 'Loading…' : 'Task not found.'}</p>
        <button className="mt-3 font-semibold text-accent" onClick={() => navigate('/')}>
          Back home
        </button>
      </div>
    )
  }

  const s = taskState(task, task.last?.done_on ?? null)
  const who = (u: string) => nameFor(task.space_id, u)
  const isGroup = task.is_group
  // a bucket never completes, so a full checklist doesn't close it
  const done = isGroup ? null : itemDone(task, subtasks)
  const doneCount = subtasks.filter((t) => t.last).length
  const openItems = subtasks.length - doneCount
  // recurring tasks and subtasks themselves stay flat — one level only
  const canHaveSubtasks = task.kind === 'oneoff' && !task.parent_id
  // a met deadline stops mattering; only a live one shows
  const deadline = task.due_on && !done ? `due ${fmtDue(task.due_on)}` : null
  // pinning is for open, top-level one-offs (0007); a done one keeps its pin
  // so an undo puts it back up next, but there's nothing to toggle meanwhile
  const canPin = task.kind === 'oneoff' && !task.parent_id && !isGroup && !task.archived && !done
  const pinned = !!task.pinned_at
  const meta = isGroup
    ? [
        'group',
        openItems === 1 ? '1 open' : `${openItems} open`,
        doneCount > 0 ? `${doneCount} ticked off` : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : [
        task.kind === 'recurring' ? `every ${task.interval_days}d` : 'one-time',
        pinned && !done ? 'pinned' : null,
        deadline,
        // with a checklist the count is the status; with a deadline the countdown
        // is already the badge, and "not logged yet" only confuses either way
        subtasks.length > 0
          ? `${doneCount} of ${subtasks.length} done`
          : deadline
            ? null
            : dueText(s),
      ]
        .filter(Boolean)
        .join(' · ')

  function del() {
    if (!task) return
    const noun = isGroup ? 'items' : 'subtasks'
    const extra = subtasks.length ? `, its ${subtasks.length} ${noun}` : ''
    if (!window.confirm(`Delete “${task.title}”${extra} and the whole history?`)) return
    deleteTask.mutate({ id: task.id })
    navigate('/')
  }

  function addSubtask(e: FormEvent) {
    e.preventDefault()
    const title = newSubtask.trim()
    if (!title || !task) return
    addTask.mutate({
      id: crypto.randomUUID(),
      space_id: task.space_id, // RLS and the 0003 trigger both require the parent's space
      title,
      notes: null,
      kind: 'oneoff',
      interval_days: null,
      sort_order: nextSubtaskOrder(subtasks),
      parent_id: task.id,
      due_on: null, // deadlines live on the item, not its steps
      createdBy: uid,
    })
    setNewSubtask('') // input keeps focus so a whole checklist goes in one go
  }

  function toggleSubtask(sub: TaskWithLast) {
    if (sub.last) undo.mutate({ completionId: sub.last.id, taskId: sub.id })
    else logDone(sub, todayLocal())
  }

  return (
    // clears the snackbar, which no longer has a tab bar to sit on
    <div className="px-4 pt-4 pb-[calc(9rem+env(safe-area-inset-bottom))]">
      <BackButton />

      {parent && (
        <button
          className="mb-3 flex max-w-full items-center gap-1.5 text-sm text-stone-500"
          onClick={() => navigate(`/task/${parent.id}`)}
        >
          <span className="shrink-0 text-stone-400">part of</span>
          <span className="truncate font-medium text-accent">{parent.title}</span>
        </button>
      )}

      <div className={`${cardCls} mb-4 flex items-center gap-4 p-4`}>
        {isGroup ? (
          <GroupBadge open={openItems} size="lg" />
        ) : subtasks.length > 0 ? (
          <ProgressRing done={doneCount} total={subtasks.length} size="lg" />
        ) : task.due_on && !done ? (
          <DueBadge dueOn={task.due_on} size="lg" />
        ) : (
          <DaysBadge task={task} size="lg" />
        )}
        <div className="min-w-0">
          <h1 className="text-xl font-bold leading-tight">{task.title}</h1>
          <p className="mt-1 text-sm text-stone-500">{meta}</p>
          {done && (
            <p className="text-sm text-stone-500">
              done {fmtAgo(daysSince(done.done_on))} by {who(done.done_by)}
            </p>
          )}
          {task.archived && (
            <span className="mt-1 inline-block rounded bg-stone-100 px-1.5 py-0.5 text-[10px] text-stone-500 dark:bg-stone-800">
              archived
            </span>
          )}
        </div>
      </div>

      {task.notes && (
        <p className="mb-4 select-text whitespace-pre-wrap px-1 text-sm text-stone-500">{task.notes}</p>
      )}
      {cadence && (
        <p className="mb-4 px-1 text-sm text-stone-400">
          logged {cadence.count}× · usually every ~{cadence.median}d
        </p>
      )}

      {canHaveSubtasks && (
        <Section title={isGroup ? 'Items' : 'Subtasks'}>
          {subtasks.length > 0 && (
            <ul className={`${cardCls} px-3 pb-1`}>
              {subtasks.map((sub) => (
                <SubtaskRow
                  key={sub.id}
                  task={sub}
                  onTap={() => toggleSubtask(sub)}
                  onLongPress={() => setBackdating(sub)}
                  trailing={
                    <>
                      <button
                        aria-label={`Open “${sub.title}”`}
                        className="flex h-13 w-8 shrink-0 items-center justify-center text-stone-300 dark:text-stone-600"
                        onClick={() => navigate(`/task/${sub.id}`)}
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M9 18l6-6-6-6" />
                        </svg>
                      </button>
                      <button
                        aria-label={`Delete “${sub.title}”`}
                        className="flex h-13 w-8 shrink-0 items-center justify-center text-stone-300 dark:text-stone-600"
                        onClick={() => {
                          if (sub.last && !window.confirm(`Delete “${sub.title}” and its history?`))
                            return
                          deleteTask.mutate({ id: sub.id })
                        }}
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M6 6l12 12M18 6L6 18" />
                        </svg>
                      </button>
                    </>
                  }
                />
              ))}
            </ul>
          )}
          <form className="flex gap-2" onSubmit={addSubtask}>
            <input
              className={`${inputCls} flex-1`}
              placeholder={isGroup ? 'Add an item' : 'Add a subtask'}
              value={newSubtask}
              onChange={(e) => setNewSubtask(e.target.value)}
            />
            <button className={primaryBtn} disabled={!newSubtask.trim()}>
              Add
            </button>
          </form>
          {subtasks.length > 0 && (
            <p className="px-1 text-xs text-stone-400">
              {isGroup
                ? 'Ticked items leave the group and wait in Done — tap one here to put it back.'
                : task.last
                  ? 'Marked done by hand — remove the log below to reopen it.'
                  : doneCount === subtasks.length
                    ? 'All done — it’s in Done now.'
                    : 'Ticking the last one moves this to Done.'}
            </p>
          )}
        </Section>
      )}

      <div className="mb-6 grid grid-cols-2 gap-2">
        {!isGroup && (
          <>
            <button className={primaryBtn} onClick={() => logDone(task, todayLocal())}>
              {subtasks.length > 0 ? 'Done anyway' : 'Done today'}
            </button>
            <button className={secondaryBtn} onClick={() => setBackdating(task)}>
              Another day…
            </button>
          </>
        )}
        {canPin && (
          <button
            className={`col-span-2 flex items-center justify-center gap-2 ${
              pinned
                ? 'h-12 rounded-xl border border-accent px-4 font-semibold text-accent transition active:scale-[0.98]'
                : secondaryBtn
            }`}
            onClick={() => pin(task, !pinned)}
          >
            <PinIcon size={18} filled={pinned} />
            {pinned ? 'Unpin' : 'Pin to Up next'}
          </button>
        )}
        <button className={secondaryBtn} onClick={() => setEditing(true)}>
          Edit
        </button>
        <button
          className={secondaryBtn}
          onClick={() => updateTask.mutate({ id: task.id, patch: { archived: !task.archived } })}
        >
          {task.archived ? 'Restore' : 'Archive'}
        </button>
        <button
          className="col-span-2 h-12 rounded-xl border border-red-200 font-semibold text-red-600 transition active:scale-[0.98] dark:border-red-950"
          onClick={del}
        >
          Delete {isGroup ? 'group' : 'task'}
        </button>
      </div>

      {/* a group has no log of its own — its items each keep their own */}
      {!isGroup && (
        <Section title="History">
          {(history ?? []).length === 0 && <p className="px-1 text-sm text-stone-400">No logs yet.</p>}
          {(history ?? []).map((h) => (
            <div key={h.id} className={`${cardCls} flex items-center justify-between p-3 text-sm`}>
              <span className="min-w-0 truncate">
                {fmtDay(h.done_on)}{' '}
                <span className="text-stone-400">
                  · {fmtAgo(daysSince(h.done_on))} · {who(h.done_by)}
                </span>
              </span>
              {h.done_by === uid && (
                <button
                  aria-label="Remove this log"
                  className="shrink-0 p-1 text-stone-400"
                  onClick={() => undo.mutate({ completionId: h.id, taskId: task.id })}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />
                  </svg>
                </button>
              )}
            </div>
          ))}
        </Section>
      )}

      <AddTaskSheet
        open={editing}
        onClose={() => setEditing(false)}
        task={task}
        lockKind={isGroup || !!task.parent_id || subtasks.length > 0}
      />
      <BackdateSheet
        open={backdating !== null}
        onClose={() => setBackdating(null)}
        onPick={(d) => {
          if (backdating) logDone(backdating, d)
        }}
      />
    </div>
  )
}
