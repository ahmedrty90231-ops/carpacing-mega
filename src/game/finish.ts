/** Paint finishes (gloss, metallic, matte, chameleon, pearl) on top of PBR body materials. */
import * as THREE from "three";

export interface FinishUniform {
  /** x = hue travel with the view angle, y = metal flake, z = pearl sheen */
  value: THREE.Vector3;
}

const PRESETS: { metalness: number; roughness: number; clearcoat: number; coatRough: number; env: number; fx: [number, number, number] }[] = [
  { metalness: 0.2, roughness: 0.22, clearcoat: 1, coatRough: 0.02, env: 1.1, fx: [0, 0, 0] }, // gloss
  { metalness: 0.75, roughness: 0.36, clearcoat: 1, coatRough: 0.03, env: 1.15, fx: [0, 1, 0] }, // metallic
  { metalness: 0.35, roughness: 0.72, clearcoat: 0, coatRough: 0.5, env: 0.7, fx: [0, 0, 0] }, // matte
  { metalness: 0.8, roughness: 0.26, clearcoat: 1, coatRough: 0.02, env: 1.3, fx: [0.55, 0.5, 0] }, // chameleon
  { metalness: 0.45, roughness: 0.28, clearcoat: 1, coatRough: 0.03, env: 1.15, fx: [0.07, 0.4, 1] }, // pearl
];

export function applyFinish(mat: THREE.MeshPhysicalMaterial, fx: FinishUniform, index: number) {
  const p = PRESETS[index] ?? PRESETS[1];
  // switching clearcoat on or off needs another shader program
  const recompile = mat.clearcoat > 0 !== p.clearcoat > 0;
  mat.metalness = p.metalness;
  mat.roughness = p.roughness;
  mat.clearcoat = p.clearcoat;
  mat.clearcoatRoughness = p.coatRough;
  mat.envMapIntensity = p.env;
  fx.value.set(...p.fx);
  if (recompile) mat.needsUpdate = true;
}

/** Adds the view dependent effects to a fragment shader that already is MeshPhysicalMaterial. */
export function injectFinish(shader: THREE.WebGLProgramParametersWithUniforms, fx: FinishUniform) {
  shader.uniforms.uFinish = fx;
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vFlakePos;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFlakePos = position;");
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      `#include <common>
uniform vec3 uFinish;
varying vec3 vFlakePos;
vec3 hueTurn(vec3 c, float a) {
  const vec3 k = vec3(0.57735);
  return c * cos(a) + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - cos(a));
}`,
    )
    .replace(
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>
{
  float facing = clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0);
  if (uFinish.x > 0.0) {
    // grey paint gets a little colour first, otherwise there is no hue to turn
    float sat = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
    vec3 base = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.55, 0.75, 1.5) + vec3(0.02, 0.0, 0.08), uFinish.x * (1.0 - smoothstep(0.02, 0.2, sat)));
    diffuseColor.rgb = max(hueTurn(base, uFinish.x * (1.0 - facing) * 7.5), 0.0);
  }
  if (uFinish.y > 0.0) {
    // metal flakes, faded out with distance so that they do not shimmer
    float n = fract(sin(dot(floor(vFlakePos * 420.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    float near = 1.0 - smoothstep(2.0, 6.0, length(vViewPosition));
    diffuseColor.rgb *= 1.0 + (n - 0.5) * 0.55 * uFinish.y * near;
  }
  if (uFinish.z > 0.0) {
    float rim = pow(1.0 - facing, 1.6);
    vec3 sheen = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + facing * 1.4));
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(1.0), sheen, 0.45), rim * 0.5 * uFinish.z);
  }
}`,
    );
}
