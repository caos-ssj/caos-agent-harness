import { useEffect, useState } from 'react'
import { api, OfficePresenceItem, Task } from '../api'
import officePlan from '../assets/oficina-plano.svg?no-inline'

type State = OfficePresenceItem['status']
type Event = {at:number}
type RoomProps = {night:boolean; tasks:Task[]; runningIds:number[]; presence:Record<string,OfficePresenceItem>; events:Event[]; queues:string[]; cast?:Record<string,string>; onSelect:(queue:string)=>void; onReview:()=>void}
export function kiraPose(state:State, research:boolean) {
 if (state === 'sin_senal' || state === 'indeterminado' || state === 'proceso') return 'empty'
 if (state === 'sin_cuota') return 'sleep'
 if (state === 'te_necesita') return 'attention'
 if (state === 'trabajando') return research ? 'research' : 'work'
 return 'idle'
}
export function officeNumbers(tasks:Task[], runningIds:number[], events:Event[]) {
 return {review:tasks.filter(t=>t.state==='to_review'||t.state==='verify').length,queued:tasks.filter(t=>t.state==='pending').length,running:runningIds.length,event:events.length?Math.max(...events.map(e=>e.at)):null}
}
const timeCO = (value:number) => new Intl.DateTimeFormat('en-GB',{timeZone:'America/Bogota',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(value))
const glyph:Record<string,string[]> = {'0':['111','101','101','101','111'],'1':['010','110','010','010','111'],'2':['111','001','111','100','111'],'3':['111','001','111','001','111'],'4':['101','101','111','001','001'],'5':['111','100','111','001','111'],'6':['111','100','111','101','111'],'7':['111','001','010','010','010'],'8':['111','101','111','101','111'],'9':['111','101','111','001','111'],':':['0','1','0','1','0'],'-':['000','000','111','000','000']}
function Digits({value,x,y}:{value:string;x:number;y:number}) {
 let offset=0
 return <g fill="#e5f4f6">{[...value].map((ch,i)=>{const grid=glyph[ch]||glyph['-'];const at=offset;offset+=grid[0].length+1;return <g key={i}>{grid.map((row,yy)=>[...row].map((bit,xx)=>bit==='1'?<rect key={`${yy}-${xx}`} x={x+at+xx} y={y+yy} width="1" height="1"/>:null))}</g>})}</g>
}
const seats:Record<string,[number,number]> = {claude:[28,52],opencode:[35,47],pickle:[42,42],agy:[49,37],haiku:[56,32],person:[76,54],codex:[66,46]}
const names:Record<string,string> = {claude:'Kira',opencode:'Nova',pickle:'Lía',agy:'Teo',haiku:'Max',person:'Tú',codex:'Orión',qwen:'Qwen',llama:'Llama',echo:'Echo'}
const descriptions:Record<string,string> = {libre:'Libre',trabajando:'Trabajando',te_necesita:'Te necesita',sin_cuota:'Sin cuota',sin_senal:'Sin señal',proceso:'Proceso detectado; estado sin confirmar',indeterminado:'Estado desconocido'}
/** The packaged SVG is the fallback when local artwork is unavailable. */
export function OfficeRoom({night,tasks,runningIds,presence,events,queues,cast={},onSelect,onReview}:RoomProps) {
 const [background,setBackground]=useState<string|null>(null),[now,setNow]=useState(Date.now())
 useEffect(()=>{let live=true;setBackground(null);api.getOfficeRoom(night?'noche':'dia').then(r=>{if(live)setBackground(r.background)}).catch(()=>{if(live)setBackground(null)});return()=>{live=false}},[night])
 useEffect(()=>{const id=window.setInterval(()=>setNow(Date.now()),1000);return()=>window.clearInterval(id)},[])
 const counts=officeNumbers(tasks,runningIds,events)
 return <div className="room-viewport"><div className="room-illustration">
   <img className="room-background" src={background?`data:image/png;base64,${background}`:officePlan} alt="Sala de control" />
   <button type="button" className="room-tv" aria-label="Abrir Por revisar" title={`Por decidir: ${counts.review}; en cola: ${counts.queued}; en ejecución: ${counts.running}; último evento: ${counts.event==null?'sin dato':timeCO(counts.event*1000)}`} onClick={onReview}>
    <svg viewBox="0 0 64 28" preserveAspectRatio="none" aria-hidden="true" shapeRendering="crispEdges"><rect width="64" height="28" fill="#151d27" fillOpacity=".88"/><text x="3" y="5">DECIDIR</text><text x="24" y="5">COLA</text><text x="43" y="5">EJEC</text><Digits value={String(counts.review)} x={5} y={8}/><Digits value={String(counts.queued)} x={26} y={8}/><Digits value={String(counts.running)} x={45} y={8}/><text x="3" y="23">ÚLTIMO</text><Digits value={counts.event===null?'--:--':timeCO(counts.event*1000)} x={34} y={19}/></svg>
   </button>
   <span className="room-clock" aria-label={`Hora de Colombia ${timeCO(now)}`}><svg viewBox="0 0 24 7" aria-hidden="true" shapeRendering="crispEdges"><rect width="24" height="7" fill="#1b2733" fillOpacity=".86"/><Digits value={timeCO(now)} x={1} y={1}/></svg></span>
   <span className="room-local-placeholder" title="Qwen, Llama y Echo viven en la futura sala local">Sala local · próxima apertura</span>
   {queues.map(q=>{const pos=seats[q];if(!pos)return null;const state=presence[q]?.status||'indeterminado';const stateText=q==='person'?`Tienes pendientes (${tasks.filter(t=>t.queue==='person'&&(t.state==='person'||t.state==='to_review'||t.state==='verify')).length})`:descriptions[state];return <button key={q} type="button" data-office-queue={q} className={`room-seat state-${state}`} style={{left:`${pos[0]}%`,top:`${pos[1]}%`}} aria-label={`Seleccionar destino ${q==='person'?'Persona':q}: ${cast[q]||names[q]||q} · ${stateText}`} title={`${cast[q]||names[q]||q}: ${stateText}`} onClick={()=>onSelect(q)}><span className="room-seat-name">{cast[q]||names[q]||q}</span><span className="room-seat-status">{stateText}</span></button>})}
 </div></div>
}
