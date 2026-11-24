import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Board } from './components/Board'
import { api, StateResponse, Task } from './api'

const task = (id: number, changes: Partial<Task> = {}): Task => ({ id, text: `Encargo ${id}`, state: 'to_review', status: 'sent', queue: 'codex', agent: 'codex', skill: null, created: 1700000000, sent_at: null, review: null, review_note: null, reviewed_at: null, delivered: true, parent_id: null, criteria: null, worktree_key: null, effort: null, ...changes })
const state = (tasks: Task[]) => ({ project: 'demo', root: '/tmp/demo', now: 1700001000, agents: [{ name: 'codex', command: 'codex', system: null, timeout: 30, pending: 0, working: 0 }], tasks, running: false, running_tasks: [], last_run: [], skills: [], tiers: [], stats: { tasks: tasks.length, by_status: {}, review: {}, returned_at_least_once: 0, by_agent: {} } } as StateResponse)
const draw = (tasks: Task[], selectedId: number | null = null) => render(<Board office router={null} state={state(tasks)} selectedId={selectedId} onSelect={vi.fn()} onChanged={vi.fn()} onRun={vi.fn()} runnable={0} filter={null} onFilter={vi.fn()} />)

describe('Oficina', () => {
  beforeEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); vi.spyOn(api, 'getOfficeArt').mockResolvedValue({ background: null }); vi.spyOn(api, 'getOfficeCharacters').mockResolvedValue({ characters: {} }); vi.spyOn(api, 'getOfficePresence').mockResolvedValue({ queues: {}, herdr:'sin conexión', observed_at:0, history:[] }) })
  it('selecciona una cola con el plano y crea el encargo en esa cola', async () => {
    const add = vi.spyOn(api, 'addTask').mockResolvedValue({ id: 8, queue: 'person', why: 'queue given' })
    draw([])
    fireEvent.click(within(screen.getByRole('region', { name: 'Plano de puestos y colas' })).getByRole('button', { name: /^Seleccionar destino Persona/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Repartir a esta cola' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Describe la tarea concreta' }), { target: { value: 'Revisar la entrega' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crear en cola' }))
    await waitFor(() => expect(add).toHaveBeenCalledWith({ text: 'Revisar la entrega', queue: 'person', effort: '' }))
  })
  it('filtra entregas y usa la ficha compartida para pedir evidencia', async () => {
    const t = task(4)
    vi.spyOn(api, 'getTask').mockResolvedValue({ ...t, result: 'Resultado real', timeline: [] })
    const review = vi.spyOn(api, 'reviewTask').mockResolvedValue({ id: 4, verdict: 'verify' })
    draw([t, task(5, { state: 'pending', status: 'pending', delivered: false })], 4)
    fireEvent.click(screen.getByRole('button', { name: 'Por revisar · 1' }))
    expect(screen.queryByText('Encargo 5')).not.toBeInTheDocument()
    expect(await screen.findByText('Resumen de la entrega')).toBeInTheDocument()
    expect(screen.queryByText('Evidencia entregada')).not.toBeInTheDocument()
    fireEvent.change(screen.getByRole('textbox', { name: 'Motivo del veredicto' }), { target: { value: 'Falta evidencia' } })
    fireEvent.click(screen.getByRole('button', { name: 'Pedir evidencia' }))
    await waitFor(() => expect(review).toHaveBeenCalledWith(4, 'verify', 'Falta evidencia'))
  })
  it('no consulta el diff general para una tarea sin árbol asignado', async () => {
    const t = task(4)
    vi.spyOn(api, 'getTask').mockResolvedValue({ ...t, result: 'Entrega', timeline: [] })
    const diff = vi.spyOn(api, 'getWorkspaceDiff')
    draw([t], 4)
    fireEvent.click(screen.getByRole('tab', { name: /Diff/ }))
    expect(await screen.findByText('Sin diff atribuible a esta tarea.')).toBeInTheDocument()
    expect(diff).not.toHaveBeenCalled()
  })
  it('distingue un error del diff ausente y permite reintentar', async () => {
    const t = task(4, { worktree_key: 'task-4' })
    vi.spyOn(api, 'getTask').mockResolvedValue({ ...t, result: 'Entrega', timeline: [] })
    const getDiff = vi.spyOn(api, 'getTaskDiff').mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ diff: '', worktree: null } as Awaited<ReturnType<typeof api.getTaskDiff>>)
    draw([t], 4)
    fireEvent.click(screen.getByRole('tab', { name: /Diff/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo cargar')
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText('Sin diff atribuible a esta tarea.')).toBeInTheDocument()
    expect(getDiff).toHaveBeenCalledTimes(2)
  })

})

it('usa la hora de Colombia para el cambio de día y noche', async () => {
  const { colombiaNight } = await import('./components/OfficeMap')
  expect(colombiaNight(new Date('2026-11-19T10:59:00Z'))).toBe(true)
  expect(colombiaNight(new Date('2026-11-19T11:00:00Z'))).toBe(false)
  expect(colombiaNight(new Date('2026-11-19T23:00:00Z'))).toBe(true)
})

it('permite crear con barra y teclado sin sustituir una cola escogida', async () => {
  const { OfficeCommand } = await import('./components/OfficeCommand')
  cleanup()
  const add = vi.spyOn(api, 'addTask').mockResolvedValue({ id: 10, queue: 'person', why: 'queue given' })
  const created = vi.fn()
  render(<OfficeCommand agents={[]} project="demo" onChanged={vi.fn()} onCreated={created} />)
  fireEvent.keyDown(window, { key: '/' })
  const input = screen.getByRole('textbox', { name: /Nuevo encargo/ })
  expect(input).toHaveFocus()
  fireEvent.change(input, { target: { value: 'Consultar el resultado' } })
  fireEvent.change(screen.getByRole('combobox', { name: 'Destino del encargo rápido' }), { target: { value: 'person' } })
  fireEvent.submit(input.closest('form')!)
  await waitFor(() => expect(add).toHaveBeenCalledWith({ text: 'Consultar el resultado', queue: 'person' }))
  expect(created).toHaveBeenCalledWith(10)
})

it('el atajo D solicita motivo y Enter devuelve la entrega', async () => {
  cleanup()
  const t = task(4)
  vi.spyOn(api, 'getTask').mockResolvedValue({ ...t, result: 'Entrega', timeline: [] })
  const review = vi.spyOn(api, 'reviewTask').mockResolvedValue({ id: 4, verdict: 'redo' })
  draw([t], 4)
  fireEvent.keyDown(window, { key: 'd' })
  const reason = screen.getByRole('textbox', { name: 'Motivo del veredicto' })
  expect(reason).toHaveFocus()
  fireEvent.change(reason, { target: { value: 'Falta la prueba' } })
  fireEvent.keyDown(reason, { key: 'Enter' })
  await waitFor(() => expect(review).toHaveBeenCalledWith(4, 'redo', 'Falta la prueba'))
})

it('el atajo E pide evidencia para la entrega seleccionada', async () => {
  cleanup()
  const t = task(4)
  vi.spyOn(api, 'getTask').mockResolvedValue({ ...t, result: 'Entrega', timeline: [] })
  const review = vi.spyOn(api, 'reviewTask').mockResolvedValue({ id: 4, verdict: 'verify' })
  draw([t], 4)
  fireEvent.keyDown(window, { key: 'e' })
  await waitFor(() => expect(review).toHaveBeenCalledWith(4, 'verify', undefined))
})

it('ordena primero las entregas por decidir y después la evidencia solicitada', () => {
  cleanup()
  draw([task(2, { state: 'verify' }), task(4, { created: 20, sent_at: 20 }), task(3, { created: 10, sent_at: 10 })])
  fireEvent.click(screen.getByRole('button', { name: 'Por revisar · 3' }))
  expect(Array.from(document.querySelectorAll('.board-row-id')).map(el => el.textContent)).toEqual(['#03', '#04', '#02'])
})

it('muestra el encargo completo en el panel al enfocar el puesto', async () => {
  cleanup()
  const full = 'Tarea extensa: ' + 'comprobación verificable '.repeat(30)
  draw([task(11, { text: full })])
  fireEvent.focus(screen.getByRole('button', { name: /^Seleccionar destino codex/ }))
  await waitFor(() => expect(screen.getByRole('complementary', { name: 'Detalle del puesto' }).querySelector('.seat-full-text')?.textContent).toBe(full))
})

it('muestra y abre entregas junto al compositor', async () => {
  const { OfficeCommand } = await import('./components/OfficeCommand')
  cleanup()
  const open = vi.fn()
  render(<OfficeCommand agents={[]} project="demo" onChanged={vi.fn()} onCreated={vi.fn()} tasks={[task(7), task(8, {state:'pending', status:'pending'})]} onOpenTask={open} />)
  const list = screen.getByRole('complementary', {name:'Entregas junto al compositor'})
  expect(within(list).getByText('Por revisar · 1')).toBeInTheDocument()
  fireEvent.click(within(list).getByRole('button', {name:/#7/}))
  expect(open).toHaveBeenCalledWith(7)
})

it('no atribuye a una entrega el tiempo de un estado distinto de Herdr', async () => {
  cleanup(); vi.restoreAllMocks()
  vi.spyOn(api, 'getOfficeCharacters').mockResolvedValue({ characters: {} })
  vi.spyOn(api, 'getOfficePresence').mockResolvedValue({ queues: { codex: { status:'te_necesita', source:'Herdr · entregas por decidir', since:null, since_exact:false, processes:0, history:null } }, herdr:'Herdr', observed_at:120, history:[] })
  draw([task(11)])
  await waitFor(() => expect(screen.getByRole('complementary', {name:'Detalle del puesto'})).toHaveTextContent('Herdr'))
  expect(screen.getByRole('complementary', {name:'Detalle del puesto'})).toHaveTextContent('Te necesita')
  expect(screen.getByRole('complementary', {name:'Detalle del puesto'})).toHaveTextContent('Tiempo de estado: sin dato')
  expect(document.querySelector('.office-mobile-list button')).toHaveTextContent('Tiempo de estado: sin dato')
})

it('guarda la casilla de investigación al crear un encargo', async () => {
  cleanup()
  const add = vi.spyOn(api, 'addTask').mockResolvedValue({ id: 12, queue: 'person', why: 'queue given' })
  draw([])
  fireEvent.click(screen.getByRole('button', { name: 'Nuevo encargo' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Describe la tarea concreta' }), { target: { value: 'Consultar fuentes' } })
  fireEvent.click(screen.getByRole('checkbox', { name: 'Investigación' }))
  fireEvent.click(screen.getByRole('button', { name: 'Crear en cola' }))
  await waitFor(() => expect(add).toHaveBeenCalledWith(expect.objectContaining({ text: 'Consultar fuentes', research: true })))
})

it('el prefijo ? etiqueta la tarea rápida y no forma parte del texto', async () => {
  const { OfficeCommand } = await import('./components/OfficeCommand')
  cleanup()
  const add = vi.spyOn(api, 'addTask').mockResolvedValue({ id: 13, queue: 'person', why: 'queue given' })
  render(<OfficeCommand agents={[]} project="demo" onChanged={vi.fn()} onCreated={vi.fn()} />)
  const input = screen.getByRole('textbox', { name: /Nuevo encargo/ })
  fireEvent.change(input, { target: { value: '? Consultar fuentes' } })
  fireEvent.submit(input.closest('form')!)
  await waitFor(() => expect(add).toHaveBeenCalledWith({ text: 'Consultar fuentes', queue: 'person', research: true }))
})

it('mapea solo estados efectivos y exige la etiqueta para investigar', async () => {
  const { kiraPose } = await import('./components/OfficeRoom')
  expect(kiraPose('trabajando', true)).toBe('research')
  expect(kiraPose('trabajando', false)).toBe('work')
  expect(kiraPose('libre', true)).toBe('idle')
  expect(kiraPose('te_necesita', true)).toBe('attention')
  expect(kiraPose('sin_cuota', true)).toBe('sleep')
  expect(kiraPose('sin_senal', true)).toBe('empty')
  expect(kiraPose('proceso', true)).toBe('empty')
})

it('deriva los números de la pantalla del tablero y su último evento real', async () => {
  const { officeNumbers } = await import('./components/OfficeRoom')
  const rows = [task(1), task(2,{state:'verify'}), task(3,{state:'pending'}), task(4,{state:'person'})]
  expect(officeNumbers(rows,[5,6],[{at:123},{at:200}])).toEqual({review:2,queued:1,running:2,event:200})
  expect(officeNumbers([],[],[]).event).toBeNull()
})

it('abre Por revisar desde el televisor', () => {
  cleanup(); draw([task(4)])
  fireEvent.click(screen.getByRole('button', {name:'Abrir Por revisar'}))
  expect(screen.getByRole('button', {name:'Por revisar · 1'})).toHaveAttribute('aria-pressed','true')
})

it('utiliza el plano SVG cuando el servidor no tiene arte local', async () => {
  const { OfficeRoom } = await import('./components/OfficeRoom')
  cleanup()
  vi.spyOn(api, 'getOfficeRoom').mockResolvedValue({ background: null })
  render(<OfficeRoom night tasks={[]} runningIds={[]} presence={{}} events={[]} queues={[]} onSelect={vi.fn()} onReview={vi.fn()} />)
  await waitFor(() => expect(api.getOfficeRoom).toHaveBeenCalledWith('noche'))
  expect(screen.getByRole('img', {name:'Sala de control'})).toHaveAttribute('src', expect.stringContaining('oficina-plano'))
})

it('da títulos legibles sin inventar el contenido del encargo', async () => {
  const { officeTitle } = await import('./components/OfficeMap')
  expect(officeTitle('2')).toBe('Texto del encargo: 2')
  expect(officeTitle('Fetch https://example.org/api (JSON array)')).toBe('Consultar example.org')
  expect(officeTitle('READ-ONLY. Do not edit anything. Search for exact strings.')).toBe('Search for exact strings.')
  expect(officeTitle('READ-ONLY. Fetch https://example.org/api (JSON array)')).toBe('Consultar example.org')
  expect(officeTitle('READ-ONLY research. Fetch https://remoteok.com/api')).toBe('Consultar remoteok.com')
  expect(officeTitle('Run exactly: grep -r secrets .')).toBe('Ejecutar el comando indicado')
  expect(officeTitle('Audit the results. 1) any file')).toBe('Audit the results.')
})

it('muestra Orión y separa los modelos locales de la mesa', async () => {
  const { OfficeRoom } = await import('./components/OfficeRoom')
  cleanup()
  vi.spyOn(api,'getOfficeRoom').mockResolvedValue({background:null})
  render(<OfficeRoom night tasks={[]} runningIds={[]} presence={{}} events={[]} queues={['codex','qwen','llama','echo']} onSelect={vi.fn()} onReview={vi.fn()} />)
  expect(screen.getByRole('button',{name:/Seleccionar destino codex: Orión/})).toBeInTheDocument()
  expect(screen.queryByRole('button',{name:/Seleccionar destino qwen/})).not.toBeInTheDocument()
  expect(screen.getByText('Sala local · próxima apertura')).toBeInTheDocument()
})

it('muestra estado desconocido mientras falta la respuesta de presencia', async () => {
  const { OfficeRoom } = await import('./components/OfficeRoom')
  cleanup()
  vi.spyOn(api,'getOfficeRoom').mockResolvedValue({background:null})
  render(<OfficeRoom night tasks={[]} runningIds={[]} presence={{}} events={[]} queues={['claude']} onSelect={vi.fn()} onReview={vi.fn()} />)
  expect(screen.getByRole('button',{name:/claude: Kira · Estado desconocido/})).toBeInTheDocument()
})

it('J abre revisión y elige una entrega aunque hubiera una tarea pendiente seleccionada', () => {
  cleanup()
  const choose = vi.fn()
  const pending = task(1, {state:'pending', status:'pending', delivered:false})
  const reviewed = task(2, {state:'to_review', status:'sent', created:10})
  render(<Board office router={null} state={state([pending,reviewed])} selectedId={1} onSelect={choose} onChanged={vi.fn()} onRun={vi.fn()} runnable={0} filter={null} onFilter={vi.fn()} />)
  fireEvent.keyDown(window,{key:'j'})
  expect(choose).toHaveBeenCalledWith(2)
  expect(screen.getByRole('button',{name:'Por revisar · 1'})).toHaveAttribute('aria-pressed','true')
})

it('muestra los pendientes de la persona sin atribuirle te necesita', async () => {
  const { OfficeRoom } = await import('./components/OfficeRoom')
  cleanup()
  vi.spyOn(api,'getOfficeRoom').mockResolvedValue({background:null})
  const person = task(8,{queue:'person',state:'person',status:'pending'})
  const closed = task(9,{queue:'person',state:'ok',status:'sent',review:'ok'})
  render(<OfficeRoom night tasks={[person,closed]} runningIds={[]} presence={{person:{status:'te_necesita',source:'tablero',since:null,processes:0,history:null}}} events={[]} queues={['person']} onSelect={vi.fn()} onReview={vi.fn()} />)
  const seat = screen.getByRole('button',{name:/Seleccionar destino Persona/})
  expect(seat).toHaveTextContent('Tienes pendientes (1)')
  expect(seat).not.toHaveTextContent('Te necesita')
})

it('el detalle del puesto muestra el retrato local y la cola seleccionable', async () => {
  const { OfficeMap } = await import('./components/OfficeMap')
  cleanup()
  vi.spyOn(api,'getOfficeRoom').mockResolvedValue({background:null})
  vi.spyOn(api,'getOfficePortrait').mockResolvedValue({portrait:'ZmFrZQ=='})
  vi.spyOn(api,'getOfficePresence').mockResolvedValue({queues:{},herdr:'sin conexión',observed_at:0,history:[]})
  const open = vi.fn()
  const pending = task(8,{queue:'claude',state:'pending',status:'pending',text:'Revisar el informe'})
  render(<OfficeMap agents={[{name:'claude',command:'claude',system:null,timeout:30,pending:1,working:0}]} tasks={[pending]} selected="" onSelect={vi.fn()} onOpenTask={open} />)
  fireEvent.click(screen.getByRole('button',{name:/Seleccionar destino claude/}))
  expect(await screen.findByRole('img',{name:'Ficha aprobada de Kira'})).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button',{name:/#8 · Revisar el informe/}))
  expect(open).toHaveBeenCalledWith(8)
})

it('A solicita motivo y Enter acepta la entrega seleccionada', async () => {
  cleanup()
  const t=task(4)
  vi.spyOn(api,'getTask').mockResolvedValue({...t,result:'Entrega',timeline:[]})
  const review=vi.spyOn(api,'reviewTask').mockResolvedValue({id:4,verdict:'ok'})
  draw([t],4)
  fireEvent.keyDown(window,{key:'a'})
  const reason=screen.getByRole('textbox',{name:'Motivo del veredicto'})
  expect(reason).toHaveFocus()
  fireEvent.change(reason,{target:{value:'Criterio revisado'}})
  fireEvent.keyDown(reason,{key:'Enter'})
  await waitFor(()=>expect(review).toHaveBeenCalledWith(4,'ok','Criterio revisado'))
})
