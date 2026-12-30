import * as THREE from 'three';
import {GLTFLoader} from './lib/GLTFLoader.js';
import {MeshoptDecoder} from './lib/meshopt_decoder.module.js';
import {RoomEnvironment} from './lib/RoomEnvironment.js';
import {EffectComposer, RenderPass, EffectPass, DepthOfFieldEffect, BloomEffect, SMAAEffect, ToneMappingEffect, ToneMappingMode} from './lib/postprocessing.js';

// Stickers: [atlas cell, x, y, z, normal x, y, z, size, turn]. Positions are on the model's surface.
const STICKERS = [
  [0, -0.072, 0.5, 0.3217, -0.468, -0.56, 0.684, 0.058, 0.15],
  [1, -0.118, 0.556, 0.3209, -0.584, -0.141, 0.8, 0.074, 0.06],
  [14, -0.16, 0.59, 0.2711, -0.896, -0.072, 0.438, 0.054, -0.3],
  [12, 0.118, 0.56, 0.3195, 0.6, -0.181, 0.779, 0.088, 0],
  [4, 0.062, 0.508, 0.3286, 0.42, -0.437, 0.795, 0.08, -0.1],
  [6, 0, 0.782, 0.3498, 0.022, 0.284, 0.959, 0.072, 0],
  [5, 0, 0.7, 0.3523, 0.025, -0.123, 0.992, 0.08, 0.03],
  [3, -0.066, 0.172, 0.2951, -0.531, -0.049, 0.846, 0.066, -0.1],
  [11, 0.0, 0.165, 0.3176, 0.035, 0.042, 0.999, 0.076, 0.08],
  [2, -0.155, 0.29, 0.2488, -0.559, 0.389, 0.733, 0.074, 0.15],
  [7, 0.066, 0.17, 0.2933, 0.547, -0.039, 0.836, 0.074, 0.1],
  [8, 0.172, 0.16, 0.2106, 0.041, -0.03, 0.999, 0.062, -0.3],
  [10, 0.15, 0.6, 0.2867, 0.815, 0.016, 0.579, 0.052, 0.2],
  [15, 0.158, 0.292, 0.2462, 0.595, 0.425, 0.682, 0.066, -0.1],
  [13, 0, 0.268, 0.3001, 0, 0.417, 0.909, 0.15, 0]];
// Camera stops. t: focus point, az/el: angle in radians, h: height of the view at the focus point,
// blur: strength of the background blur, sharp: depth that stays sharp.
const STOPS = {
  hero:  {t:[0, .54, .27],      az:0,    el:.02,  h:.90, blur:2.5, sharp:.9},
  e1:    {t:[-.100, .540, .32], az:-.62, el:-.05, h:.25,  blur:5, sharp:.10},
  e2:    {t:[.098, .540, .32],  az:.45,  el:-.10, h:.25,  blur:5, sharp:.10},
  e3:    {t:[0, .222, .30],     az:-.26, el:.16,  h:.31,  blur:5, sharp:.13},
  e4:    {t:[0, .728, .35],     az:.28,  el:.10,  h:.27,  blur:5, sharp:.10},
  e5:    {t:[.015, .168, .31],  az:.26,  el:.06,  h:.31,  blur:5, sharp:.13},
  works: {t:[0, .45, .1],       az:-.35, el:.05,  h:1.5,  blur:3, sharp:.8},
};
const stage = document.getElementById('scene'), load = document.getElementById('load'), ring = load.querySelector('circle+circle');
const calm = matchMedia('(prefers-reduced-motion:reduce)'), touch = matchMedia('(pointer:coarse)').matches;
const done = () => { load.classList.add('off'); setTimeout(() => load.remove(), 700); };
const FOV = 23, vh = 2 * Math.tan(FOV / 2 * Math.PI / 180), cl = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;

