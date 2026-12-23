/* iPhone 4 camera, simulated in the order the real one works:
   lens -> light on the sensor -> noise -> phone's image processing -> H.264-style compression -> screen.
   Everything is stored square-rooted, so squaring a value gives linear light. */
const VS = `#version 300 es
void main(){gl_Position=vec4(vec2((gl_VertexID<<1)&2,gl_VertexID&2)*2.-1.,0,1);}`;
const HEAD = `#version 300 es
precision highp float;precision highp int;out vec4 o;uniform sampler2D uT0,uT1,uT2;uniform vec2 uOut;
#define UV (gl_FragCoord.xy/uOut)
float L(vec3 c){return dot(c,vec3(.299,.587,.114));}`;

const FS = {
/* 16x16 light meter, read back without stalling the GPU */
meter: `uniform vec2 uCrop;uniform float uLod;
void main(){vec2 s=1./uOut;vec3 a=vec3(0);for(int y=0;y<4;y++)for(int x=0;x<4;x++){
 vec2 u=UV+(vec2(x,y)-1.5)*.25*s;a+=textureLod(uT0,(u-.5)*uCrop+.5,uLod).rgb;}o=vec4(a/16.,1);}`,

/* lens + shutter: area-filtered downscale, softness, highlights pushed past white, motion smear */
lens: `uniform vec2 uCrop,uStep;uniform float uMirror,uLod,uSmear,uGain;uniform int uN;uniform vec3 uWB;
void main(){vec2 uv=UV;if(uMirror>.5)uv.x=1.-uv.x;uv=(uv-.5)*uCrop+.5;
 vec3 a=vec3(0);float w=0.,n=float(uN);
 for(int y=0;y<uN;y++)for(int x=0;x<uN;x++){vec2 d=(vec2(x,y)+.5)/n*2.-1.;float k=exp(-dot(d,d)*1.2);
  vec3 c=textureLod(uT0,uv+d*uStep,uLod).rgb;float m=smoothstep(.82,1.,max(c.r,max(c.g,c.b)));a+=c*c*(1.+.45*m*m)*k;w+=k;}
 a=a/w*uGain*uWB;vec3 p=texture(uT1,UV).rgb;o=vec4(sqrt(mix(a,p*p,uSmear)),1);}`,

/* glow pyramid */
bright: `uniform float uTh;vec3 B(vec2 u){vec3 c=min(texture(uT0,u).rgb,vec3(1.7));float l=max(c.r,max(c.g,c.b));return c*c*smoothstep(uTh,1.25,l);}
void main(){vec2 s=1./uOut*.25;o=vec4((B(UV+s)+B(UV-s)+B(UV+vec2(s.x,-s.y))+B(UV+vec2(-s.x,s.y)))*.25,1);}`,
down: `void main(){vec2 s=1./uOut*.5;vec2 u=UV;
 o=vec4((texture(uT0,u+s).rgb+texture(uT0,u-s).rgb+texture(uT0,u+vec2(s.x,-s.y)).rgb+texture(uT0,u+vec2(-s.x,s.y)).rgb+texture(uT0,u).rgb*4.)/8.,1);}`,
up: `uniform float uA,uB;void main(){vec2 s=1./vec2(textureSize(uT0,0));vec2 u=UV;vec3 a=vec3(0);
 for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++)a+=texture(uT0,u+vec2(x,y)*s).rgb*float((2-abs(x))*(2-abs(y)));
 o=vec4(a/16.*uB+texture(uT1,u).rgb*uA,1);}`,

/* sensor: colour fringing, lens glow, corner falloff, green-centre shading, full-well clip, noise */
sensor: `uniform float uCA,uBloom,uVig,uShade,uNoise,uChroma;uniform vec3 uBloomC;uniform vec2 uOff,uOff2;
void main(){vec2 uv=UV,d=uv-.5;vec3 c=texture(uT0,uv).rgb;
 c.r=mix(c.r,texture(uT0,uv-d*uCA*3.).r,.85);c.b=mix(c.b,texture(uT0,uv+d*uCA*3.).b,.85);c*=c;
 c+=texture(uT1,uv).rgb*uBloom*uBloomC;
 float r=dot(d,d)*2.;float v=1.-uVig*smoothstep(.22,.95,length(d)*1.4)*.9;c*=v*v;
 float ce=exp(-r*7.);c*=1.+uShade*vec3(.05*(1.-ce)-.03*ce,.05*ce-.02,.04*(1.-ce)-.03*ce);
 c=sqrt(min(c,vec3(1.5)));
 vec3 n=texture(uT2,(gl_FragCoord.xy+uOff)/256.).rgb*6.-3.;
 vec3 b=texture(uT2,(gl_FragCoord.xy*.37+uOff2)/256.).rgb+texture(uT2,(gl_FragCoord.xy*.13+uOff2.yx)/256.).gbr;b=(b-1.)*3.;
 float l=L(c),amp=sqrt(.16+.05/(l*l+.05))*(1.-smoothstep(.86,1.,l)*.85);
 c+=(vec3(n.x+n.y)*.62+n*vec3(.45,.25,.6))*uNoise*.1*amp;
 c+=(b-L(b))*uChroma*.1*amp;
 float col=texture(uT2,vec2(gl_FragCoord.x/256.,.37)).a-.5;c+=col*uNoise*.018*amp;
 o=vec4(max(c,0.),1);}`,

/* phone's own processing: colour smoothing, crunchy sharpening, haze, tone and tint. Ends as Y/Cb/Cr */
isp: `uniform float uSharp,uHaze,uWarm,uTint,uSat,uCon,uBlack,uCurve;uniform vec3 uHazeC,uHiC;
vec3 T(vec2 u){return texture(uT0,u).rgb;}
void main(){vec2 p=1./uOut,uv=UV;vec3 c=T(uv);
 vec3 q=(T(uv+p*vec2(1.5,.5))+T(uv+p*vec2(-.5,1.5))+T(uv+p*vec2(-1.5,-.5))+T(uv+p*vec2(.5,-1.5)))*.25;
 float y=L(c),yq=L(q),d=y-yq;
 d=sign(d)*max(abs(d)-.006,0.);y+=clamp(d*uSharp*2.2,-.13,.13);
 c=y+(q-yq);
 vec3 bl=sqrt(texture(uT1,uv).rgb)*.6;
 c=mix(c,uHazeC,clamp(uHaze*(.1+L(bl)*.9),0.,.7));
 c*=vec3(1.+uWarm*.35,1.+uWarm*.05,1.-uWarm*.4)*vec3(1.-uTint*.08,1.+uTint*.2,1.-uTint*.08);
 c=max(c,0.);
 vec3 e=min(c,vec3(1.));c+=(e*e*(3.-2.*e)-e)*clamp((uCon-1.)*1.6+uCurve,-1.,1.);
 float mx=max(max(c.r,c.g),max(c.b,1e-4)),kn=min(mx,.64)+.35*(1.-exp(-max(mx-.64,0.)/.3));
 vec3 hi=max(c-.64,0.);c=mix(min(c,vec3(.64))+.33*(1.-exp(-hi/.33)),c*kn/mx,.75);
 float l=L(c);c=mix(vec3(l),c,uSat);
 if(uBlack>0.)c=uBlack*uHazeC+c*(1.-uBlack);else c=max((c+uBlack)/(1.+uBlack),0.);
 c=mix(c,c*uHiC,smoothstep(.4,.82,L(c)));c=clamp(c,0.,1.);l=L(c);
 o=vec4(l,(c.b-l)*.564,(c.r-l)*.713,1);}`,

/* real 8x8 block transform, coded against the last frame like video is */
dctH: `void main(){ivec2 p=ivec2(gl_FragCoord.xy);int b=p.x&~7;float u=float(p.x&7);vec3 a=vec3(0);
 for(int i=0;i<8;i++)a+=texelFetch(uT0,ivec2(b+i,p.y),0).rgb*cos((float(i)*2.+1.)*u*.19634954);
 o=vec4(a*(u<.5?.35355339:.5),1);}`,
dctV: `uniform float uQ,uIntra;void main(){ivec2 p=ivec2(gl_FragCoord.xy);int b=p.y&~7;float v=float(p.y&7);vec3 a=vec3(0);
 for(int i=0;i<8;i++)a+=texelFetch(uT0,ivec2(p.x,b+i),0).rgb*cos((float(i)*2.+1.)*v*.19634954);
 a*=v<.5?.35355339:.5;float f=float(p.x&7)+v;
 vec3 q=max(vec3(.05+.034*f,vec2(.06+.075*f))*uQ,1e-4),r=uIntra>.5?vec3(0):texelFetch(uT1,p,0).rgb,e=(a-r)/q;
 o=vec4(r+sign(e)*floor(abs(e)+.4)*q,1);}`,
idctV: `void main(){ivec2 p=ivec2(gl_FragCoord.xy);int b=p.y&~7;float y=float(p.y&7);vec3 a=vec3(0);
 for(int i=0;i<8;i++)a+=texelFetch(uT0,ivec2(p.x,b+i),0).rgb*cos((y*2.+1.)*float(i)*.19634954)*(i==0?.35355339:.5);o=vec4(a,1);}`,
idctH: `void main(){ivec2 p=ivec2(gl_FragCoord.xy);int b=p.x&~7;float x=float(p.x&7);vec3 a=vec3(0);
 for(int i=0;i<8;i++)a+=texelFetch(uT0,ivec2(b+i,p.y),0).rgb*cos((x*2.+1.)*float(i)*.19634954)*(i==0?.35355339:.5);o=vec4(a,1);}`,

/* decoder: soften block seams, scale up, dither */
show: `uniform vec2 uSize;uniform float uQ;
void main(){vec2 uv=UV,p=1./uSize,s=uv*uSize;vec3 c=texture(uT0,uv).rgb;
 vec2 e=1.-clamp(abs(mod(s+4.,8.)-4.)*.8,0.,1.);
 if(e.x+e.y>0.&&uQ>0.){vec3 h=(texture(uT0,uv-vec2(p.x,0)).rgb+texture(uT0,uv+vec2(p.x,0)).rgb)*.5,v=(texture(uT0,uv-vec2(0,p.y)).rgb+texture(uT0,uv+vec2(0,p.y)).rgb)*.5;
  float k=min(uQ,1.)*.7;c=mix(c,h,e.x*k*(1.-smoothstep(.02,.09,abs(h.x-c.x))));c=mix(c,v,e.y*k*(1.-smoothstep(.02,.09,abs(v.x-c.x))));}
 vec3 r=vec3(c.x+1.403*c.z,c.x-.344*c.y-.714*c.z,c.x+1.773*c.y);
 r+=(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.;o=vec4(clamp(r,0.,1.),1);}`,
};

