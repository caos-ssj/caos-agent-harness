import type { LabInstrumentId } from './Camera'

/** The tools that are about the team: they share the table and have no machine of their own. */
export type TeamId = 'agents' | 'experts' | 'memory' | 'connections'
export const isTeam = (id: string | null): id is TeamId => id === 'agents' || id === 'experts' || id === 'memory' || id === 'connections'
export type ToolId = LabInstrumentId | TeamId | 'whiteboard' | 'tray'

/** The name says what you do there, the line what you get, the steps how it goes. The room, the bar and the panels read it from here. */
export const TOOL: Record<ToolId, { name: string; use: string; gets: string; steps: readonly [string, string, string] }> = {
  osciloscopio: { name: 'Who to trust', use: 'How often each agent is accepted at the first try.', gets: 'A pick you can defend, and how sure it is.',
    steps: ['Decide deliveries: every verdict is a measure.', 'Read the bar: the wider it is, the less we know.', 'Give the next task to the one whose worst case is best.'] },
  'mesa-holografica': { name: 'Compare agents', use: 'The same task for two agents, several runs each.', gets: 'Which of two agents does it better, measured.',
    steps: ['Write one task and pick two agents.', 'Choose how many runs: three or more say something.', 'Decide each answer; the score counts what you accept.'] },
  mutacion: { name: 'Check the tests', use: 'Faults planted on purpose: which ones your tests miss.', gets: 'The faults your tests would let through.',
    steps: ['The check breaks a copy of the code, one fault at a time.', 'If the tests fail, the fault was caught. If they pass, it got through.', 'Ask for a test for each one that got through.'] },
  whiteboard: { name: 'Plan work', use: 'A goal split in parts, each with its agent, in order.', gets: 'One answer, built by several agents in order.',
    steps: ['Write the goal and ask for the parts, or start from a template.', 'Read every part: who does it, what it waits for, if it may write.', 'Launch. Follow it on the route and decide the result.'] },
  cerebro: { name: 'The team now', use: 'Who works, who waits, who stopped answering.', gets: 'Who is stuck, before it costs you time.',
    steps: ['See what each agent is doing.', 'Open a task to read how it goes.', 'Close what stopped answering: again, failed or discarded.'] },
  supercomputador: { name: 'Land changes', use: 'A change is read by another agent and tested before it is saved.', gets: 'Changes that were read, tested and can be taken back.',
    steps: ['Agents write in their own copy, never in your folder.', 'Another agent reads the change without knowing who made it, and the tests run.', 'You save it on its own branch; you can take it back.'] },
  local: { name: 'Ask local models', use: 'Private answers from the models on this machine.', gets: 'Answers with nothing leaving your machine.',
    steps: ['Turn Ollama on.', 'Write a question and pick one model, or two to compare.', 'Nothing leaves this machine.'] },
  tray: { name: 'Decide deliveries', use: 'Accept, return or ask for proof of what came back.', gets: 'A verdict on every delivery, yours.',
    steps: ['Read the summary and what it had to prove.', 'Look at what it changed.', 'Accept, return with a note, or ask for proof.'] },
  'muro-curvo': { name: 'What happened', use: 'Every event of the lab, by channel and by day.', gets: 'The whole story, with its dates.',
    steps: ['Pick a channel.', 'Each mark is something that happened.', 'Open a line to see the task behind it.'] },
  archivo: { name: 'Find answers', use: 'Search everything the agents have delivered.', gets: 'An answer you already paid for.',
    steps: ['Write what you remember of it.', 'Open the delivery.', 'Ask it again, or compare agents on it.'] },
  agents: { name: 'Meet the agents', use: 'Who each agent is, what it may do and how it is doing.', gets: 'Different AIs as one team, each in its place.',
    steps: ['Read who is behind each name and what a call costs.', 'See how often it is accepted.', 'Open one, or give it a task.'] },
  experts: { name: 'Experts', use: 'Pages of rules: any agent can work as any of them.', gets: 'The same agent as tester, researcher or writer.',
    steps: ['Find the expert the task needs.', 'Use it: the command bar opens with it chosen.', 'Its record grows with your verdicts.'] },
  memory: { name: 'Memory', use: 'What every plan of this project is told, kept by you.', gets: 'Agents that do not start from zero each time.',
    steps: ['A plan that ends may propose a sentence.', 'Keep it or discard it: nothing is kept by itself.', 'The next plans are told what you kept.'] },
  connections: { name: 'Connections', use: 'What the lab is plugged into on this machine, read now.', gets: 'What works today, and what is missing.',
    steps: ['Read what is ready and what is off.', 'Keys are never shown.', 'Change them in the office.'] },
}

/** One button of the bar and the tools it holds: they share a panel, as tabs. */
export interface Group { id: string; name: string; tools: readonly ToolId[] }
export const ZONES: readonly { id: string; name: string; groups: readonly Group[] }[] = [
  { id: 'test', name: 'Test', groups: [
    { id: 'choose', name: 'Choose an agent', tools: ['osciloscopio', 'mesa-holografica'] },
    { id: 'check', name: 'Check the tests', tools: ['mutacion'] },
  ] },
  { id: 'run', name: 'Run', groups: [
    { id: 'plan', name: 'Plan work', tools: ['whiteboard', 'cerebro'] },
    { id: 'land', name: 'Land changes', tools: ['supercomputador'] },
    { id: 'local', name: 'Ask local models', tools: ['local'] },
  ] },
  { id: 'review', name: 'Review', groups: [
    { id: 'decide', name: 'Decide deliveries', tools: ['tray'] },
    { id: 'history', name: 'History', tools: ['muro-curvo', 'archivo'] },
  ] },
  { id: 'team', name: 'Team', groups: [
    { id: 'agents', name: 'Agents and experts', tools: ['agents', 'experts', 'memory'] },
    { id: 'connections', name: 'Connections', tools: ['connections'] },
  ] },
]

export const groupOf = (id: ToolId | null): Group | null => (id === null ? null : ZONES.flatMap(z => z.groups).find(g => g.tools.includes(id)) ?? null)
export const zoneOf = (id: ToolId | null): string | undefined => (id === null ? undefined : ZONES.find(z => z.groups.some(g => g.tools.includes(id)))?.id)
