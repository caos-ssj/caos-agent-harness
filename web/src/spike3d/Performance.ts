export type PilotCost = {
  id: string
  label: string
  calls: number
  triangles: number
  textureBytes: number
}

export type FramePerformance = {
  intervalP50: number
  intervalP95: number
  cpuP50: number
  cpuP95: number
  gpuP50: number | null
  gpuP95: number | null
  frames: number
  fps: number
  calls: number
  shadowCalls: number
  triangles: number
  pixelRatio: number
  software: boolean
  pilot?: PilotCost[]
}

function percentile(sorted: number[], fraction: number) {
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)]
}

/** A rolling HUD window. CPU time ends after WebGL submission, before presentation. */
export function measureFrames() {
  const intervals: number[] = [], cpu: number[] = [], gpu: number[] = []
  return {
    add(interval: number, elapsed: number) {
      if (interval > 0) {
        intervals.push(interval)
        cpu.push(elapsed)
      }
    },
    addGpu(milliseconds: number) {
      if (Number.isFinite(milliseconds) && milliseconds > 0) gpu.push(milliseconds)
    },
    reset() { intervals.length = cpu.length = gpu.length = 0 },
    summarize() {
      if (!intervals.length) return null
      const sortedIntervals = intervals.slice().sort((a, b) => a - b)
      const sortedCpu = cpu.slice().sort((a, b) => a - b)
      const sortedGpu = gpu.slice().sort((a,b) => a-b)
      const summary = {
        intervalP50: percentile(sortedIntervals, .5),
        intervalP95: percentile(sortedIntervals, .95),
        cpuP50: percentile(sortedCpu, .5),
        cpuP95: percentile(sortedCpu, .95),
        gpuP50: sortedGpu.length ? percentile(sortedGpu,.5) : null,
        gpuP95: sortedGpu.length ? percentile(sortedGpu,.95) : null,
        frames: intervals.length,
      }
      intervals.length = cpu.length = gpu.length = 0
      return summary
    },
  }
}

/** Timer queries resolve asynchronously. Disjoint GPU timings are discarded. */
export function measureGpu(gl: WebGL2RenderingContext, record: (milliseconds: number) => void) {
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as
    { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null
  if (!ext) return null
  const pending: WebGLQuery[] = []
  let active: WebGLQuery | null = null
  return {
    begin() {
      const head = pending[0]
      if (head && gl.getQueryParameter(head, gl.QUERY_RESULT_AVAILABLE)) {
        pending.shift()
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) record(gl.getQueryParameter(head, gl.QUERY_RESULT) / 1e6)
        gl.deleteQuery(head)
      }
      if (pending.length >= 4) return
      active = gl.createQuery()
      if (active) gl.beginQuery(ext.TIME_ELAPSED_EXT, active)
    },
    end() {
      if (!active) return
      gl.endQuery(ext.TIME_ELAPSED_EXT)
      pending.push(active)
      active = null
    },
    reset() {
      for (const query of pending) gl.deleteQuery(query)
      pending.length = 0
    },
  }
}
