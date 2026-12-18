/**
 * Combined Lightweight Tactical Post-Processing Shader (Stage A)
 * Performs filmic color grading, subtle vignette, subtle film grain,
 * impact chromatic aberration, and radial dash/slide motion blur in a single pass.
 */
export const TacticalPostFXShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uChromaticAberration: { value: 0 }, // 0..1 on heavy/unblockable hits
    uMotionBlur: { value: 0 }, // 0..1 on dash/slide/air-dash
    uVignetteDarkness: { value: 0.48 },
    uFilmGrain: { value: 0.018 },
    uWarmth: { value: 1.04 },
    uContrast: { value: 1.08 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uChromaticAberration;
    uniform float uMotionBlur;
    uniform float uVignetteDarkness;
    uniform float uFilmGrain;
    uniform float uWarmth;
    uniform float uContrast;
    varying vec2 vUv;

    float rand(vec2 co) {
      return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec2 center = vec2(0.5, 0.5);
      vec2 dir = vUv - center;
      float dist = length(dir);

      vec3 col;
      // Radial motion blur on dashes + edge chromatic aberration on heavy impacts
      float ca = uChromaticAberration * 0.0085 * smoothstep(0.08, 0.72, dist);
      if (uMotionBlur > 0.01) {
        vec3 acc = vec3(0.0);
        float mb = uMotionBlur * 0.022 * smoothstep(0.12, 0.75, dist);
        for (int i = 0; i < 5; i++) {
          float fi = float(i) * 0.25;
          vec2 off = dir * mb * fi;
          float r = texture2D(tDiffuse, vUv - off + dir * ca).r;
          float g = texture2D(tDiffuse, vUv - off).g;
          float b = texture2D(tDiffuse, vUv - off - dir * ca).b;
          acc += vec3(r, g, b);
        }
        col = acc * 0.2;
      } else if (ca > 0.0001) {
        col.r = texture2D(tDiffuse, vUv + dir * ca).r;
        col.g = texture2D(tDiffuse, vUv).g;
        col.b = texture2D(tDiffuse, vUv - dir * ca).b;
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }

      // Filmic S-curve contrast, subtle vibrance & warm/cool split LUT
      col = (col - 0.5) * uContrast + 0.5;
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float sat = max(col.r, max(col.g, col.b)) - min(col.r, min(col.g, col.b));
      col = mix(vec3(lum), col, 1.0 + (1.0 - clamp(sat, 0.0, 1.0)) * 0.14);
      col.r *= uWarmth;
      col.b *= (2.0 - uWarmth);

      // Subtle cinematic vignette
      float vig = smoothstep(0.42, 0.98, dist);
      col *= 1.0 - vig * uVignetteDarkness * 0.36;

      // Subtle organic film grain
      float grain = (rand(vUv + fract(uTime * 0.37)) - 0.5) * uFilmGrain;
      col += grain;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};
