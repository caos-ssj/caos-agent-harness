import type { ActivityEvent, OfficeOrchestration, Task } from '../api'
import { isReadOnly } from './labData'

/** What a task is, without saying what it says. Numbers and states stay real. */
export function publicTitle(task: Pick<Task, 'id' | 'text' | 'research' | 'parent_id'>): string {
  if (/^\s*Orchestrate:/i.test(task.text)) return `Orchestration #${task.id}`
  if (/^\[(TORNEO A\/B · LADO|A\/B MATCH · SIDE) [AB]\]/i.test(task.text)) return `A/B match task #${task.id}`
  if (isReadOnly(task)) return `Read-only research #${task.id}`
  return `Task #${task.id}`
}

export function publicTasks(tasks: readonly Task[]): Task[] {
  return tasks.map(t => ({ ...t, text: publicTitle(t), title: null, criteria: null, review_note: null, worktree_key: null, skill: null }))
}

export function publicEvents(events: readonly ActivityEvent[], tasks: readonly Task[]): ActivityEvent[] {
  const byId = new Map(tasks.map(t => [t.id, t]))
  return events.map(e => {
    const task = byId.get(e.task_id)
    return { ...e, text: task ? publicTitle(task) : `Task #${e.task_id}`, note: '' }
  })
}

export function publicRuns(runs: readonly OfficeOrchestration[]): OfficeOrchestration[] {
  return runs.map(run => ({ ...run, goal: 'A goal, kept private', subtasks: run.subtasks.map((s, i) => ({ ...s, title: s.task_id === null ? `Subtask ${i + 1}` : `Task #${s.task_id}` })) }))
}
