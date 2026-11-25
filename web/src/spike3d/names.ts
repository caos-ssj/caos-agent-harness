import type { LabInstrumentId } from './Camera'

export type ToolId = LabInstrumentId | 'whiteboard' | 'tray'

/** The name says what you do there and the line says what you get. The room, the bar and the panels read it from here. */
export const TOOL: Record<ToolId, { name: string; use: string }> = {
  'mesa-holografica': { name: 'Compare agents', use: 'The same task for two agents, several runs, judged blind.' },
  mutacion: { name: 'Check the tests', use: 'Faults planted on purpose: which ones your tests miss.' },
  osciloscopio: { name: 'Who to trust', use: 'How often each agent is accepted at the first try.' },
  whiteboard: { name: 'Plan work', use: 'Split a goal across agents and launch it.' },
  supercomputador: { name: 'Land changes', use: 'Blind review and tests before a change reaches its branch.' },
  cerebro: { name: 'Watch the team', use: 'Who works, who waits and who delegates to whom.' },
  local: { name: 'Ask local models', use: 'Private answers from the models on this machine.' },
  tray: { name: 'Decide deliveries', use: 'Accept, return or ask for proof of what came back.' },
  'muro-curvo': { name: 'What happened', use: 'Every event of the lab, by channel and by day.' },
  archivo: { name: 'Find answers', use: 'Search everything the agents have delivered.' },
}

/** The three columns of the room. */
export const ZONES: readonly { id: string; name: string; use: string; items: readonly ToolId[] }[] = [
  { id: 'test', name: 'Test', use: 'measure an agent', items: ['mesa-holografica', 'mutacion', 'osciloscopio'] },
  { id: 'run', name: 'Run', use: 'give it work', items: ['whiteboard', 'supercomputador', 'cerebro', 'local'] },
  { id: 'review', name: 'Review', use: 'decide with evidence', items: ['tray', 'muro-curvo', 'archivo'] },
]

export const zoneOf = (id: ToolId | null): string | undefined => (id === null ? undefined : ZONES.find(z => z.items.includes(id))?.id)
