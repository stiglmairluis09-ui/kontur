/**
 * The three rings. One WebGL2 canvas draws them side by side, standing in a field of contour lines.
 * Opening a ring brings it to the middle and lets the other two go.
 *
 * Every visible property is driven by data:
 *   sleep ring     veil whose width follows last night's sleep stages
 *   recovery ring  braid whose spread follows HRV, pulsing at resting heart rate
 *   strain ring    one ray per few minutes of the day, length = heart-rate reserve used; past 100% it runs on over its own beginning; the lime bracket is the target
 *   field          your body right now: a wave with every heartbeat, wide and even at rest, tight and uneven under stress, dim after a poor night
 */
export type RingKey = 'sleep' | 'recovery' | 'strain'
export const RINGS: RingKey[] = ['sleep', 'recovery', 'strain']
export interface Box { x: number; y: number; w: number; h: number }
export interface Vitals {
  scores: (number | null)[]
  level: 'good' | 'fair' | 'low'
  stress: number | null; hr: number | null; rhr: number | null; rr: number | null; hrvLevel: number
  /** Target strain, 1 is a full ring */
  fit: [number, number] | null
  /** Sleep depth over the night and effort over the day, 0–1, resampled to 256 */
  night: Float32Array; day: Float32Array
}

const SEG = 180, FIL = 18, RAYS = 200
const COL = [[0.62, 0.5, 1], [0.76, 1, 0.22], [0.2, 0.52, 1]]
/** Recovery changes its colour with its level */
const LEVEL = { good: [0.76, 1, 0.22], fair: [1, 0.76, 0.28], low: [1, 0.46, 0.28] }

