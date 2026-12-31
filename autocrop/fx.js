'use strict';
// Klassische Bildfilter auf der Grafikkarte: Rauschminderung (bilateral), Schärfe, Kontrast, Aufhellen.
// Rechnet nur aus benachbarten Pixeln, erfindet keine Details.
class Fx {
  constructor() {
    this.canvas = document.createElement('canvas');
    const g = this.g = this.canvas.getContext('webgl2', { premultipliedAlpha: false, antialias: false, preserveDrawingBuffer: true });
    if (!g) throw new Error('Die Bildverbesserung braucht WebGL 2, das dieser Browser hier nicht anbietet.');
    const sh = (type, src) => { const s = g.createShader(type); g.shaderSource(s, src); g.compileShader(s); if (!g.getShaderParameter(s, g.COMPILE_STATUS) && !g.isContextLost()) throw new Error(g.getShaderInfoLog(s)); return s; };
    const p = this.p = g.createProgram();
    g.attachShader(p, sh(g.VERTEX_SHADER, `#version 300 es
      void main(){ vec2 v = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.); gl_Position = vec4(v, 0, 1); }`));
    g.attachShader(p, sh(g.FRAGMENT_SHADER, `#version 300 es
      precision highp float;
      uniform sampler2D t; uniform float den, sharp, con, bright; out vec4 o;
      const vec3 L = vec3(.299, .587, .114);
      void main(){
        ivec2 m = textureSize(t, 0) - 1, p = ivec2(gl_FragCoord.xy);
        vec4 c = texelFetch(t, p, 0);
        vec3 a = vec3(0), b = vec3(0); float wa = 0., wb = 0., s = .02 + den * .16;
        for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) {
          vec3 n = texelFetch(t, clamp(p + ivec2(x, y), ivec2(0), m), 0).rgb;
          float r = float(x*x + y*y), d = dot(n - c.rgb, L);
          float w = exp(-r / 8. - d*d / (2.*s*s)), v = exp(-r / 4.5);
          a += n*w; wa += w; b += n*v; wb += v;
        }
        vec3 e = mix(c.rgb, a / wa, min(1., den * 1.5));
        e = clamp(e + sharp * 1.5 * (e - b / wb), 0., 1.);
        e = pow(e, vec3(1. / (1. + bright)));
        e = mix(e, e*e*(3. - 2.*e), con);
        o = vec4(e, c.a);
      }`));
    g.linkProgram(p); g.useProgram(p);
    this.u = Object.fromEntries(['den', 'sharp', 'con', 'bright'].map(k => [k, g.getUniformLocation(p, k)]));
    g.bindTexture(g.TEXTURE_2D, g.createTexture());
    for (const k of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_2D, k, g.NEAREST);
    for (const k of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T]) g.texParameteri(g.TEXTURE_2D, k, g.CLAMP_TO_EDGE);
    g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, true);
    this.max = Math.min(g.getParameter(g.MAX_TEXTURE_SIZE), ...g.getParameter(g.MAX_VIEWPORT_DIMS));
  }
  render(src, w, h, s) {
    const g = this.g, c = this.canvas;
    if (w > this.max || h > this.max) throw new Error('Das Bild ist für die Bildverbesserung zu groß.');
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    g.viewport(0, 0, w, h);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, src);
    for (const k in this.u) g.uniform1f(this.u[k], s[k]);
    g.drawArrays(g.TRIANGLES, 0, 3);
    // Sonst käme bei einem Grafikfehler unbemerkt ein leeres Bild heraus.
    if (g.isContextLost() || g.drawingBufferWidth !== w || g.drawingBufferHeight !== h) throw new Error('Die Grafikkarte hat die Bildverbesserung abgebrochen. Bitte Seite neu laden.');
    return c;
  }
  free() { this.g.getExtension('WEBGL_lose_context')?.loseContext(); }
}
