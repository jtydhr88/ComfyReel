import{c as e,r as t,t as n,v as r}from"./media-DOTZQZVJ.js";import{$n as i,er as a}from"./jobs-IAoV4P6W.js";var o=`#version 300 es
in vec2 pos;
out vec2 uv;
void main() { uv = vec2(pos.x * 0.5 + 0.5, 0.5 - pos.y * 0.5); gl_Position = vec4(pos, 0.0, 1.0); }`,s=`#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D photo, depth, mask, design;
uniform vec2 center, size, texel;
uniform float rotation, warp, median, hasDesign;
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
void main() {
  vec4 p = texture(photo, uv);
  color = p;
  if (hasDesign < 0.5) return;
  vec2 step = texel * 8.0;
  float dx = texture(depth, uv + vec2(step.x, 0.0)).r - texture(depth, uv - vec2(step.x, 0.0)).r;
  float dy = texture(depth, uv + vec2(0.0, step.y)).r - texture(depth, uv - vec2(0.0, step.y)).r;
  vec2 q = uv - warp * 0.5 * vec2(dx, dy) - center;
  float c = cos(-rotation), s = sin(-rotation);
  vec2 local = vec2(c * q.x - s * q.y, s * q.x + c * q.y) / size + 0.5;
  if (local.x < 0.0 || local.x > 1.0 || local.y < 0.0 || local.y > 1.0) return;
  vec4 d = texture(design, local);
  float shade = clamp(lum(p.rgb) / max(median, 0.05), 0.0, 1.6);
  float a = d.a * texture(mask, uv).r;
  color = vec4(mix(p.rgb, d.rgb * shade, a), p.a);
}`,c=[`photo`,`depth`,`mask`,`design`];function l(e,t,n){let r=e.createShader(t);if(e.shaderSource(r,n),e.compileShader(r),!e.getShaderParameter(r,e.COMPILE_STATUS))throw Error(e.getShaderInfoLog(r)??`shader failed`);return r}function u(e,t){let n=document.createElement(`canvas`);n.width=n.height=128;let r=n.getContext(`2d`,{willReadFrequently:!0});r.drawImage(e,0,0,128,128);let i=r.getImageData(0,0,128,128).data;r.drawImage(t,0,0,128,128);let a=r.getImageData(0,0,128,128).data,o=[];for(let e=0;e<i.length;e+=4)a[e]>128&&o.push((.299*i[e]+.587*i[e+1]+.114*i[e+2])/255);return o.sort((e,t)=>e-t),o.length?o[o.length>>1]:.5}var d=class{canvas;gl;program;textures={};loaded={};median=.5;designAspect=1;size=[1,1];constructor(e){this.canvas=e;let t=e.getContext(`webgl2`,{preserveDrawingBuffer:!0,premultipliedAlpha:!1});if(!t)throw Error(`WebGL2 is not available`);this.gl=t;let n=t.createProgram();t.attachShader(n,l(t,t.VERTEX_SHADER,o)),t.attachShader(n,l(t,t.FRAGMENT_SHADER,s)),t.linkProgram(n),this.program=n,t.bindBuffer(t.ARRAY_BUFFER,t.createBuffer()),t.bufferData(t.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),t.STATIC_DRAW);let r=t.getAttribLocation(n,`pos`);t.enableVertexAttribArray(r),t.vertexAttribPointer(r,2,t.FLOAT,!1,0,0)}async load(e){let n=this.gl,r=c.filter(t=>e[t]!==this.loaded[t]),i={};await Promise.all(r.filter(t=>e[t]).map(async n=>{i[n]=await t(e[n])}));for(let e of r){let t=i[e];if(!t){delete this.textures[e];continue}let r=this.textures[e]??n.createTexture();n.bindTexture(n.TEXTURE_2D,r),n.texImage2D(n.TEXTURE_2D,0,n.RGBA,n.RGBA,n.UNSIGNED_BYTE,t),n.texParameteri(n.TEXTURE_2D,n.TEXTURE_MIN_FILTER,n.LINEAR),n.texParameteri(n.TEXTURE_2D,n.TEXTURE_WRAP_S,n.CLAMP_TO_EDGE),n.texParameteri(n.TEXTURE_2D,n.TEXTURE_WRAP_T,n.CLAMP_TO_EDGE),this.textures[e]=r,e===`photo`&&(this.size=[t.naturalWidth,t.naturalHeight]),e===`design`&&(this.designAspect=t.naturalHeight/t.naturalWidth)}(i.photo||i.mask)&&(this.median=u(i.photo??await t(e.photo),i.mask??await t(e.mask))),this.loaded={...e}}draw(e){let{gl:t,program:n}=this;t.viewport(0,0,this.canvas.width,this.canvas.height),t.useProgram(n),c.forEach((e,r)=>{t.activeTexture(t.TEXTURE0+r),t.bindTexture(t.TEXTURE_2D,this.textures[e]??null),t.uniform1i(t.getUniformLocation(n,e),r)});let[r,i]=this.size;t.uniform2f(t.getUniformLocation(n,`center`),e.x,e.y),t.uniform2f(t.getUniformLocation(n,`size`),e.scale,e.scale*this.designAspect*r/i),t.uniform2f(t.getUniformLocation(n,`texel`),1/r,1/i),t.uniform1f(t.getUniformLocation(n,`rotation`),e.rotation),t.uniform1f(t.getUniformLocation(n,`warp`),e.warp),t.uniform1f(t.getUniformLocation(n,`median`),this.median),t.uniform1f(t.getUniformLocation(n,`hasDesign`),+!!this.textures.design),t.drawArrays(t.TRIANGLE_STRIP,0,4)}};async function f(e,t){let r=document.createElement(`canvas`),i=new d(r);return await i.load(e),[r.width,r.height]=i.size,i.draw(t),n(r)}function p(t){return{1:{class_type:`LoadImage`,inputs:{image:e(t)}},2:{class_type:`DepthAnythingV2Preprocessor`,inputs:{image:[`1`,0],ckpt_name:`depth_anything_v2_vitl.pth`,resolution:768}},3:{class_type:`PreviewImage`,inputs:{images:[`2`,0]}},4:{class_type:`LoadBackgroundRemovalModel`,inputs:{bg_removal_name:`birefnet.safetensors`}},5:{class_type:`RemoveBackground`,inputs:{bg_removal_model:[`4`,0],image:[`1`,0]}},6:{class_type:`MaskToImage`,inputs:{mask:[`5`,0]}},7:{class_type:`PreviewImage`,inputs:{images:[`6`,0]}}}}async function m(e){let t=await i(p(e)),[[n],[r]]=[await a(t,`3`),await a(t,`7`)];return{depth:n,mask:r}}async function h(e,t){return r(await f(e,t),`mockup.png`)}export{u as a,l as i,m as n,d as r,h as t};