const RING_VS = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uTime,uW,uGlow,uHrv,uBeatT,uDpr,uMain,uFine; uniform vec3 uRing[3],uC[3]; uniform float uS[3],uA[3],uPop[3]; uniform vec2 uFit; uniform vec4 uUnder[3];
uniform sampler2D uData;
out vec4 vCol; out float vE;
const float TAU=6.2831853;
float data(int r,float t){return texture(uData,vec2(clamp(t,.002,.998),(float(r)+.5)/3.)).r;}
vec2 on(int r,float t,float rad){float th=t*TAU;return uRing[r].xy+vec2(sin(th),cos(th))*uRing[r].z*(1.+rad);}
vec2 at(int r,float t,float f,float d){
  float th=t*TAU,rad=0.;
  if(r==0) rad=-.205*d*(1.-f)+.020*sin(th*5.-uTime*.45+f*5.)*(.25+d)*(1.-f*.5);
  else{float str=floor(f*3.),in3=fract(f*3.),am=.050+.070*uHrv,ph=th*9.+str*2.0944-uTime*.55; rad=am*cos(ph)+(in3-.5)*.042;}
  return on(r,t,rad);
}
void main(){
  int per=${SEG * (FIL + 1) + RAYS}; int r=gl_InstanceID/per; int k=gl_InstanceID-r*per;
  float S=uS[r],al=0.,w=uW,tt=0.; vec2 P=vec2(0),Q=vec2(0); vec3 col=uC[r];
  if(k<${SEG}){ // the part that is still open
    float t0=float(k)/${SEG}.,t1=float(k+1)/${SEG}.; P=on(r,t0,0.); Q=on(r,t1,0.);
    al=t0<S-.004?0.:.42; col=mix(col,vec3(.6,.65,.85),.45);
    if(r==2&&uFit.y>0.&&((t0>=uFit.x&&t0<uFit.y)||t0<uFit.y-1.)){P=on(r,t0,-.075);Q=on(r,t1,-.075);al=1.;col=vec3(.77,1.,.24);w*=2.1;}
    if(uGlow>.5) al=0.;
  } else if(k<${SEG * (FIL + 1)}){
    int f=(k-${SEG})/${SEG}, j=(k-${SEG})-f*${SEG}; float ff=float(f)/${FIL - 1}.;
    float u0=float(j)/${SEG}.,u1=float(j+1)/${SEG}.; tt=u0; float t0=u0*S,t1=u1*S;
    if(r==2){ if(f<4){float o=-float(f)*.030; P=on(r,t0,o); Q=on(r,t1,o); al=f==0?1.:.78-.20*float(f); if(f==0) w*=uMain;} }
    else { P=at(r,t0,ff,data(r,u0)); Q=at(r,t1,ff,data(r,u1));
      if(r==0){ float d=data(0,u0); al=(.22+.34*d)*uFine; if(f==${FIL - 1}){al=1.;w*=uMain;} al*=.85+.3*sin(u0*18.-uTime*.7+ff*2.); }
      else { al=.42+.22*sin(ff*37.); float q=fract(u0*1.6-uBeatT*.5); al*=.85+1.5*exp(-pow((q-.5)/.09,2.)); } }
    if(uGlow>.5){ bool keep=(r==2)?(f==0):(f==0||f==9||f==${FIL - 1}); al=keep?.15*uFine:0.; if(r==1) al*=.5; }
    al*=smoothstep(0.,.02,u0)*.6+.4;
  } else {
    int j=k-${SEG * (FIL + 1)}; float u=(float(j)+.5)/${RAYS}.; tt=u;
    if(r==2&&uGlow<.5){float d=data(2,u); float l=.018+.235*d*(.94+.06*sin(uTime*6.+float(j)*1.9));
      P=on(2,u*S,.030); Q=on(2,u*S,.030+l); al=.40+.60*d; col=mix(col,vec3(.62,.86,1.),d*.55); w=min(w*1.25,S*TAU*uRing[2].z/${RAYS}.*.34);}
  }
  // the head of the arc
  float head=exp(-pow((tt-1.)/.018,2.)); if(k>=${SEG}){col=mix(col,vec3(1.),head*.75); al*=1.+head;}
  // where rings cross, one of them passes underneath
  vec2 m=(P+Q)*.5; for(int i=0;i<3;i++) if(int(uUnder[i].z)==r) al*=mix(1.,smoothstep(.55,1.15,distance(m,uUnder[i].xy)/(uRing[r].z*.17)),uUnder[i].w);
  al*=uA[r]; if(k>=${SEG}) al*=smoothstep(.004,.03,S); col*=1.+uPop[r]*.8;
  if(uGlow>.5) w=uGlow;
  if(al<.004){gl_Position=vec4(2,2,0,1);vCol=vec4(0);vE=0.;return;}
  vCol=vec4(col,al); vec2 q=vec2(gl_VertexID&1,(gl_VertexID>>1)&1),d=Q-P; float l=max(length(d),1e-4); d/=l; float cap=uGlow>.5?0.:min(w*.35,l*.05);
  vec2 p=mix(P-d*cap,Q+d*cap,q.x)+vec2(-d.y,d.x)*(q.y*2.-1.)*w; gl_Position=vec4(p/uRes*2.-1.,0,1); vE=q.y*2.-1.;
}`
const RING_FS = `#version 300 es
precision mediump float; in vec4 vCol; in float vE; uniform float uSoft; out vec4 o;
void main(){float e=abs(vE); float a=uSoft>.5?exp(-e*e*4.5)-.011:1.-smoothstep(.35,1.,e); a=max(a,0.)*vCol.a; o=vec4(vCol.rgb*a,a*.55);}`

const FIELD_VS = `#version 300 es
void main(){gl_Position=vec4(vec2((gl_VertexID<<1)&2,gl_VertexID&2)*2.-1.,0,1);}`
/** Height lines around the rings. The rings are the summits, stress roughens the ground between them. */
const FIELD_FS = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uTime,uDpr,uStress,uVital,uRest,uBeat,uBreath,uFade,uScan; uniform vec3 uRing[3],uC[3]; uniform float uA[3];
out vec4 o;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y)*2.-1.;}
void main(){
  vec2 p=gl_FragCoord.xy; float R=max(uRing[0].z,max(uRing[1].z,uRing[2].z)); float s=0.; vec3 tint=vec3(0); float tw=1e-4,inside=1.;
  for(int i=0;i<3;i++){float d=distance(p,uRing[i].xy)/R-uRing[i].z/R; float g=exp(-5.*d)*uA[i]; s+=g; float q=exp(-3.*abs(d))*uA[i]; tint+=uC[i]*q; tw+=q; inside*=mix(1.,smoothstep(-.02,.10,d),uA[i]);}
  float sd=-log(max(s,1e-6))/5.; tint/=tw;
  vec2 q=p/(R*1.5); float slow=noise(q*1.1+vec2(uTime*.030,-uTime*.021))+.5*noise(q*2.3-vec2(uTime*.041,uTime*.017));
  float rough=uStress*uStress; float fast=noise(q*5.+uTime*.55)+.6*noise(q*11.-uTime*.9);
  float h=sd*(1.+.035*uBreath)+slow*.085*smoothstep(0.,.7,sd)+fast*.075*rough*smoothstep(-.05,.3,sd);
  float n=mix(5.4,8.2,uStress), v=h*n-uTime*.05; float e=abs(fract(v-.5)-.5)/max(fwidth(v),1e-4); float line=1.-smoothstep(uDpr*.28,uDpr*.62+.35,e);
  float wave=exp(-pow((sd-(1.-uBeat)*1.15)/.10,2.))*uBeat;
  float scan=exp(-pow((p.y/uRes.y-uScan)/.03,2.));
  vec3 col=mix(vec3(.55,.60,.80),tint,.55*uRest+.2); col=mix(col,vec3(1.,.46,.27),rough*.9*(.75+.25*slow));
  float fall=exp(-sd*1.55); vec2 ed=smoothstep(vec2(0),vec2(R*.45),p)*smoothstep(vec2(0),vec2(R*.45),uRes-p);
  float a=line*inside*fall*ed.y*mix(.55,1.,ed.x)*(.17+.13*uVital+.16*rough+wave*.55+scan*.6)*mix(.6,1.,uRest)*uFade;
  o=vec4(col*a*(1.+scan),a*.5);
}`

