import { GlobeUltra, ULTRA_COLS, ULTRA_ROWS } from './globe-ultra.mjs';
import { GlobeDetailCache, DETAIL_COLS, DETAIL_ROWS, DETAIL_SIZE, DETAIL_PAD, DETAIL_MIN_ZOOM } from './globe-detail.mjs';

const GLOBE_VERTEX = `#version 300 es
in vec2 vertex;
void main() { gl_Position = vec4(vertex, 0.0, 1.0); }
`;
const GLOBE_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D terrain;
uniform highp sampler2DArray detailTexture;
uniform highp usampler2D detailPages;
uniform bool detailActive;
uniform bool regionalActive;
uniform bool onlineActive;
uniform vec4 regionalBox;
uniform sampler2D regionalTexture;
uniform highp sampler2DArray ultraTexture;
uniform highp usampler2D ultraPages;
uniform vec2 center;
uniform vec2 pixelToSphere;
uniform vec2 viewLat;
uniform float viewLon;
out vec4 color;
void main() {
  vec2 p = (gl_FragCoord.xy - center) * pixelToSphere;
  float d = dot(p,p);
  float z = sqrt(max(0.0,1.0-d));
  float s = viewLat.x, c = viewLat.y;
  float u = viewLon + atan(p.x, z*c - p.y*s) / 6.28318530718;
  float v = 0.5 - asin(clamp(p.y*c + z*s,-1.0,1.0)) / 3.14159265359;
  // For mip selection at the antimeridian, use the short derivative rather
  // than the jump between +180° and -180°. Hardware wraps texture samples.
  float ux = dFdx(u), uy = dFdy(u);
  vec2 dx = vec2(ux-round(ux), dFdx(v));
  vec2 dy = vec2(uy-round(uy), dFdy(v));
  vec3 earth = textureGrad(terrain, vec2(u,v), dx, dy).rgb;
  if (d >= 1.0) discard;
  if (detailActive) {
    vec2 grid=vec2(fract(u),clamp(v,0.0,0.9999999))*vec2(${DETAIL_COLS}.0,${DETAIL_ROWS}.0);
    uint slot=texelFetch(detailPages,ivec2(grid),0).r;
    if (slot != 255u) {
      vec2 pTile=(fract(grid)*${DETAIL_SIZE}.0+${DETAIL_PAD}.0)/${DETAIL_SIZE+2*DETAIL_PAD}.0;
      earth=texture(detailTexture,vec3(pTile,float(slot))).rgb;
    }
  }
  if (onlineActive) {
    vec2 cell=vec2(fract(u),clamp(v,0.0,0.9999999))*vec2(${ULTRA_COLS}.0,${ULTRA_ROWS}.0);
    uint tile=texelFetch(ultraPages,ivec2(cell),0).r;
    if(tile!=255u) {
      vec3 land=texture(ultraTexture,vec3(fract(cell),float(tile))).rgb;
      if(dot(land,vec3(1.0))>0.025)earth=land;
    }
  }
  if (regionalActive) {
    vec2 geo=vec2(fract(u)*360.0-180.0,90.0-v*180.0);
    vec2 uv=vec2((geo.x-regionalBox.x)/(regionalBox.z-regionalBox.x),
                 (regionalBox.w-geo.y)/(regionalBox.w-regionalBox.y));
    float edge=min(min(uv.x,1.0-uv.x),min(uv.y,1.0-uv.y));
    if(edge>0.0)earth=mix(earth,texture(regionalTexture,uv).rgb,smoothstep(0.0,0.012,edge));
  }
  vec3 camera = vec3(p,z);
  float sun = max(0.0, dot(camera,vec3(-.53,.59,.65)));
  float light = .41 + .73*sun;
  float rim = pow(1.0-z,3.0)*(.33+.80*sun);
  float gloss = pow(max(0.0,dot(camera,vec3(-.15,.32,.936))),32.0)*.11;
  float water = earth.b-earth.r > 19.0/255.0 ? gloss : 0.0;
  float alpha = clamp((1.0-sqrt(d))/max(pixelToSphere.x,pixelToSphere.y)+.2,0.0,1.0);
  color = vec4(earth * light + (vec3(14,97,160)*rim + vec3(8,70,130)*water + vec3(0,4,10))/255.0, alpha);
}
`;

export function rasterRatio(width, height, dpr, gpu, moving) {
  if (gpu) return Math.min(dpr || 1, 3, Math.sqrt(4800000 / (width*height)));
  return moving ? Math.min(dpr || 1, 1.35, 790 / Math.min(width,height))
    : Math.min(dpr || 1, 2.25, Math.sqrt(2100000 / (width*height)));
}

export class GlobeGL {
  constructor(canvas, repaint) {
    const gl = canvas?.getContext?.('webgl2', { alpha:true, premultipliedAlpha:false,
      depth:false, stencil:false, antialias:false, powerPreference:'default', failIfMajorPerformanceCaveat:true });
    if (!gl) throw new Error('WebGL2 unavailable');
    this.canvas = canvas;
    this.gl = gl;
    const shader = (type, code) => {
      const s = gl.createShader(type);
      gl.shaderSource(s,code); gl.compileShader(s);
      return s;
    };
    const vertex = shader(gl.VERTEX_SHADER,GLOBE_VERTEX), fragment = shader(gl.FRAGMENT_SHADER,GLOBE_FRAGMENT);
    const program = gl.createProgram();
    gl.attachShader(program,vertex); gl.attachShader(program,fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex); gl.deleteShader(fragment);
    this.ready=this.finishProgram(program,repaint);
  }

  async finishProgram(program,repaint) {
    const {gl}=this;
    // Link status synchronizes all shader compilation on some hardware/driver
    // combinations. Never ask during the first interactive frame.
    const parallel=gl.getExtension('KHR_parallel_shader_compile');
    if(parallel) {
      while(!gl.getProgramParameter(program,parallel.COMPLETION_STATUS_KHR)) {
        if(gl.isContextLost())throw Error('Globe context lost during startup');
        await new Promise(resolve=>setTimeout(resolve,16));
      }
    } else {
      await new Promise(resolve=>setTimeout(resolve,80));
    }
    if(gl.isContextLost()||!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program)||'Globe program unavailable');
    gl.useProgram(program);
    const vertices = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,vertices);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
    const attr = gl.getAttribLocation(program,'vertex');
    gl.enableVertexAttribArray(attr);
    gl.vertexAttribPointer(attr,2,gl.FLOAT,false,0,0);
    this.uniforms = Object.fromEntries(['center','pixelToSphere','viewLat','viewLon','terrain','detailTexture','detailPages','detailActive','regionalActive','onlineActive','regionalBox','regionalTexture','ultraTexture','ultraPages']
      .map(name => [name,gl.getUniformLocation(program,name)]));
    this.image = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,this.image);
    gl.uniform1i(this.uniforms.terrain,0);
    gl.uniform1i(this.uniforms.detailTexture,1);
    gl.uniform1i(this.uniforms.detailPages,2);
    this.detail = new GlobeDetailCache(gl,repaint);
    gl.uniform1i(this.uniforms.regionalTexture,3);
    gl.uniform1i(this.uniforms.ultraTexture,4);
    gl.uniform1i(this.uniforms.ultraPages,5);
    this.ultra = new GlobeUltra(gl,repaint);
  }
  load(image) {
    const {gl} = this;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,this.image);
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    let texture = image;
    if (image.width > max) {
      texture = document.createElement('canvas');
      texture.width=max; texture.height=Math.round(max*image.height/image.width);
      texture.getContext('2d').drawImage(image,0,0,texture.width,texture.height);
    }
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,texture);
    gl.generateMipmap(gl.TEXTURE_2D);
    const code = gl.getError();
    if (code !== gl.NO_ERROR) throw new Error('Globe texture upload failed ('+code+')');
    this.width = texture.width; this.height = texture.height;
    this.canvas.hidden = false;
  }
  async uploadReadyImage(image, inputBusy) {
    const {gl}=this;
    if(typeof createImageBitmap!=='function'||image.width>gl.getParameter(gl.MAX_TEXTURE_SIZE))return false;
    const bitmap=await createImageBitmap(image);
    let pending=null, fence=null, complete=false;
    const step=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    const restore=()=>{
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.image);
    };
    try {
      // Bitmap decoding/conversion can run while the interactive camera keeps
      // using the current texture. Only submit when the user is not moving it.
      while(inputBusy())await step(100);
      if(gl.isContextLost())return false;
      pending=gl.createTexture();
      if(!pending)return false;
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,pending);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      // Leave the previous texture on screen. Upload bounded strips, yielding
      // between them so an input received halfway through remains responsive.
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,bitmap.width,bitmap.height,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
      restore();
      const rows=384;
      for(let y=0;y<bitmap.height;y+=rows){
        while(inputBusy())await step(70);
        if(gl.isContextLost())return false;
        const portion=await createImageBitmap(bitmap,0,y,bitmap.width,Math.min(rows,bitmap.height-y));
        try {
          while(inputBusy())await step(70);
          if(gl.isContextLost())return false;
          gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,pending);
          gl.texSubImage2D(gl.TEXTURE_2D,0,0,y,gl.RGBA,gl.UNSIGNED_BYTE,portion);
          restore();
        } finally {portion.close();}
        await step(17);
      }
      while(inputBusy())await step(70);
      if(gl.isContextLost())return false;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D,pending);
      gl.generateMipmap(gl.TEXTURE_2D);
      fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
      gl.flush();
      restore();
      if(!fence)return false;
      // A zero-time wait leaves the browser free to receive input and paint.
      for(let i=0;i<160;i++){
        if(gl.isContextLost())return false;
        const state=gl.clientWaitSync(fence,0,0);
        if(state===gl.WAIT_FAILED)return false;
        if(state===gl.ALREADY_SIGNALED||state===gl.CONDITION_SATISFIED){complete=true;break;}
        await step(8);
      }
      if(!complete||gl.getError()!==gl.NO_ERROR)return false;
      while(inputBusy())await step(100);
      if(gl.isContextLost())return false;
      const old=this.image;
      this.image=pending;pending=null;
      this.width=image.width;this.height=image.height;
      restore();gl.deleteTexture(old);
      return true;
    } finally {
      if(fence)gl.deleteSync(fence);
      if(pending)gl.deleteTexture(pending);
      bitmap.close();
    }
  }
  draw(width, height, cx, cy, r, lon, lat, ratio, zoom=1, moving=false, active=moving) {
    const {gl, canvas, uniforms:u} = this;
    const w = Math.max(1,Math.round(width*ratio)), h = Math.max(1,Math.round(height*ratio));
    if (canvas.width !== w) canvas.width=w;
    if (canvas.height !== h) canvas.height=h;
    const xRatio=w/width,yRatio=h/height, m=lat*Math.PI/180;
    gl.viewport(0,0,w,h);
    gl.clearColor(0,0,0,0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(u.center,cx*xRatio,(height-cy)*yRatio);
    gl.uniform2f(u.pixelToSphere,1/(r*xRatio),1/(r*yRatio));
    gl.uniform2f(u.viewLat,Math.sin(m),Math.cos(m));
    gl.uniform1f(u.viewLon,.5+lon/360);
    const micro=this.ultra.view(width,height,cx,cy,r,lon,lat,zoom,moving);
    gl.uniform1i(u.regionalActive,micro.local ? 1 : 0);
    gl.uniform4f(u.regionalBox,...this.ultra.regionBox);
    canvas.setAttribute('data-pack-credited',String(micro.local && Boolean(this.ultra.custom)));
    canvas.setAttribute('data-eox-credited',String((micro.local&&!this.ultra.custom)||micro.web));
    gl.uniform1i(u.onlineActive,micro.web ? 1 : 0);
    canvas.setAttribute('data-ultra-state',micro.state);
    canvas.setAttribute('data-ultra-credited',String(micro.local||micro.web));
    canvas.setAttribute('data-ultra-requests',String(this.ultra.sent));
    canvas.setAttribute('data-ultra-visible',String(micro.visible));
    canvas.setAttribute('data-ultra-wanted',String(this.ultra.wanted.length));
    const count=this.detail.visible(width,height,cx,cy,r,lon,lat,zoom,active);
    gl.uniform1i(u.detailActive,zoom>=DETAIL_MIN_ZOOM && count>0 ? 1 : 0);
    canvas.setAttribute('data-detail-ready',String(count));
    canvas.setAttribute('data-detail-wanted',String(this.detail.want.length));
    canvas.setAttribute('data-detail-resident',String(this.detail.slots.filter(x=>x!==null).length));
    // The fragment shader samples terrain before discarding space to retain
    // its mip derivatives at the limb. Do not run it on the rest of the
    // rectangular viewport: clip the draw to the actual visible sphere.
    const bottom=(height-cy)*yRatio;
    const left=Math.max(0,Math.floor((cx-r)*xRatio)-2),right=Math.min(w,Math.ceil((cx+r)*xRatio)+2);
    const low=Math.max(0,Math.floor(bottom-r*yRatio)-2),high=Math.min(h,Math.ceil(bottom+r*yRatio)+2);
    if(right>left&&high>low){
      const clip=left>0||right<w||low>0||high<h;
      if(clip){gl.enable(gl.SCISSOR_TEST);gl.scissor(left,low,right-left,high-low);}
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
      if(clip)gl.disable(gl.SCISSOR_TEST);
    }
  }
}