const hexes = {};
const hex = h => hexes[h] ??= [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const HAZE_BLUE = [.5, .72, 1];

export function createCamera(cv) {
  const gl = cv.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  // iPhones expose the half-float one, desktops the other
  const deep = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  gl.getExtension('OES_texture_float_linear');
  const progs = {};
  for (const k in FS) {
    const p = gl.createProgram();
    for (const [t, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, HEAD + FS[k]]]) {
      const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s);
      p.shaders = (p.shaders || []).concat(s);
    }
    gl.linkProgram(p); progs[k] = p;
  }
  const uni = {};
  for (const k in progs) { // checked after all are queued, so the browser compiles them in parallel
    const p = progs[k];
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(k + ': ' + p.shaders.map(s => gl.getShaderInfoLog(s)).join(' '));
    uni[k] = {};
    gl.useProgram(p);
    for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i--;) {
      const u = gl.getActiveUniform(p, i), l = gl.getUniformLocation(p, u.name);
      if (u.type === gl.SAMPLER_2D) gl.uniform1i(l, +u.name[2]); else uni[k][u.name] = [l, u.type];
    }
  }
  gl.bindVertexArray(gl.createVertexArray());
  gl.disable(gl.DITHER);

  function tex(w, h, float, min = gl.LINEAR, wrap = gl.CLAMP_TO_EDGE) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    if (w) gl.texStorage2D(gl.TEXTURE_2D, 1, float && deep ? gl.RGBA16F : gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return t;
  }
  function target(w, h, float = true) {
    w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h));
    const t = tex(w, h, float), f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    return { t, f, w, h };
  }
  const drop = o => { gl.deleteTexture(o.t); gl.deleteFramebuffer(o.f); };
  function pass(name, out, texs, u) {
    gl.useProgram(progs[name]); gl.bindFramebuffer(gl.FRAMEBUFFER, out.f); gl.viewport(0, 0, out.w, out.h);
    for (let i = 0; i < texs.length; i++) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, texs[i]); }
    const U = uni[name]; if (U.uOut) gl.uniform2f(U.uOut[0], out.w, out.h);
    for (const k in u) { const e = U[k]; if (!e) continue; const v = u[k];
      e[1] === gl.INT ? gl.uniform1i(e[0], v) : e[1] === gl.FLOAT ? gl.uniform1f(e[0], v) : e[1] === gl.FLOAT_VEC2 ? gl.uniform2fv(e[0], v) : gl.uniform3fv(e[0], v); }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // proper bell-curve noise, baked once
  const N = 256, nd = new Uint8Array(N * N * 4);
  for (let i = 0; i < nd.length; i++) { let s = 0; for (let j = 0; j < 6; j++) s += Math.random(); nd[i] = Math.max(0, Math.min(255, 127.5 + (s - 3) * 60)); }
  const noise = tex(0, 0, false, gl.LINEAR, gl.REPEAT);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, nd);

  const src = tex(0, 0, false), meter = target(16, 16, false), mbuf = new Uint8Array(1024), pbo = gl.createBuffer();
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo); gl.bufferData(gl.PIXEL_PACK_BUFFER, 1024, gl.STREAM_READ); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  let fence = null, S = null, k = 0, n = 0, intra = true, fresh = true, still = false, sw = 0, sh = 0;
  const m = { luma: .42, rgb: [.42, .42, .42] };
  let ae = .42, wb = [1, 1, 1];

  function alloc(w, h, W, H) {
    if (S) [...S.lens, ...S.coef, ...S.dn, ...S.up, S.a, S.b].forEach(drop);
    S = { w, h, W, H, lens: [target(w, h), target(w, h)], coef: [target(w, h), target(w, h)], a: target(w, h), b: target(w, h), dn: [], up: [] };
    for (let i = 0, d = 4; i < 5; i++, d *= 2) S.dn.push(target(w / d, h / d));
    for (let i = 0; i < 4; i++) S.up.push(target(S.dn[i].w, S.dn[i].h));
    cv.width = W; cv.height = H; intra = true;
  }
  function readMeter(spot) {
    let a = 0, wsum = 0, r = 0, g = 0, b = 0;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const i = (y * 16 + x) * 4, dx = (x + .5) / 16 - spot[0], dy = (y + .5) / 16 - spot[1], w = .35 + Math.exp(-(dx * dx + dy * dy) * spot[2]);
      const l = (mbuf[i] * .299 + mbuf[i + 1] * .587 + mbuf[i + 2] * .114) / 255;
      a += l * w; wsum += w;
      if (l > .06 && l < .94) { r += mbuf[i]; g += mbuf[i + 1]; b += mbuf[i + 2]; }
    }
    m.luma = Math.max(a / wsum, .03); if (g) { const s = (r + g + b) / 3; m.rgb = [r / s, g / s, b / s]; }
  }

  return {
    gl, deep,
    /** new picture or stream: forget the old exposure and frame history */
    reset(isStill) { still = isStill; fresh = true; intra = true; },
    upload(el, w, h) {
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, el); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      // small-picture copies are only worth building once, for photos
      if (still) gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, still ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); sw = w; sh = h;
    },
    draw(P, { aspect, mirror, hunt = 0, spot = [.5, .5, 7] }) {
      if (!sw) return;
      const res = P.res, rd = v => Math.max(16, Math.round(v / 8) * 8);
      const w = rd(aspect >= 1 ? res * aspect : res), h = rd(aspect >= 1 ? res : res / aspect), up = Math.min(2, 1440 / Math.min(w, h));
      const W = Math.round(w * up / 2) * 2, H = Math.round(h * up / 2) * 2;
      if (!S || S.w !== w || S.h !== h || S.W !== W || S.H !== H) alloc(w, h, W, H);
      const a = w / h, sa = sw / sh, crop = sa > a ? [a / sa, 1] : [1, sa / a];
      const ratio = sw * crop[0] / w, lodFor = t => still ? Math.max(0, Math.log2(t)) : 0;

      // light meter
      if (fence) { const st = gl.clientWaitSync(fence, 0, 0);
        if (st === gl.ALREADY_SIGNALED || st === gl.CONDITION_SATISFIED) { gl.deleteSync(fence); fence = null;
          if (!fresh) { gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, mbuf); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); readMeter(spot); } } }
      if (fresh || (!fence && !still && n % 4 === 0) || (still && spot[3])) {
        pass('meter', meter, [src], { uCrop: crop, uLod: lodFor(sw * crop[0] / 64) });
        if (fresh || still) { gl.readPixels(0, 0, 16, 16, gl.RGBA, gl.UNSIGNED_BYTE, mbuf); readMeter(spot); if (fresh) { ae = m.luma; wb = [1, 1, 1]; } fresh = false; }
        else { gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo); gl.readPixels(0, 0, 16, 16, gl.RGBA, gl.UNSIGNED_BYTE, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
          fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); }
      }
      ae += (m.luma - ae) * (m.luma > ae ? .16 : .09); // quick to stop down, slow to open up
      const g = Math.min(2.2, Math.max(.5, 1 + (.42 / ae - 1) * P.ae)) * P.exposure, dark = Math.min(1, Math.max(0, (.4 - ae) * 3));
      for (let i = 0; i < 3; i++) { const t = Math.min(1.16, Math.max(.86, 1 + (1 / m.rgb[i] - 1) * P.awb)); wb[i] += (t - wb[i]) * (still ? .2 : .035); }

      const soft = P.soft + hunt * 1.6, step = Math.max(ratio, 1) * (.55 + soft * .85), cnt = Math.min(5, Math.max(2, Math.ceil(step * 2 / 1.8)));
      const now = S.lens[k], prev = S.lens[1 - k];
      pass('lens', now, [src, prev.t], { uCrop: crop, uStep: [step / sw, step / sh], uMirror: mirror ? 1 : 0, uN: cnt, uLod: lodFor(step * 2 / cnt / 1.5),
        uSmear: intra ? 0 : Math.min(.9, P.smear * (.7 + .6 * dark)), uGain: g * g, uWB: wb });

      if (P.bloom > 0 || P.haze > 0) {
        pass('bright', S.dn[0], [now.t], { uTh: P.thresh });
        for (let i = 1; i < 5; i++) pass('down', S.dn[i], [S.dn[i - 1].t]);
        // spread picks which sizes of glow dominate
        const c = Math.log2(1 + P.rad) * 1.25, ws = S.dn.map((_, i) => Math.exp(-((i - c) ** 2) / 1.6)), tot = ws.reduce((x, y) => x + y);
        for (let i = 3; i >= 0; i--) pass('up', S.up[i], [i === 3 ? S.dn[4].t : S.up[i + 1].t, S.dn[i].t], { uA: ws[i] / tot, uB: i === 3 ? ws[4] / tot : 1 });
      } else { gl.bindFramebuffer(gl.FRAMEBUFFER, S.up[0].f); gl.clear(gl.COLOR_BUFFER_BIT); }

      const blue = P.blue || 0, iso = Math.max(.75, Math.min(1.8, Math.sqrt(g)) * (1 + dark * .5)), r = () => Math.random() * 256;
      pass('sensor', S.a, [now.t, S.up[0].t, noise], { uCA: P.ca, uBloom: P.bloom * .42, uBloomC: hex(P.bloomC), uVig: P.vig, uShade: P.shade, uNoise: P.noise * iso, uChroma: P.chroma * iso, uOff: [r() | 0, r() | 0], uOff2: [r(), r()] });
      const hz = hex(P.hazeC);
      pass('isp', S.b, [S.a.t, S.up[0].t], { uSharp: P.sharp, uHaze: P.haze, uHazeC: hz.map((v, i) => v + (HAZE_BLUE[i] - v) * blue * .5), uHiC: hex(P.hiC), uWarm: P.warm - blue * .8, uTint: P.tint, uSat: P.sat, uCon: P.contrast, uCurve: P.curve, uBlack: P.black });

      let pic = S.b; const q = deep ? P.compress * 1.25 : 0;
      if (q > 0) {
        pass('dctH', S.a, [S.b.t]);
        pass('dctV', S.coef[k], [S.a.t, S.coef[1 - k].t], { uQ: q, uIntra: intra || still || n % 30 === 0 ? 1 : 0 });
        pass('idctV', S.a, [S.coef[k].t]); pass('idctH', S.b, [S.a.t]);
      }
      pass('show', { f: null, w: W, h: H }, [pic.t], { uSize: [w, h], uQ: q });
      k = 1 - k; n++; intra = false;
    },
  };
}