const ease = (a: number, b: number, dt: number, k: number) => a + (b - a) * (1 - Math.exp(-dt * k))
const smooth = (x: number) => { x = Math.min(1, Math.max(0, x)); return x * x * x * (x * (x * 6 - 15) + 10) }

export interface Circle { x: number; y: number; r: number }
/** Pure layout, shared by the canvas and the labels that sit on it: three rings side by side, or one in the middle. */
export function place(b: Box): { rings: Circle[]; focus: Circle } {
  const w = Math.min(b.w, 600), gap = w * 0.055, r = Math.min((w - 40 - 2 * gap) / 6, b.h / 2 - 8), cx = b.x + b.w / 2, y = b.y + b.h / 2
  return { rings: [-1, 0, 1].map(i => ({ x: cx + i * (2 * r + gap), y, r })), focus: { x: cx, y, r: Math.min(b.w * 0.34, b.h * 0.4) } }
}

export class Engine {
  private gl: WebGL2RenderingContext; private ringP: WebGLProgram; private fieldP: WebGLProgram
  private u = new Map<string, WebGLUniformLocation | null>(); private tex: WebGLTexture
  private raf = 0; private last = 0; private time = 0; private dpr = 1; private w = 0; private h = 0
  private col = COL.map(c => [...c]); private score = [0, 0, 0]; private target = [0, 0, 0]; private has = [0, 0, 0]; private pop = [0, 0, 0]; private fit: [number, number] = [0, 0]
  private live = { vital: 0.5, stress: 0, rest: 0.7, hrv: 0.5 }; private goal = { ...this.live }
  private hr = 60; private rhr = 55; private rr = 14; private beat = 0; private breath = 0; private beatT = 0; private restT = 0
  private data = new Uint8Array(256 * 3); private dataGoal = new Float32Array(256 * 3); private dataNow = new Float32Array(256 * 3)
  private box: Box = { x: 0, y: 0, w: 390, h: 360 }; private from: Box = this.box; private to: Box = this.box; private move = 1
  private focus = [0, 0, 0]; private focusTo: number | null = null; private fade = 0; private visible = false
  private level = LEVEL.good; private scan = -1; still = false; private hidden = false; private dirty = 2

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'default' })
    if (!gl) throw new Error('webgl2')
    this.gl = gl
    const make = (vs: string, fs: string) => {
      const p = gl.createProgram()!
      for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
        const sh = gl.createShader(t)!; gl.shaderSource(sh, s); gl.compileShader(sh)
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) ?? 'shader')
        gl.attachShader(p, sh)
      }
      gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link')
      return p
    }
    this.ringP = make(RING_VS, RING_FS); this.fieldP = make(FIELD_VS, FIELD_FS)
    gl.bindVertexArray(gl.createVertexArray())
    this.tex = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v)
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  }

  resize(w: number, h: number) { this.dpr = Math.min(window.devicePixelRatio || 1, this.cap); this.w = w; this.h = h; this.canvas.width = Math.round(w * this.dpr); this.canvas.height = Math.round(h * this.dpr); this.wake() }

  setVitals(v: Vitals) {
    const n = (x: number | null, d: number) => (x === null ? d : x / 100)
    v.scores.forEach((s, i) => { const t = n(s, 0); if (Math.abs(t - this.target[i]) > 0.004 && this.target[i]) this.pop[i] = 1; this.target[i] = t; this.has[i] = s === null ? 0 : 1 })
    this.goal = { vital: n(v.scores[1], 0.35), stress: n(v.stress, 0.1), rest: v.scores[0] === null ? 0.35 : Math.min(1, Math.max(0, (v.scores[0] - 35) / 45)), hrv: v.hrvLevel }
    this.level = LEVEL[v.level]; this.fit = v.fit ?? [0, 0]; this.hr = v.hr ?? 0; this.rhr = v.rhr ?? 0; this.rr = v.rr ?? 14
    this.dataGoal.set(v.night, 0); this.dataGoal.set(v.day, 512)
    this.wake()
  }
  /** Starts with the finished picture instead of drawing it up, for the moment the canvas takes over from the plain rings */
  settle() { this.score = [...this.target]; this.live = { ...this.goal }; this.col[1] = [...this.level]; this.dataNow.set(this.dataGoal); this.data = Uint8Array.from(this.dataNow, v => v * 255); this.wake() }
  setView(box: Box | null, focus: RingKey | null) {
    const f = focus ? RINGS.indexOf(focus) : null
    if (box) {
      if (!this.visible || this.still) { this.box = this.from = this.to = box; this.move = 1; if (!this.visible) this.focus = [0, 1, 2].map(i => (i === f ? 1 : 0)) }
      else if (JSON.stringify(box) !== JSON.stringify(this.to)) { const jump = f === this.focusTo; this.from = this.box; this.to = box; this.move = jump ? 1 : 0 }
    }
    this.focusTo = f; this.visible = !!box; this.wake()
  }
  pulse(i: number) { this.pop[i] = 1; this.wake() }
  sweep() { if (!this.still) this.scan = -0.05; this.wake() }
  setHidden(h: boolean) { this.hidden = h; if (!h) this.wake() }
  wake() { this.dirty = 2; if (!this.raf && !this.hidden) { this.last = 0; this.raf = requestAnimationFrame(this.frame) } }
  destroy() { cancelAnimationFrame(this.raf); this.raf = -1; this.hidden = true; this.gl.getExtension('WEBGL_lose_context')?.loseContext() }

  private slow = 0; private cap = 2.5
  private frame = (now: number) => {
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0.016; this.last = now
    // Slower phones get fewer pixels instead of fewer frames
    this.slow = this.slow * 0.97 + dt * 0.03
    if (this.slow > 0.03 && this.cap > 1.2 && this.move === 1) { this.cap *= 0.75; this.slow = 0.012; this.resize(this.w, this.h) }
    this.step(this.still ? 10 : dt); this.draw(); if (this.dirty > 0) this.dirty--
    const go = !this.hidden && (this.still ? this.dirty > 0 : this.visible || this.fade > 0)
    this.raf = go ? requestAnimationFrame(this.frame) : 0
  }
  private step(dt: number) {
    if (!this.still) this.time += dt
    this.fade = ease(this.fade, this.visible ? 1 : 0, dt, this.visible ? 3.2 : 9); if (!this.visible && this.fade < 0.004) this.fade = 0
    this.move = Math.min(1, this.move + dt / 0.8); const m = smooth(this.move), L = (a: number, b: number) => a + (b - a) * m
    this.box = { x: L(this.from.x, this.to.x), y: L(this.from.y, this.to.y), w: L(this.from.w, this.to.w), h: L(this.from.h, this.to.h) }
    for (let i = 0; i < 3; i++) {
      const t = this.focusTo === i ? 1 : 0, d = dt / 0.8
      this.focus[i] = t > this.focus[i] ? Math.min(1, this.focus[i] + d) : Math.max(0, this.focus[i] - d)
      this.score[i] = ease(this.score[i], this.target[i], dt, 2.2); this.pop[i] *= Math.exp(-dt * 2.2)
    }
    this.col[1] = this.col[1].map((c, i) => ease(c, this.level[i], dt, 4))
    for (const k of Object.keys(this.live) as (keyof typeof this.live)[]) this.live[k] = ease(this.live[k], this.goal[k], dt, 1.8)
    let ch = false
    for (let i = 0; i < 768; i++) { const g = this.dataGoal[i], v = this.dataNow[i]; if (Math.abs(g - v) > 0.002) { this.dataNow[i] = ease(v, g, dt, 3); ch = true } }
    if (ch) for (let i = 0; i < 768; i++) this.data[i] = this.dataNow[i] * 255
    this.beatT += dt * (this.hr / 60); this.restT += dt * (this.rhr / 60)
    this.beat = this.hr && !this.still ? 1 - (this.beatT % 1) : 0
    this.breath = this.still ? 0 : Math.sin(this.time * 6.2832 * (this.rr / 60))
    if (this.scan > -1) { this.scan += dt * 0.85; if (this.scan > 1.1) this.scan = -1 }
  }
  private loc(p: WebGLProgram, n: string) { const k = (p === this.fieldP ? 'f' : 'r') + n; if (!this.u.has(k)) this.u.set(k, this.gl.getUniformLocation(p, n)); return this.u.get(k)! }

  private draw() {
    const { gl, dpr } = this, W = this.canvas.width, H = this.canvas.height
    gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT)
    if (this.fade < 0.004 || !W) return
    const f = this.focus.map(smooth), F = Math.max(...f), pl = place(this.box), circles = pl.rings.map((c, i) => ({ x: c.x + (pl.focus.x - c.x) * f[i], y: c.y + (pl.focus.y - c.y) * f[i], r: (c.r + (pl.focus.r - c.r) * f[i]) * (1 + this.pop[i] * 0.03) }))
    const ring = circles.flatMap(c => [c.x * dpr, H - c.y * dpr, c.r * dpr]), alpha = f.map((x, i) => this.fade * (x + (1 - x) * (1 - F) ** 2) * (0.3 + 0.7 * this.has[i]))
    const l = this.live, field = this.fieldP, P = this.ringP
    gl.useProgram(field); gl.uniform2f(this.loc(field, 'uRes'), W, H); gl.uniform1f(this.loc(field, 'uTime'), this.time % 3600); gl.uniform1f(this.loc(field, 'uDpr'), dpr)
    gl.uniform3fv(this.loc(field, 'uRing'), ring); gl.uniform3fv(this.loc(field, 'uC'), this.col.flat()); gl.uniform1fv(this.loc(field, 'uA'), f.map(x => x + (1 - x) * (1 - F)))
    gl.uniform1f(this.loc(field, 'uStress'), l.stress); gl.uniform1f(this.loc(field, 'uVital'), l.vital); gl.uniform1f(this.loc(field, 'uRest'), l.rest); gl.uniform1f(this.loc(field, 'uBeat'), this.beat); gl.uniform1f(this.loc(field, 'uBreath'), this.breath); gl.uniform1f(this.loc(field, 'uFade'), this.fade); gl.uniform1f(this.loc(field, 'uScan'), 1 - this.scan)
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    // Each ring passes over the next one at the outer crossing and under it at the inner one
    const under = [0, 1, 2].flatMap(i => {
      const a = circles[i], b = circles[(i + 1) % 3], c = circles[(i + 2) % 3], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, k = (d * d + a.r * a.r - b.r * b.r) / (2 * d), h2 = a.r * a.r - k * k
      if (h2 <= 0) return [0, 0, 0, 0]
      const h = Math.sqrt(h2), px = a.x + (dx * k) / d, py = a.y + (dy * k) / d, p = [[px - (dy * h) / d, py + (dx * h) / d], [px + (dy * h) / d, py - (dx * h) / d]].sort((m, n) => Math.hypot(m[0] - c.x, m[1] - c.y) - Math.hypot(n[0] - c.x, n[1] - c.y))[0]
      return [p[0] * dpr, H - p[1] * dpr, i, 1 - F]
    })
    gl.useProgram(P); gl.uniform2f(this.loc(P, 'uRes'), W, H); gl.uniform1f(this.loc(P, 'uTime'), this.time % 1000); gl.uniform3fv(this.loc(P, 'uRing'), ring); gl.uniform3fv(this.loc(P, 'uC'), this.col.flat()); gl.uniform1fv(this.loc(P, 'uS'), this.score)
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 256, 3, 0, gl.RED, gl.UNSIGNED_BYTE, this.data); gl.uniform1i(this.loc(P, 'uData'), 0)
    gl.uniform1fv(this.loc(P, 'uA'), alpha); gl.uniform1fv(this.loc(P, 'uPop'), this.pop); gl.uniform1f(this.loc(P, 'uHrv'), l.hrv); gl.uniform1f(this.loc(P, 'uBeatT'), this.still ? 0 : this.restT % 1000); gl.uniform2f(this.loc(P, 'uFit'), this.fit[0], this.fit[1]); gl.uniform4fv(this.loc(P, 'uUnder'), under)
    const n = 3 * (SEG * (FIL + 1) + RAYS), big = circles[this.focusTo ?? 1].r, k = Math.max(0.5, Math.min(1.25, big / 110))
    gl.uniform1f(this.loc(P, 'uMain'), 3.6 - 0.6 * F); gl.uniform1f(this.loc(P, 'uFine'), Math.max(0.45, Math.min(1, big / 115)))
    gl.uniform1f(this.loc(P, 'uSoft'), 1); gl.uniform1f(this.loc(P, 'uGlow'), 13 * dpr * k); gl.uniform1f(this.loc(P, 'uW'), 1); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n)
    gl.uniform1f(this.loc(P, 'uSoft'), 0); gl.uniform1f(this.loc(P, 'uGlow'), 0); gl.uniform1f(this.loc(P, 'uW'), Math.max(0.72 * dpr, 0.8)); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n)
  }
}
