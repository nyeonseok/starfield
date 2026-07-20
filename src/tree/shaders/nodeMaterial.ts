/** Shared vertex shader for both the star (root, plain Mesh) and the planet
 * spheres (decision/task/issue, InstancedMesh). `USE_INSTANCING` is defined
 * automatically by three.js only when attached to an InstancedMesh, so the
 * same source works for both without a branch at the call site. */
export const nodeVertexShader = /* glsl */ `
  varying vec3 vLocalPos;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;

  void main() {
    vLocalPos = position;

    #ifdef USE_INSTANCING
      vec4 worldPos = instanceMatrix * vec4(position, 1.0);
      vec3 worldNormal = normalize(mat3(instanceMatrix) * normal);
    #else
      vec4 worldPos = vec4(position, 1.0);
      vec3 worldNormal = normalize(normal);
    #endif

    vWorldNormal = worldNormal;
    vWorldPos = worldPos.xyz;

    vec4 mvPosition = modelViewMatrix * worldPos;
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const noiseFn = /* glsl */ `
  float hash(vec3 p) {
    return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453);
  }

  float noise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = hash(i);
    float n100 = hash(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash(i + vec3(1.0, 1.0, 1.0));
    return mix(
      mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
      mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
      f.z
    );
  }
`;

/** Two-tone banded surface + a fresnel atmosphere rim — reads as a small glowing planet. */
export const planetFragmentShader = /* glsl */ `
  uniform vec3 uBaseColor;
  uniform vec3 uBandColor;
  uniform vec3 uGlowColor;
  uniform float uTime;

  varying vec3 vLocalPos;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;

  ${noiseFn}

  void main() {
    vec3 normal = normalize(vWorldNormal);
    vec3 viewDir = normalize(cameraPosition - vWorldPos);

    vec3 spinPos = vLocalPos;
    float angle = uTime * 0.15;
    spinPos.xz = mat2(cos(angle), -sin(angle), sin(angle), cos(angle)) * spinPos.xz;

    float bandNoise = noise(spinPos * 2.5);
    float bands = sin(spinPos.y * 4.0 + bandNoise * 2.2) * 0.5 + 0.5;
    vec3 surfaceColor = mix(uBaseColor, uBandColor, bands * 0.5 + bandNoise * 0.15);

    float fresnel = pow(1.0 - max(dot(normal, viewDir), 0.0), 2.5);
    vec3 color = surfaceColor + uGlowColor * fresnel * 1.3;

    gl_FragColor = vec4(color, 1.0);
  }
`;

/** Bright flickering core + a wide corona — reads as a small star/sun. */
export const starFragmentShader = /* glsl */ `
  uniform vec3 uBaseColor;
  uniform vec3 uBandColor;
  uniform vec3 uGlowColor;
  uniform float uTime;

  varying vec3 vLocalPos;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;

  ${noiseFn}

  void main() {
    vec3 normal = normalize(vWorldNormal);
    vec3 viewDir = normalize(cameraPosition - vWorldPos);

    float flicker = noise(vLocalPos * 3.0 + vec3(0.0, 0.0, uTime * 0.7));
    float surfaceGlow = 0.8 + 0.45 * flicker;
    vec3 core = mix(uBaseColor, uBandColor, flicker * 0.4) * surfaceGlow;

    float fresnel = pow(1.0 - max(dot(normal, viewDir), 0.0), 1.8);
    vec3 color = core + uGlowColor * fresnel * 2.1;

    gl_FragColor = vec4(color, 1.0);
  }
`;
