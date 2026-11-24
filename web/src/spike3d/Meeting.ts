import type { OfficeOrchestration, RunOverview, SubtaskState } from '../api'
import { cast, type Queue } from './Cast'

export interface HandoffPair {
  from: Queue
  to: Queue
  kind: 'delegation' | 'review'
  label: string
}

function asQueue(name: string | null | undefined): Queue | null {
  if (!name) return null
  return Object.prototype.hasOwnProperty.call(cast, name) ? (name as Queue) : null
}

export function participantsFor(runs: OfficeOrchestration[]) {
  const people = new Set<Queue>()
  for (const run of runs) {
    for (const member of [run.orchestrator, ...run.subtasks.map(sub => sub.agent)]) {
      if (Object.prototype.hasOwnProperty.call(cast, member)) people.add(member as Queue)
    }
  }
  return people
}

export function detectHandoffPairs(runs: OfficeOrchestration[], overview: RunOverview | null): HandoffPair[] {
  const pairs: HandoffPair[] = []
  for (const run of runs) {
    const orchestrator = asQueue(run.orchestrator)
    if (!orchestrator) continue
    const preferred =
      run.subtasks.find(s => (s.state === 'running' || s.state === 'delivered') && asQueue(s.agent) && s.agent !== orchestrator) ??
      run.subtasks.find(s => asQueue(s.agent) && s.agent !== orchestrator)
    const target = asQueue(preferred?.agent)
    if (preferred && target && target !== orchestrator) {
      pairs.push({
        from: orchestrator,
        to: target,
        kind: 'delegation',
        label: preferred.title,
      })
    }
  }

  if (overview?.cycles?.length) {
    const sorted = [...overview.cycles].sort((a, b) => b.at - a.at)
    for (const cycle of sorted) {
      const author = asQueue(cycle.author)
      const verifier = asQueue(cycle.review?.verifier)
      if (author && verifier && author !== verifier) {
        pairs.push({
          from: author,
          to: verifier,
          kind: 'review',
          label: cycle.key,
        })
        break
      }
    }
  }

  return pairs
}

export const subtaskLabels: Record<SubtaskState, string> = {
  queued: 'Queued', running: 'Running', delivered: 'Delivered', failed: 'Failed', cancelled: 'Cancelled',
}