async function start() {
  const light = matchMedia('(max-width:680px),(pointer:coarse)').matches;
  const renderer = new THREE.WebGLRenderer({antialias:false, stencil:false, powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(FOV, 1, .05, 60);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), .04).texture; scene.environmentIntensity = .42;
  scene.add(new THREE.HemisphereLight('#ffffff', '#5a6a52', .45));
  const key = new THREE.DirectionalLight('#ffd9c6', 2.0); key.position.set(2.2, 3.4, 3); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 6; key.shadow.normalBias = .012; key.shadow.bias = -.0004;
  Object.assign(key.shadow.camera, {left:-.8, right:.8, top:1.1, bottom:-1.1, near:1, far:8});
  const fill = new THREE.DirectionalLight('#9fc6ff', 2.4); fill.position.set(-3, 2, -2); scene.add(key, fill);
  // sage gradient all around the camera
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(30, 32, 32), new THREE.ShaderMaterial({side:THREE.BackSide, depthWrite:false,
    uniforms:{a:{value:new THREE.Color('#7f9f7d')}, b:{value:new THREE.Color('#d3cfae')}},
    vertexShader:'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader:'uniform vec3 a,b; varying vec3 d; void main(){ gl_FragColor = vec4(mix(b,a,clamp(d.y*2.2+.5,0.,1.)),1.); }'})));

  const res = await fetch(light ? 'character-light.txt' : 'character.txt'); if (!res.ok) throw Error('model ' + res.status);
  const total = light ? 3114632 : 6066688, rd = res.body.getReader(), parts = []; let got = 0;
  for (;;) { const {done:end, value} = await rd.read(); if (end) break; parts.push(value); got += value.length; ring.style.strokeDashoffset = 214 * (1 - Math.min(1, got / total)); }
  // the .txt files are the .glb model in base64, because some hosts refuse .glb
  const bin = atob(await new Blob(parts).text()), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(p => { p.textureLoader = new THREE.TextureLoader(p.options.manager); return {name:'img-textures'}; });
  const [gltf, atlas] = await Promise.all([loader.parseAsync(bytes.buffer, ''), new THREE.TextureLoader().loadAsync('stickers.webp')]);
  atlas.colorSpace = THREE.SRGBColorSpace; atlas.anisotropy = 8; atlas.generateMipmaps = true;
  const girl = gltf.scene, node = girl.getObjectByProperty('isMesh', true);

  // The model has no skeleton, so the head turn, eyes and stickers live in its shader.
  const N = STICKERS.length, sc = [], sx = [], sy = [], sn = [];
  for (const [cell, x, y, z, nx, ny, nz, size, turn] of STICKERS) {
    const n = new THREE.Vector3(nx, ny, nz).normalize(), r = new THREE.Vector3(0, 1, 0).cross(n).normalize().applyAxisAngle(n, turn), u = n.clone().cross(r);
    sc.push(new THREE.Vector4(x, y, z, cell)); sx.push(r.divideScalar(size)); sy.push(u.divideScalar(size)); sn.push(n);
  }
  const u = {uLook:{value:new THREE.Vector2()}, uEye:{value:new THREE.Vector3()}, uT:{value:0}, uS:{value:node.scale.x}, uO:{value:node.position.clone()},
    uSc:{value:sc}, uSx:{value:sx}, uSy:{value:sy}, uSn:{value:sn}, uAtlas:{value:atlas}, uLow:{value:0}};
  const bend = `
    vec3 rest = position*uS+uO;
    float hw = smoothstep(.36,.52,rest.y);
    float hair = smoothstep(.0,-.3,rest.z) * (1.-smoothstep(-.1,.8,rest.y));
    float cy=cos(uLook.x*hw), sy=sin(uLook.x*hw), cp=cos(uLook.y*hw), sp=sin(uLook.y*hw);
    mat3 HR=mat3(cy,0.,-sy, 0.,1.,0., sy,0.,cy)*mat3(1.,0.,0., 0.,cp,sp, 0.,-sp,cp);`;
  const vert = s => { Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 uLook; uniform float uT,uS; uniform vec3 uO; varying vec3 vRest,vRestN;')
      .replace('void main() {', 'void main() {' + bend)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvRestN = objectNormal; objectNormal = HR*objectNormal;')
      .replace('#include <begin_vertex>', `vRest = rest; vec3 pv=(vec3(0.,.42,.02)-uO)/uS; vec3 transformed = HR*(position-pv)+pv;
        transformed.x += hair*.012*sin(uT*1.3+position.y*5.); transformed.y += .0035*sin(uT*1.6)*smoothstep(-.3,.3,rest.y);`); };
  const m = node.material; m.metalness = 0; m.metalnessMap = null; m.roughness = .72; m.roughnessMap = null; if (m.map) m.map.anisotropy = 8;
  m.onBeforeCompile = s => { vert(s);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      #define NS ${N}
      varying vec3 vRest,vRestN; uniform vec3 uEye; uniform vec4 uSc[NS]; uniform vec3 uSx[NS],uSy[NS],uSn[NS]; uniform sampler2D uAtlas; uniform float uLow; float glossy;
      // one painted eye. q: position from the eye's centre, sd: -1 her right, +1 her left
      vec4 eye(vec2 q, float sd){
        q.x*=sd; float c=.12; q=vec2(q.x*cos(c)+q.y*sin(c), -q.x*sin(c)+q.y*cos(c));
        vec2 e=q/vec2(.0485,.0375); e.y*= e.y>0. ? 1.+.10*e.x*e.x : 1.+.2*e.x*e.x;
        float d=length(e), w=fwidth(d)*1.2+.004, open=1.-smoothstep(1.-w,1.+w,d);
        vec2 look=vec2(uEye.x*sd-uEye.z, uEye.y);
        vec2 p=q-vec2(-.0100,.0010)-look; float r=length(p)/.0305, a=atan(p.y,p.x), rw=fwidth(r)+.02;
        vec3 white=vec3(.90,.87,.84)*(1.-.35*smoothstep(.55,1.,d));
        vec3 iris=mix(vec3(.135,.055,.020),vec3(.035,.013,.007),smoothstep(.55,1.,r)); iris+=vec3(.10,.045,.014)*smoothstep(.4,-.9,p.y/.0305)*(.75+.25*sin(a*26.));
        vec3 col=mix(iris,white,smoothstep(1.-rw,1.+rw,r)); col=mix(vec3(.006),col,smoothstep(.45-rw,.45+rw,r));
        col*=1.-.55*smoothstep(.35,1.05,e.y);                              // shadow of the lid
        col+=1.1*(1.-smoothstep(.17,.24,length(p-vec2(.0105*sd,.0125))/.0305))+.35*(1.-smoothstep(.08,.14,length(p-vec2(-.010*sd,-.011))/.0305));
        float lash=(1.-smoothstep(1.10,1.17,d))*smoothstep(.93,1.,d)*smoothstep(-.05,.35,e.y);
        return vec4(mix(col,vec3(.012,.006,.004),lash), max(open,lash)); }
      float around(vec2 q, float sd){ q.x*=sd; float c=.12; q=vec2(q.x*cos(c)+q.y*sin(c), -q.x*sin(c)+q.y*cos(c)); return 1.-smoothstep(1.32,1.5,length(q/vec2(.0485,.0375))); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      glossy=0.; vec3 px=dFdx(vRest), py=dFdy(vRest), rn=normalize(vRestN);
      if(vRest.z>.22 && vRest.y>.57 && vRest.y<.72){ float sd=vRest.x<0.?-1.:1.; vec2 eq=vRest.xy-vec2(sd*.0945,.6395); vec4 k=eye(eq,sd);
        float stray=max(smoothstep(.40,.55,diffuseColor.b),smoothstep(.16,.08,diffuseColor.r)*step(eq.y,.0))*around(eq,sd); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.60,.235,.115),stray); diffuseColor.rgb=mix(diffuseColor.rgb,k.rgb,k.a); glossy=k.a; }
      for(int i=0;i<NS;i++){ vec3 d=vRest-uSc[i].xyz; if(abs(dot(d,uSn[i]))>.042||dot(rn,uSn[i])<.3) continue;
        vec2 q=vec2(dot(d,uSx[i]),dot(d,uSy[i])); if(abs(q.x)>.5||abs(q.y)>.5) continue;
        float c=uSc[i].w; vec2 cell=vec2(mod(c,4.),3.-floor(c/4.));
        vec4 t=textureGrad(uAtlas,(cell+q+.5)/4.,vec2(dot(px,uSx[i]),dot(px,uSy[i]))/4.,vec2(dot(py,uSx[i]),dot(py,uSy[i]))/4.);
        // soft contact shadow, then the sticker
        t.a*=uSc[i].y<.4?uLow:1.; vec2 o=q-vec2(-.018,.022); float sh=textureLod(uAtlas,(cell+clamp(o,-.49,.49)+.5)/4.,3.5).a*(uSc[i].y<.4?uLow:1.);
        diffuseColor.rgb*=1.-.38*sh*(1.-t.a); diffuseColor.rgb=mix(diffuseColor.rgb,t.rgb*.68,t.a); glossy=max(glossy,t.a*.12); }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.22,glossy);'); };
  const dm = new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking}); dm.onBeforeCompile = vert; node.customDepthMaterial = dm;
  node.castShadow = node.receiveShadow = true; node.frustumCulled = false; scene.add(girl);

  // same chain as the original: depth of field, bloom, antialiasing
  const composer = new EffectComposer(renderer, {frameBufferType:THREE.HalfFloatType});
  const dof = new DepthOfFieldEffect(cam, {worldFocusDistance:2, worldFocusRange:1, bokehScale:4, resolutionY:light ? 360 : 480});
  composer.addPass(new RenderPass(scene, cam));
  composer.addPass(new EffectPass(cam, dof));
  composer.addPass(new EffectPass(cam, new BloomEffect({mipmapBlur:true, intensity:.35, luminanceThreshold:.85, luminanceSmoothing:.3}), new ToneMappingEffect({mode:ToneMappingMode.ACES_FILMIC})));
  composer.addPass(new EffectPass(cam, new SMAAEffect()));

  const cv = renderer.domElement; stage.append(cv);
  let W, H, small; const size = () => { W = stage.clientWidth; H = stage.clientHeight; small = W <= 640; cam.aspect = W / H; composer.setSize(W, H); };
  addEventListener('resize', size); size();
  const mouse = {x:.5, y:.45, on:0}; if (!touch) addEventListener('pointermove', e => { mouse.x = e.clientX / innerWidth; mouse.y = e.clientY / innerHeight; mouse.on = 1; });

  const get = n => ({...STOPS[n], t:new THREE.Vector3(...STOPS[n].t)}), els = [...document.querySelectorAll('.en')], stops = [get('hero'), ...els.map(e => get(e.dataset.cam)), get('works')], works = document.getElementById('works');
  const keys = ['az', 'el', 'h', 'blur', 'sharp'], goal = get('hero'), cur = get('hero'); goal.side = cur.side = 0;
  const dwell = t => THREE.MathUtils.smoothstep(t, .3, .7); // rest at each stop, travel in between
  const locate = () => {
    const line = innerHeight * (small ? .56 : .3), tops = els.map(e => e.getBoundingClientRect().top - line), y = scrollY; let i = 0, k = 0;
    const w = works.getBoundingClientRect().top;
    if (w < innerHeight) { i = els.length; k = cl(1 - w / innerHeight, 0, 1); }
    else if (tops[0] > 0) k = dwell(cl(y / (y + tops[0]), 0, 1));
    else { i = els.length; for (let j = 1; j < els.length; j++) if (tops[j] > 0) { i = j; k = dwell(-tops[j - 1] / (tops[j] - tops[j - 1])); break; } }
    const a = stops[i], b = stops[Math.min(i + 1, stops.length - 1)]; for (const p of keys) goal[p] = lerp(a[p], b[p], k);
    goal.t.lerpVectors(a.t, b.t, k); goal.h = Math.exp(lerp(Math.log(a.h), Math.log(b.h), k)) + (i > 0 && i < els.length ? Math.sin(k * Math.PI) * .22 : 0); // pull back a little while travelling
    goal.side = i === 0 ? k : i === els.length ? 1 - k : 1;
  };
  const look = new THREE.Vector2(), eye = new THREE.Vector3(), v = new THREE.Vector3(), m2 = {x:0, y:0}; let last = 0, first = true, shown = false;
  renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true;
  renderer.setAnimationLoop(now => {
    const dt = Math.min(.05, (now - last) / 1000 || .016); last = now; const ease = r => first || calm.matches ? 1 : 1 - Math.exp(-dt * r);
    locate(); const e = ease(4.5); for (const p of [...keys, 'side']) cur[p] += (goal[p] - cur[p]) * e; cur.t.lerp(goal.t, e);
    const T = calm.matches ? 0 : now / 1000, near = cur.side;
    // mouse parallax orbits around the focus point, so it stays put on screen
    m2.x += ((mouse.x - .5) * 2 - m2.x) * ease(2.3); m2.y += ((mouse.y - .5) * 2 - m2.y) * ease(2.3); const par = calm.matches ? 0 : .07;
    const az = cur.az - m2.x * par, el = cur.el + m2.y * par * .7, asp = W / H;
    const d = cur.h / vh * (small ? lerp(Math.max(1.05, .62 / asp), 1.95, near) : 1);
    cam.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(d).add(cur.t); cam.lookAt(cur.t);
    const fx = small ? 0 : -.24 * near, fy = small ? lerp(.06, .22, near) : .04 * (1 - near); cam.setViewOffset(W, H, -fx * W, fy * H, W, H); cam.updateMatrixWorld();
    dof.cocMaterial.worldFocusDistance = d; dof.cocMaterial.worldFocusRange = cur.sharp * (small ? 1.5 : 1); dof.bokehScale = cur.blur;
    // eyes chase the cursor and cross when it comes close to her nose; the head follows a little
    v.set(0, .62, .33).project(cam); const mx = (mouse.x * 2 - 1) - v.x, my = (1 - mouse.y * 2) - v.y;
    let ex = cl(mx * .020, -.0125, .0150), ey = cl(my * .014, -.0085, .0070), cross = cl(1 - Math.hypot(mx, my) / .28, 0, 1) * .010, lx = cl(mx * .22, -.22, .22), ly = cl(-my * .12, -.08, .12);
    if (!mouse.on) { ex = Math.sin(T * .7) * .007; ey = Math.sin(T * .43) * .003; cross = 0; lx = Math.sin(T * .5) * .07; ly = 0; }
    if (calm.matches) ex = ey = lx = ly = cross = 0; lx *= 1 - near * .85; ly *= 1 - near * .85; ex = ex * (1 - near * .3);
    eye.lerp(v.set(ex, ey, cross), ease(9)); look.x += (lx - look.x) * ease(4); look.y += (ly - look.y) * ease(4);
    u.uEye.value.copy(eye); u.uLow.value = THREE.MathUtils.smoothstep(near, .3, .9); u.uLook.value.copy(look); u.uT.value = T; first = false;
    composer.render(dt); if (!shown) { shown = true; done(); }
  });
}
start().catch(e => { console.error(e); const i = new Image(); i.id = 'still'; i.alt = ''; i.src = 'still.webp'; stage.append(i); done(); });
