import { TOOL, ZONES, type ToolId } from './names'

/** What a tool reads now: `needs` is only for what waits for an answer. */
export interface Reading { value: string; needs?: boolean }

/** The lab without the room: the same tools by zone, each with what it reads now. They open the same panels. */
export function FlatLab({ readings, active, onPick, why }: { readings: Partial<Record<ToolId, Reading>>; active: ToolId | null; onPick: (id: ToolId) => void; why: string | null }) {
  return (
    <div className="lab-flat" data-testid="flat-lab" data-open={active !== null}>
      {why && <p className="lab-flat-why" role="status">{why}</p>}
      {ZONES.map(zone => (
        <section key={zone.id} data-zone={zone.id} aria-label={zone.name}>
          <h3>{zone.name}</h3>
          <div>
            {zone.groups.flatMap(g => g.tools).map(id => {
              const r = readings[id]
              return (
                <button key={id} type="button" data-active={active === id} data-needs={r?.needs || undefined} onClick={() => onPick(id)}>
                  <strong>{TOOL[id].name}</strong>
                  <b>{r?.value ?? 'not read'}</b>
                  <small>{TOOL[id].use}</small>
                </button>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}
