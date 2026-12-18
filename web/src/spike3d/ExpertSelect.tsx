import type { SkillInfo } from '../api'

/** The expert a task is done as. Its rules travel with the task, so any agent can take any of them. */
export function ExpertSelect({ skills, value, onChange, label = 'Expert' }: {
  skills: readonly SkillInfo[]
  value: string
  onChange: (name: string) => void
  label?: string
}) {
  const groups = [...new Set(skills.map(s => s.category ?? 'Other'))].sort()
  const picked = skills.find(s => s.name === value)
  return (
    <label>{label}
      <select data-testid="expert-select" value={picked ? value : ''} onChange={e => onChange(e.target.value)}>
        <option value="">No expert: its usual self</option>
        {groups.map(g => (
          <optgroup key={g} label={g}>
            {skills.filter(s => (s.category ?? 'Other') === g).map(s => <option key={s.name} value={s.name}>{s.name}</option>)}
          </optgroup>
        ))}
      </select>
      {picked && <small className="lab-note">{picked.description.length > 120 ? `${picked.description.slice(0, 119)}…` : picked.description}</small>}
    </label>
  )
}

/** What "read-only" really means for these agents. */
export function readOnlyNote(agents: readonly { name: string; readonly_enforced?: boolean }[], names: readonly string[], nameOf: (n: string) => string): string | null {
  const asked = names.filter(n => agents.find(a => a.name === n)?.readonly_enforced !== true)
  return asked.length ? `${asked.map(nameOf).join(' and ')} cannot be held to it: only asked not to write.` : null
}
