import * as T from 'three'

/**
 * Panel lines, per-panel tone, contact darkening and a soft edge light on the baked furniture.
 * It works in world space from the normals, so it needs no texture, no UV and no extra draw call.
 * The atlas is also read a little blurred: its noise is bake grain, and the lines bring the sharpness back.
 */
export function addMachineDetail(material: T.MeshBasicMaterial, strength = 1): { setPhase(day: boolean): void } {
  const uniforms = { uDetail: { value: strength }, uRim: { value: new T.Color('#9fc6e8') }, uRimPower: { value: .20 } }
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDetailPos;\nvarying vec3 vDetailNormal;')
      .replace('#include <project_vertex>', `#include <project_vertex>
      vDetailPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
      vDetailNormal = normalize(mat3(modelMatrix) * normal);`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
      varying vec3 vDetailPos;
      varying vec3 vDetailNormal;
      uniform float uDetail;
      uniform vec3 uRim;
      uniform float uRimPower;
      float detailHash(vec2 p) { return fract(sin(dot(p, vec2(41.7, 289.3))) * 43758.5453); }`)
      .replace('#include <map_fragment>', `
      #ifdef USE_MAP
        diffuseColor *= mix(texture2D(map, vMapUv), texture2D(map, vMapUv, 1.6), .6 * uDetail);
      #endif
      {
        vec3 n = normalize(vDetailNormal);
        vec3 an = abs(n);
        vec2 p = an.y > .6 ? vDetailPos.xz : (an.x > an.z ? vDetailPos.zy : vDetailPos.xy);
        vec2 cell = an.y > .6 ? vec2(.52, .52) : vec2(.48, .30);
        vec2 id = floor(p / cell);
        vec2 inCell = abs(p - (id + .5) * cell);
        vec2 toEdge = .5 * cell - inCell;
        float edge = min(toEdge.x, toEdge.y);
        float aa = max(fwidth(edge), .0005);
        float near = (1.0 - smoothstep(.004, .016, aa)) * uDetail;      // far away the lines would only shimmer
        float seam = 1.0 - smoothstep(.0022, .0022 + aa * 1.4, edge);
        float lip = smoothstep(.0022, .0045, edge) * (1.0 - smoothstep(.0055, .0055 + aa * 2.0, edge));
        float bolt = 1.0 - smoothstep(.0045, .0045 + aa * 1.5, length(toEdge - vec2(.026)));
        diffuseColor.rgb *= 1.0 + (detailHash(id) - .5) * .12 * uDetail;
        diffuseColor.rgb *= 1.0 - seam * .58 * near;
        diffuseColor.rgb += lip * .055 * near;
        diffuseColor.rgb *= 1.0 - bolt * .42 * near;
        diffuseColor.rgb *= mix(1.0, mix(.74, 1.0, smoothstep(.0, .55, vDetailPos.y)), uDetail);
        vec3 view = normalize(cameraPosition - vDetailPos);
        float rim = pow(1.0 - clamp(dot(n, view), 0.0, 1.0), 3.2);
        diffuseColor.rgb += uRim * rim * uRimPower * uDetail;
        // White tops keep their form instead of burning flat
        float luma = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722));
        diffuseColor.rgb *= mix(1.0, .80, smoothstep(.62, 1.0, luma) * uDetail);
      }`)
  }
  material.customProgramCacheKey = () => 'caos-machine-detail'
  return {
    setPhase(day) {
      uniforms.uRim.value.set(day ? '#cfe2f2' : '#5fa8d8')
      uniforms.uRimPower.value = day ? .16 : .24
    },
  }
}
