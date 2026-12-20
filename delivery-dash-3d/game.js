/* ==========================================================================
   질주 배달 3D · DELIVERY DASH 3D — game.js
   손으로 쓴 최소 WebGL 렌더러(박스 하나로 모든 물체를 배치) + DOM HUD + Web Audio + 입력
   전방 = -z, 화면 오른쪽 = +x
   ========================================================================== */
(function () {
  'use strict';

  var CORE = window.DD3D_CORE;
  var CFG = CORE.CFG;

  /* ------------------------------------------------------------ 기본 유틸 */
  function $(id) { return document.getElementById(id); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  var _rgbCache = {};
  function rgb(hex) {
    var c = _rgbCache[hex];
    if (c) return c;
    var h = hex.charAt(0) === '#' ? hex.slice(1) : hex;
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    c = [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
    _rgbCache[hex] = c;
    return c;
  }
  function shade(c, k) { return [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)]; }
  function mixc(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }

  /* 정수 해시 (풍경을 z 위치만으로 결정적으로 생성) */
  function hash1(n) {
    var x = Math.imul(n | 0, 374761393) + 668265263 | 0;
    x = Math.imul(x ^ (x >>> 13), 1274126177);
    x = x ^ (x >>> 16);
    return (x >>> 0) / 4294967296;
  }
  function hash2(a, b) { return hash1((Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663)) | 0); }

  /* ------------------------------------------------------------ mat4 (열 우선) */
  var M4 = {
    perspective: function (o, fovy, aspect, near, far) {
      var f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
      o[0] = f / aspect; o[1] = 0; o[2] = 0; o[3] = 0;
      o[4] = 0; o[5] = f; o[6] = 0; o[7] = 0;
      o[8] = 0; o[9] = 0; o[10] = (far + near) * nf; o[11] = -1;
      o[12] = 0; o[13] = 0; o[14] = 2 * far * near * nf; o[15] = 0;
      return o;
    },
    lookAt: function (o, ex, ey, ez, cx, cy, cz, ux, uy, uz) {
      var zx = ex - cx, zy = ey - cy, zz = ez - cz;
      var zl = Math.sqrt(zx * zx + zy * zy + zz * zz) || 1;
      zx /= zl; zy /= zl; zz /= zl;
      var xx = uy * zz - uz * zy, xy = uz * zx - ux * zz, xz = ux * zy - uy * zx;
      var xl = Math.sqrt(xx * xx + xy * xy + xz * xz) || 1;
      xx /= xl; xy /= xl; xz /= xl;
      var yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
      o[0] = xx; o[1] = yx; o[2] = zx; o[3] = 0;
      o[4] = xy; o[5] = yy; o[6] = zy; o[7] = 0;
      o[8] = xz; o[9] = yz; o[10] = zz; o[11] = 0;
      o[12] = -(xx * ex + xy * ey + xz * ez);
      o[13] = -(yx * ex + yy * ey + yz * ez);
      o[14] = -(zx * ex + zy * ey + zz * ez);
      o[15] = 1;
      return o;
    },
    multiply: function (o, a, b) {
      var a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3],
          a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7],
          a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11],
          a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
      for (var i = 0; i < 4; i++) {
        var b0 = b[i * 4], b1 = b[i * 4 + 1], b2 = b[i * 4 + 2], b3 = b[i * 4 + 3];
        o[i * 4] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
        o[i * 4 + 1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
        o[i * 4 + 2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
        o[i * 4 + 3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
      }
      return o;
    },
    invert: function (o, a) {
      var a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3],
          a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7],
          a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11],
          a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
      var b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10,
          b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11,
          b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12,
          b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30,
          b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31,
          b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
      var det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
      if (!det) return o;
      det = 1 / det;
      o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
      o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
      o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
      o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
      o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
      o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
      o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
      o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
      o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
      o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
      o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
      o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
      o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
      o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
      o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
      o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
      return o;
    }
  };

  /* ------------------------------------------------------------ 회전 (3x3, 행 우선) */
  function mul3(a, b) {
    return [
      a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
      a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
      a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8]
    ];
  }
  function rotMat(ry, rx, rz) {
    var cy = Math.cos(ry), sy = Math.sin(ry), cx = Math.cos(rx), sx = Math.sin(rx), cz = Math.cos(rz), sz = Math.sin(rz);
    var Ry = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];
    var Rx = [1, 0, 0, 0, cx, -sx, 0, sx, cx];
    var Rz = [cz, -sz, 0, sz, cz, 0, 0, 0, 1];
    return mul3(Rz, mul3(Ry, Rx));
  }

  /* ------------------------------------------------------------ 박스 배치 빌더 */
  var CUBE_FACES = [
    { n: [1, 0, 0], v: [[0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5]] },
    { n: [-1, 0, 0], v: [[-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5]] },
    { n: [0, 1, 0], v: [[-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5]] },
    { n: [0, -1, 0], v: [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5]] },
    { n: [0, 0, 1], v: [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]] },
    { n: [0, 0, -1], v: [[0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5]] }
  ];
  var FACE_ORDER = [0, 1, 2, 0, 2, 3];

  function Batch(capFloats) {
    this.d = new Float32Array(capFloats);
    this.cap = capFloats;
    this.n = 0;
    this.blendStart = -1;
    this.xf = null;
    this.dropped = 0;
  }
  Batch.prototype.reset = function () { this.n = 0; this.blendStart = -1; this.xf = null; this.dropped = 0; };
  Batch.prototype.setXf = function (px, py, pz, m) {
    if (!m) { this.xf = null; return; }
    this.xf = { px: px, py: py, pz: pz, m: m };
  };
  Batch.prototype.vert = function (x, y, z, nx, ny, nz, c, a) {
    var d = this.d, i = this.n * 10;
    d[i] = x; d[i + 1] = y; d[i + 2] = z;
    d[i + 3] = nx; d[i + 4] = ny; d[i + 5] = nz;
    d[i + 6] = c[0]; d[i + 7] = c[1]; d[i + 8] = c[2]; d[i + 9] = a;
    this.n++;
  };
  Batch.prototype.pushBox = function (cx, cy, cz, sx, sy, sz, color, opt) {
    if ((this.n + 36) * 10 > this.cap) { this.dropped++; return; }
    var a = (opt && opt.a != null) ? opt.a : 1;
    if (a < 1 && this.blendStart < 0) this.blendStart = this.n;
    var unlit =!!(opt && opt.unlit);
    var xf = this.xf;
    for (var f = 0; f < 6; f++) {
      var face = CUBE_FACES[f];
      var nx = face.n[0], ny = face.n[1], nz = face.n[2];
      var vnx = nx, vny = ny, vnz = nz;
      if (xf) {
        var m = xf.m;
        vnx = m[0] * nx + m[1] * ny + m[2] * nz;
        vny = m[3] * nx + m[4] * ny + m[5] * nz;
        vnz = m[6] * nx + m[7] * ny + m[8] * nz;
      }
      if (unlit) { vnx = 0; vny = 0; vnz = 0; }
      for (var q = 0; q < 6; q++) {
        var v = face.v[FACE_ORDER[q]];
        var wx = cx + v[0] * sx, wy = cy + v[1] * sy, wz = cz + v[2] * sz;
        if (xf) {
          var rx = wx - xf.px, ry = wy - xf.py, rz = wz - xf.pz;
          var mm = xf.m;
          wx = xf.px + mm[0] * rx + mm[1] * ry + mm[2] * rz;
          wy = xf.py + mm[3] * rx + mm[4] * ry + mm[5] * rz;
          wz = xf.pz + mm[6] * rx + mm[7] * ry + mm[8] * rz;
        }
        this.vert(wx, wy, wz, vnx, vny, vnz, color, a);
      }
    }
  };
  /* 바닥 쿼드 (위쪽 +Y 면, z0 < z1) */
  Batch.prototype.pushFloor = function (x0, x1, z0, z1, y, color, opt) {
    if ((this.n + 6) * 10 > this.cap) { this.dropped++; return; }
    var a = (opt && opt.a != null) ? opt.a : 1;
    if (a < 1 && this.blendStart < 0) this.blendStart = this.n;
    var nx = 0, ny = 0, nz = 0;
    if (opt && opt.lit) { ny = 1; }
    this.vert(x0, y, z1, nx, ny, nz, color, a);
    this.vert(x1, y, z1, nx, ny, nz, color, a);
    this.vert(x1, y, z0, nx, ny, nz, color, a);
    this.vert(x0, y, z1, nx, ny, nz, color, a);
    this.vert(x1, y, z0, nx, ny, nz, color, a);
    this.vert(x0, y, z0, nx, ny, nz, color, a);
  };

  /* ------------------------------------------------------------ 팔레트 */
  var COL = {
    road: rgb('#8f99a8'),
    ground: rgb('#dcefd2'),
    sidewalk: rgb('#efe8d8'),
    curb: rgb('#d8d1c0'),
    line: rgb('#f8f8f2'),
    dash: rgb('#fcfcf7'),
    trunk: rgb('#9c7a54'),
    leafA: rgb('#67c27a'),
    leafB: rgb('#4fb36a'),
    leafC: rgb('#86d58f'),
    pole: rgb('#bcc5cf'),
    lamp: rgb('#fff2b8'),
    windowLit: rgb('#fff2c0'),
    windowGlass: rgb('#bfe2f5'),
    windowGlass2: rgb('#a9d6ee'),
    roof: rgb('#f4efe3'),
    shadow: rgb('#1f2d3d'),
    gatePickup: rgb('#ff7a2f'),
    gateDelivery: rgb('#1fae6a'),
    stripe: rgb('#ffffff'),
    cloud: rgb('#ffffff'),
    wheel: rgb('#2c3440'),
    glass: rgb('#a9d5ea'),
    glassLight: rgb('#d8eef9'),
    tail: rgb('#ff4d4f'),
    amber: rgb('#ffd23f'),
    scooter: rgb('#f6f2ea'),
    orange: rgb('#ff8a2b'),
    orangeLight: rgb('#ffb066'),
    jacket: rgb('#2eae86'),
    jacketDark: rgb('#249371'),
    pants: rgb('#3d4a5c'),
    helmet: rgb('#fff6e6'),
    dark: rgb('#2c3440'),
    lampWarm: rgb('#fff2a8'),
    label: rgb('#fff7e8')
  };
  var BLD_COLORS = ['#ffd6a5', '#ffe3a3', '#c7e9ff', '#d6f0e0', '#e8d9ff', '#ffd0d6', '#fff1c9', '#d9e7f7'].map(rgb);
  var AWNING_COLORS = ['#ff8a5c', '#ffb347', '#5cbfe8', '#7fd3a0', '#b79cf5', '#f58fb0'].map(rgb);

  /* ------------------------------------------------------------ 장면 만들기 */
  function buildBuilding(b, k, side) {
    var h1 = hash2(k * 17 + 3, side * 7 + 11);
    var h2 = hash2(k * 29 + 5, side * 13 + 1);
    var h3 = hash2(k * 41 + 9, side * 5 + 23);
    var h4 = hash2(k * 53 + 1, side * 3 + 17);
    var body = BLD_COLORS[Math.floor(h3 * BLD_COLORS.length) % BLD_COLORS.length];
    var height = 9 + Math.floor(h1 * 5.5) * 3.4;     // 9 ~ 26
    var len = 11.4 + h2 * 3.4;                        // 11.4 ~ 14.8
    var depth = 8 + h4 * 5;                           // 8 ~ 13
    var zc = k * 16 + 8 + (h4 - 0.5) * 1.2;
    var cx = side * (9.9 + depth * 0.5);

    b.pushBox(cx, height * 0.5 + 0.2, zc, depth, height, len, body);
    b.pushBox(cx, height + 0.42, zc, depth + 0.3, 0.46, len + 0.3, COL.roof);
    if (h2 > 0.42) {
      b.pushBox(cx + side * 1.6, height + 1.25, zc + (h1 - 0.5) * 4, 2.5, 1.3, 2.5, shade(body, 0.9));
    }
    // 1층 차양 · 진열창
    var awn = AWNING_COLORS[Math.floor(h1 * AWNING_COLORS.length) % AWNING_COLORS.length];
    b.pushBox(side * (9.9 - 0.36), 3.15, zc, 0.92, 0.26, len - 1.2, awn);
    b.pushBox(side * (9.9 - 0.03), 1.75, zc, 0.1, 1.9, len * 0.52, COL.windowGlass, { unlit: true });

    // 창문 (도로 쪽 면)
    var rows = Math.max(1, Math.floor((height - 3.8) / 3.1));
    for (var r = 0; r < rows; r++) {
      var wy = 5.4 + r * 3.1;
      if (wy > height - 1.0) break;
      for (var c = 0; c < 3; c++) {
        var wh = hash2(k * 71 + r * 7 + 1, c * 11 + side + 5);
        var wz = zc + (c - 1) * (len * 0.29);
        var wcol = wh < 0.3 ? COL.windowLit : (wh < 0.65 ? COL.windowGlass : COL.windowGlass2);
        b.pushBox(side * (9.9 - 0.03), wy, wz, 0.1, 1.5, 1.75, wcol, { unlit: true });
      }
    }
  }

  function buildTree(b, k, side) {
    var tz = k * 16 + 1.2;
    var tw = hash2(k * 19 + 3, side * 7 + 2);
    var tx = side * 7.9;
    var leaf = tw < 0.34 ? COL.leafA : (tw < 0.68 ? COL.leafB : COL.leafC);
    b.pushBox(tx, 1.32, tz, 0.34, 2.1, 0.34, COL.trunk);
    b.pushBox(tx, 3.15, tz, 1.9, 1.5, 1.9, leaf);
    b.pushBox(tx, 4.2, tz, 1.15, 0.9, 1.15, shade(leaf, 1.1));
  }

  function buildLight(b, k, side) {
    var lz = k * 24 + 5;
    b.pushBox(side * 6.98, 3.3, lz, 0.16, 6.4, 0.16, COL.pole);
    b.pushBox(side * 6.24, 6.46, lz, 1.6, 0.14, 0.14, COL.pole);
    b.pushBox(side * 5.52, 6.36, lz, 0.56, 0.18, 0.36, COL.lamp, { unlit: true });
  }

  function buildCar(b, c, state) {
    var col = rgb(c.color);
    var w = c.w, len = c.len;
    var cx = c.x, cz = c.z;
    var rearZ;
    if (c.kind === 'truck') {
      b.pushBox(cx, 1.6, cz + len * 0.13, w * 1.02, 2.35, len * 0.62, col);
      b.pushBox(cx, 2.82, cz + len * 0.13, w * 0.9, 0.12, len * 0.56, shade(col, 0.9));
      b.pushBox(cx, 1.1, cz - len * 0.335, w * 0.94, 1.65, len * 0.3, shade(col, 0.92));
      b.pushBox(cx, 1.62, cz - len * 0.49, w * 0.8, 0.5, 0.06, COL.glass, { unlit: true });
      rearZ = cz + len * 0.44 + 0.03;
    } else {
      b.pushBox(cx, 0.62, cz, w, 0.72, len, col);
      b.pushBox(cx, 1.2, cz + len * 0.04, w * 0.86, 0.5, len * 0.5, COL.glass, { unlit: true });
      b.pushBox(cx, 1.5, cz + len * 0.04, w * 0.8, 0.14, len * 0.4, col);
      b.pushBox(cx, 1.18, cz + len * 0.04 + len * 0.25 + 0.02, w * 0.72, 0.34, 0.06, COL.glassLight, { unlit: true });
      rearZ = cz + len * 0.5 + 0.03;
    }
    var wz = len * 0.31;
    for (var sx = -1; sx <= 1; sx += 2) {
      b.pushBox(cx + sx * (w * 0.5 - 0.06), 0.34, cz - wz, 0.24, 0.66, 0.78, COL.wheel);
      b.pushBox(cx + sx * (w * 0.5 - 0.06), 0.34, cz + wz, 0.24, 0.66, 0.78, COL.wheel);
    }
    // 뒷미등 (카메라 쪽)
    var ty = c.kind === 'truck' ? 0.78 : 0.74;
    b.pushBox(cx - w * 0.31, ty, rearZ, 0.4, 0.18, 0.06, COL.tail, { unlit: true });
    b.pushBox(cx + w * 0.31, ty, rearZ, 0.4, 0.18, 0.06, COL.tail, { unlit: true });
    // 차선 변경 깜빡이
    if (c.lc && (Math.floor(state.elapsed * 6) % 2) === 0) {
      var dir = (CFG.lanes[c.lc.to] - CFG.lanes[c.lc.from]) > 0 ? 1 : -1;
      b.pushBox(cx + dir * (w * 0.5 + 0.03), 0.98, cz + len * 0.42, 0.1, 0.22, 0.34, COL.amber, { unlit: true });
    }
  }

  function buildPlayer(b, state) {
    var p = state.player;
    if (p.invuln > 0 && (Math.floor(p.invuln * 14) % 2) === 0) return;   // 무적 깜빡임
    var m = rotMat(-p.lean * 0.1, 0, -p.lean * 0.3);
    b.setXf(p.x, 0.25, p.z, m);
    var x = p.x, z = p.z;
    // 바퀴
    b.pushBox(x, 0.3, z + 0.68, 0.24, 0.6, 0.62, COL.wheel);
    b.pushBox(x, 0.3, z - 0.68, 0.22, 0.6, 0.62, COL.wheel);
    // 차체 · 앞 펜더
    b.pushBox(x, 0.56, z - 0.02, 0.46, 0.28, 1.36, COL.scooter);
    b.pushBox(x, 0.68, z - 0.68, 0.3, 0.2, 0.66, COL.orange);
    // 핸들 기둥 · 바 · 헤드라이트
    b.pushBox(x, 0.94, z - 0.62, 0.14, 0.72, 0.14, COL.dark);
    b.pushBox(x, 1.26, z - 0.62, 0.62, 0.08, 0.08, COL.dark);
    b.pushBox(x, 1.04, z - 0.72, 0.2, 0.16, 0.08, COL.lampWarm, { unlit: true });
    // 배달 박스 (오렌지)
    b.pushBox(x, 1.14, z + 0.62, 0.66, 0.64, 0.66, COL.orange);
    b.pushBox(x, 1.49, z + 0.62, 0.72, 0.08, 0.72, COL.orangeLight);
    b.pushBox(x, 1.17, z + 0.965, 0.34, 0.22, 0.05, COL.label, { unlit: true });
    // 라이더
    b.pushBox(x, 1.34, z + 0.12, 0.44, 0.56, 0.34, COL.jacket);
    b.pushBox(x, 1.3, z - 0.36, 0.54, 0.12, 0.42, COL.jacketDark);
    b.pushBox(x, 0.82, z + 0.2, 0.42, 0.24, 0.4, COL.pants);
    b.pushBox(x, 1.78, z + 0.06, 0.36, 0.36, 0.36, COL.helmet);
    b.pushBox(x, 1.78, z - 0.13, 0.3, 0.12, 0.04, COL.dark, { unlit: true });
    b.pushBox(x, 1.78, z + 0.25, 0.3, 0.1, 0.04, COL.orange, { unlit: true });
    b.setXf(0, 0, 0, null);
  }

  function buildScene(b, state, cam) {
    var p = state.player;
    var pz = p.z;
    var zBehind = pz + 32;
    var zAhead = pz - 330;
    var i, k, side, sSide;

    /* 지면 · 도로 */
    b.pushFloor(-90, -CFG.roadHalfWidth, zAhead, zBehind, -0.02, COL.ground);
    b.pushFloor(CFG.roadHalfWidth, 90, zAhead, zBehind, -0.02, COL.ground);
    b.pushFloor(-CFG.roadHalfWidth, CFG.roadHalfWidth, zAhead, zBehind, 0.0, COL.road);
    b.pushFloor(-6.12, -5.98, zAhead, zBehind, 0.02, COL.line);
    b.pushFloor(5.98, 6.12, zAhead, zBehind, 0.02, COL.line);

    /* 차선 점선 */
    var d0 = Math.floor(zAhead / 8), d1 = Math.floor(zBehind / 8);
    for (i = d0; i <= d1; i++) {
      var dz = i * 8;
      for (k = -1; k <= 1; k++) {
        var lx = k * 3.2;
        b.pushFloor(lx - 0.075, lx + 0.075, dz, dz + 3.0, 0.02, COL.dash);
      }
    }

    /* 인도 · 연석 */
    var midZ = (zAhead + zBehind) / 2, spanZ = zBehind - zAhead;
    b.pushBox(-8.2, 0.1, midZ, 3.6, 0.2, spanZ, COL.sidewalk);
    b.pushBox(8.2, 0.1, midZ, 3.6, 0.2, spanZ, COL.sidewalk);
    b.pushBox(-6.48, 0.11, midZ, 0.16, 0.24, spanZ, COL.curb);
    b.pushBox(6.48, 0.11, midZ, 0.16, 0.24, spanZ, COL.curb);

    /* 건물 */
    var b0 = Math.floor(zAhead / 16) - 1, b1 = Math.floor(zBehind / 16) + 1;
    for (i = b0; i <= b1; i++) {
      buildBuilding(b, i, -1);
      buildBuilding(b, i, 1);
    }
    /* 가로수 */
    for (i = b0; i <= b1; i++) {
      buildTree(b, i, -1);
      buildTree(b, i, 1);
    }
    /* 가로등 */
    var l0 = Math.floor(zAhead / 24) - 1, l1 = Math.floor(zBehind / 24) + 1;
    for (i = l0; i <= l1; i++) {
      buildLight(b, i, -1);
      buildLight(b, i, 1);
    }
    /* 구름 */
    var c0 = Math.floor(zAhead / 140) - 1, c1 = Math.floor(zBehind / 140) + 1;
    for (i = c0; i <= c1; i++) {
      for (sSide = -1; sSide <= 1; sSide += 2) {
        var ch = hash2(i * 13 + 7, sSide * 5 + 3);
        if (ch < 0.28) continue;
        var cz2 = i * 140 + 30 + ch * 40;
        var cx2 = sSide * (36 + hash2(i * 7 + 1, sSide + 9) * 68);
        var cy2 = 50 + hash2(i * 11 + 3, sSide + 4) * 26;
        var cs = 0.8 + ch * 0.7;
        b.pushBox(cx2, cy2, cz2, 34 * cs, 4.4 * cs, 12 * cs, COL.cloud, { unlit: true });
        b.pushBox(cx2 + 8 * cs, cy2 + 3.1 * cs, cz2, 18 * cs, 3.8 * cs, 9 * cs, COL.cloud, { unlit: true });
        b.pushBox(cx2 - 10 * cs, cy2 - 1.4 * cs, cz2, 16 * cs, 2.8 * cs, 8 * cs, COL.cloud, { unlit: true });
      }
    }

    /* 게이트 */
    var g = state.gate;
    if (g) {
      var gcol = g.type === 'pickup' ? COL.gatePickup : COL.gateDelivery;
      var gx = g.x, gz = g.z;
      b.pushBox(gx - 1.72, 2.25, gz, 0.36, 4.5, 0.36, gcol);
      b.pushBox(gx + 1.72, 2.25, gz, 0.36, 4.5, 0.36, gcol);
      b.pushBox(gx - 1.72, 0.14, gz, 0.82, 0.28, 0.82, shade(gcol, 0.82));
      b.pushBox(gx + 1.72, 0.14, gz, 0.82, 0.28, 0.82, shade(gcol, 0.82));
      b.pushBox(gx, 4.68, gz, 4.2, 0.7, 0.56, gcol);
      b.pushBox(gx, 4.2, gz, 3.3, 0.18, 0.36, shade(gcol, 0.78));
      for (var st = -1; st <= 1; st++) {
        b.pushBox(gx + st * 1.25, 4.68, gz + 0.3, 0.5, 0.3, 0.06, COL.stripe, { unlit: true });
        b.pushBox(gx + st * 1.25, 4.68, gz - 0.3, 0.5, 0.3, 0.06, COL.stripe, { unlit: true });
      }
    }

    /* 차량 */
    for (i = 0; i < state.cars.length; i++) buildCar(b, state.cars[i], state);
    /* 스쿠터 */
    buildPlayer(b, state);

    /* ---------- 반투명 패스 (그림자 · 게이트 바닥 스트립) ---------- */
    for (i = 0; i < state.cars.length; i++) {
      var c = state.cars[i];
      b.pushFloor(c.x - c.w * 0.5 - 0.3, c.x + c.w * 0.5 + 0.3, c.z - c.len * 0.5 - 0.38, c.z + c.len * 0.5 + 0.38,
        0.035, COL.shadow, { a: 0.22 });
    }
    b.pushFloor(p.x - 0.62, p.x + 0.62, p.z - 1.1, p.z + 1.1, 0.036, COL.shadow, { a: 0.26 });
    if (g) {
      var gc = g.type === 'pickup' ? COL.gatePickup : COL.gateDelivery;
      b.pushFloor(g.x - CFG.gateHalfWidth, g.x + CFG.gateHalfWidth, g.z - 0.9, g.z + 0.9, 0.04, gc, { a: 0.34 });
      b.pushFloor(g.x - 0.14, g.x + 0.14, g.z + 0.9, g.z + 7.5, 0.03, gc, { a: 0.16 });
    }
  }

  /* ------------------------------------------------------------ WebGL 렌더러 */
  var VS_BOX = [
    'attribute vec3 aPos;',
    'attribute vec3 aNormal;',
    'attribute vec4 aColor;',
    'uniform mat4 uViewProj;',
    'uniform vec3 uCamPos;',
    'uniform float uFogStart;',
    'uniform float uFogEnd;',
    'uniform vec3 uLightDir;',
    'varying vec4 vColor;',
    'varying float vFog;',
    'void main() {',
    '  gl_Position = uViewProj * vec4(aPos, 1.0);',
    '  float nl = length(aNormal);',
    '  float light = 1.0;',
    '  if (nl > 0.5) {',
    '    vec3 N = aNormal / nl;',
    '    float ndl = max(dot(N, uLightDir), 0.0);',
    '    light = 0.64 + 0.36 * ndl;',
    '  }',
    '  float dist = distance(aPos, uCamPos);',
    '  float f = clamp((dist - uFogStart) / (uFogEnd - uFogStart), 0.0, 1.0);',
    '  vFog = f * f * (3.0 - 2.0 * f);',
    '  vColor = vec4(aColor.rgb * light, aColor.a);',
    '}'
  ].join('\n');
  var FS_BOX = [
    'precision highp float;',
    'uniform vec3 uFogColor;',
    'varying vec4 vColor;',
    'varying float vFog;',
    'void main() {',
    '  gl_FragColor = vec4(mix(vColor.rgb, uFogColor, vFog), vColor.a);',
    '}'
  ].join('\n');

  var VS_SKY = [
    'attribute vec2 aPos;',
    'varying vec2 vNdc;',
    'void main() { vNdc = aPos; gl_Position = vec4(aPos, 0.999, 1.0); }'
  ].join('\n');
  var FS_SKY = [
    'precision highp float;',
    'varying vec2 vNdc;',
    'uniform mat4 uInvViewProj;',
    'uniform vec3 uCamPos;',
    'uniform vec3 uTop;',
    'uniform vec3 uHorizon;',
    'uniform vec3 uSunColor;',
    'uniform vec3 uSunDir;',
    'void main() {',
    '  vec4 farP = uInvViewProj * vec4(vNdc, 1.0, 1.0);',
    '  vec3 dir = normalize(farP.xyz / farP.w - uCamPos);',
    '  float h = clamp(dir.y * 2.4, 0.0, 1.0);',
    '  vec3 col = mix(uHorizon, uTop, pow(h, 0.62));',
    '  float s = max(dot(dir, uSunDir), 0.0);',
    '  col += uSunColor * (smoothstep(0.9972, 0.9986, s) + pow(s, 80.0) * 0.28);',
    '  gl_FragColor = vec4(col, 1.0);',
    '}'
  ].join('\n');

  var BOX_CAP_FLOATS = 960000;         // 96,000 정점 (박스 2,600개+)
  var FOG_COLOR = [1.0, 0.914, 0.812]; // #ffe9cf 지평선 색과 같게
  var FOG_START = 60, FOG_END = 260;
  var LIGHT_DIR = (function () {
    var x = 0.42, y = 0.82, z = 0.38;
    var l = Math.sqrt(x * x + y * y + z * z);
    return [x / l, y / l, z / l];
  })();
  var SUN_DIR = (function () {
    var x = 0.42, y = 0.34, z = -0.84;
    var l = Math.sqrt(x * x + y * y + z * z);
    return [x / l, y / l, z / l];
  })();

  function createRenderer(canvas) {
    var opts = { antialias: true, alpha: false, depth: true, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' };
    var gl = null;
    try { gl = canvas.getContext('webgl2', opts); } catch (e) { gl = null; }
    if (!gl) { try { gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts); } catch (e2) { gl = null; } }
    if (!gl) return null;

    function compile(type, src) {
      var sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { gl.deleteShader(sh); return null; }
      return sh;
    }
    function link(vsSrc, fsSrc, attribs) {
      var vs = compile(gl.VERTEX_SHADER, vsSrc), fs = compile(gl.FRAGMENT_SHADER, fsSrc);
      if (!vs || !fs) return null;
      var p = gl.createProgram();
      gl.attachShader(p, vs); gl.attachShader(p, fs);
      for (var i = 0; i < attribs.length; i++) gl.bindAttribLocation(p, i, attribs[i]);
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { gl.deleteProgram(p); return null; }
      return p;
    }

    var boxProg = link(VS_BOX, FS_BOX, ['aPos', 'aNormal', 'aColor']);
    var skyProg = link(VS_SKY, FS_SKY, ['aPos']);
    if (!boxProg || !skyProg) return null;

    var boxU = {
      viewProj: gl.getUniformLocation(boxProg, 'uViewProj'),
      camPos: gl.getUniformLocation(boxProg, 'uCamPos'),
      fogStart: gl.getUniformLocation(boxProg, 'uFogStart'),
      fogEnd: gl.getUniformLocation(boxProg, 'uFogEnd'),
      lightDir: gl.getUniformLocation(boxProg, 'uLightDir'),
      fogColor: gl.getUniformLocation(boxProg, 'uFogColor')
    };
    var skyU = {
      invViewProj: gl.getUniformLocation(skyProg, 'uInvViewProj'),
      camPos: gl.getUniformLocation(skyProg, 'uCamPos'),
      top: gl.getUniformLocation(skyProg, 'uTop'),
      horizon: gl.getUniformLocation(skyProg, 'uHorizon'),
      sunColor: gl.getUniformLocation(skyProg, 'uSunColor'),
      sunDir: gl.getUniformLocation(skyProg, 'uSunDir')
    };

    var boxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, boxBuf);
    gl.bufferData(gl.ARRAY_BUFFER, BOX_CAP_FLOATS * 4, gl.DYNAMIC_DRAW);
    var skyBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

    var batch = new Batch(BOX_CAP_FLOATS);
    var res = { w: 0, h: 0, dpr: 0 };
    var vp = new Float32Array(16), view = new Float32Array(16), proj = new Float32Array(16), inv = new Float32Array(16);
    var info = { verts: 0, boxes: 0, drawCalls: 0, dropped: 0, time: 0 };

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.frontFace(gl.CCW);
    gl.clearColor(FOG_COLOR[0], FOG_COLOR[1], FOG_COLOR[2], 1);

    function resize() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var cw = canvas.clientWidth || window.innerWidth || 1;
      var ch = canvas.clientHeight || window.innerHeight || 1;
      var w = Math.max(1, Math.round(cw * dpr)), h = Math.max(1, Math.round(ch * dpr));
      if (w !== res.w || h !== res.h || dpr !== res.dpr) {
        canvas.width = w;
        canvas.height = h;
        res.w = w; res.h = h; res.dpr = dpr;
        gl.viewport(0, 0, w, h);
      }
    }

    function render(state, cam) {
      resize();
      if (res.w < 2 || res.h < 2) return info;
      batch.reset();
      buildScene(batch, state, cam);

      var aspect = res.w / res.h;
      M4.perspective(proj, cam.fov * Math.PI / 180, aspect, 0.4, 480);
      M4.lookAt(view, cam.x + cam.sx, cam.y + cam.sy, cam.z, cam.tx, cam.ty, cam.tz, 0, 1, 0);
      M4.multiply(vp, proj, view);
      M4.invert(inv, vp);
      var draws = 0;

      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      /* 하늘 */
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
      gl.depthMask(false);
      gl.useProgram(skyProg);
      gl.uniformMatrix4fv(skyU.invViewProj, false, inv);
      gl.uniform3f(skyU.camPos, cam.x, cam.y, cam.z);
      gl.uniform3f(skyU.top, 0.44, 0.76, 0.95);
      gl.uniform3f(skyU.horizon, 1.0, 0.914, 0.812);
      gl.uniform3f(skyU.sunColor, 1.0, 0.95, 0.72);
      gl.uniform3f(skyU.sunDir, SUN_DIR[0], SUN_DIR[1], SUN_DIR[2]);
      gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
      gl.disableVertexAttribArray(1);
      gl.disableVertexAttribArray(2);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      draws++;

      /* 박스 */
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.enable(gl.CULL_FACE);
      gl.useProgram(boxProg);
      gl.uniformMatrix4fv(boxU.viewProj, false, vp);
      gl.uniform3f(boxU.camPos, cam.x, cam.y, cam.z);
      gl.uniform1f(boxU.fogStart, FOG_START);
      gl.uniform1f(boxU.fogEnd, FOG_END);
      gl.uniform3f(boxU.lightDir, LIGHT_DIR[0], LIGHT_DIR[1], LIGHT_DIR[2]);
      gl.uniform3f(boxU.fogColor, FOG_COLOR[0], FOG_COLOR[1], FOG_COLOR[2]);
      gl.bindBuffer(gl.ARRAY_BUFFER, boxBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, batch.d.subarray(0, batch.n * 10));
      gl.enableVertexAttribArray(0);
      gl.enableVertexAttribArray(1);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 40, 12);
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 40, 24);

      var blendAt = batch.blendStart < 0 ? batch.n : batch.blendStart;
      if (blendAt > 0) {
        gl.drawArrays(gl.TRIANGLES, 0, blendAt);
        draws++;
      }
      if (batch.blendStart >= 0 && batch.n > batch.blendStart) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        gl.drawArrays(gl.TRIANGLES, batch.blendStart, batch.n - batch.blendStart);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
        draws++;
      }

      info.verts = batch.n;
      info.boxes = Math.round(batch.n / 36);
      info.drawCalls = draws;
      info.dropped = batch.dropped;

      api.vp = vp;
      api.cssW = canvas.clientWidth || window.innerWidth;
      api.cssH = canvas.clientHeight || window.innerHeight;
      api.pxW = res.w;
      api.pxH = res.h;
      return info;
    }

    var api = { gl: gl, render: render, resize: resize, info: info, vp: vp, cssW: 0, cssH: 0, pxW: 0, pxH: 0 };
    return api;
  }

  /* ------------------------------------------------------------ Web Audio 합성음 */
  var actx = null, master = null;

  function ensureAudio() {
    if (!actx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        actx = new AC();
        master = actx.createGain();
        master.gain.value = muted ? 0 : 0.5;
        master.connect(actx.destination);
      } catch (e) { actx = null; master = null; }
    }
    if (actx && actx.state === 'suspended') {
      try { actx.resume(); } catch (e) { /* 무시 */ }
    }
  }
  function tone(freq, dur, type, vol, delay, slideTo) {
    if (!actx || muted) return;
    try {
      var t0 = actx.currentTime + (delay || 0);
      var o = actx.createOscillator(), g = actx.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, t0);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(master);
      o.start(t0); o.stop(t0 + dur + 0.04);
    } catch (e) { /* 무시 */ }
  }
  function sfx(name) {
    if (!actx || muted) return;
    switch (name) {
      case 'start':
        tone(523, 0.1, 'sine', 0.35); tone(784, 0.16, 'sine', 0.35, 0.09);
        break;
      case 'pickup':
        tone(880, 0.12, 'sine', 0.5); tone(1320, 0.16, 'sine', 0.32, 0.08);
        break;
      case 'deliver':
        tone(659, 0.12, 'triangle', 0.45); tone(880, 0.12, 'triangle', 0.42, 0.07);
        tone(1319, 0.2, 'triangle', 0.38, 0.14); tone(1760, 0.22, 'sine', 0.24, 0.21);
        break;
      case 'miss':
        tone(240, 0.24, 'triangle', 0.42, 0, 130);
        break;
      case 'crash':
        tone(160, 0.34, 'sawtooth', 0.42, 0, 45); tone(70, 0.3, 'square', 0.2, 0, 40);
        break;
      case 'tick':
        tone(1400, 0.045, 'square', 0.2);
        break;
      case 'over':
        tone(523, 0.18, 'triangle', 0.4); tone(392, 0.18, 'triangle', 0.4, 0.17);
        tone(294, 0.2, 'triangle', 0.4, 0.34); tone(196, 0.42, 'triangle', 0.42, 0.52, 130);
        break;
      default: break;
    }
  }

  /* ------------------------------------------------------------ DOM · 상태 */
  var ui = {};
  var screen = 'home';           // 'home' | 'play' | 'over'
  var state = null;              // 진행 중/결과 게임 상태
  var demo = null;               // 홈 배경 데모 상태
  var paused = false;            // true 면 스텝 중단
  var manualPause = false;       // 일시정지 오버레이 표시 중
  var cam = { x: 0, y: 5.3, z: 9.4, tx: 0, ty: 1.35, tz: -16, fov: 60, sx: 0, sy: 0 };
  var renderer = null;
  var frames = 0, renderCount = 0, lastTs = 0;
  var lastRenderInfo = null;
  var lastToast = { text: '', kind: '', visible: false };
  var toastTimer = null;
  var muted = false;
  var best = { v: 1, best: 0, deliveries: 0 };

  var keys = {};
  var pointers = new Map();
  var ptr = { left: 0, right: 0, brake: 0 };
  var HOLD_CODES = { ArrowLeft: 1, ArrowRight: 1, ArrowDown: 1, KeyA: 1, KeyD: 1, KeyS: 1, Space: 1 };

  function cacheEls() {
    ui.app = $('app');
    ui.canvas = $('gl');
    ui.glFallback = $('gl-fallback');
    ui.hud = $('hud');
    ui.timeCard = $('time-card');
    ui.timeText = $('time-text');
    ui.timeFill = $('time-fill');
    ui.hearts = Array.prototype.slice.call(document.querySelectorAll('#hearts .heart'));
    ui.btnSound = $('btn-sound');
    ui.orderCard = $('order-card');
    ui.orderPhase = $('order-phase');
    ui.orderIcon = $('order-icon');
    ui.orderName = $('order-name');
    ui.orderLane = $('order-lane');
    ui.lanePips = Array.prototype.slice.call(document.querySelectorAll('#lane-guide i'));
    ui.statDeliver = $('stat-deliver');
    ui.statScore = $('stat-score');
    ui.statCombo = $('stat-combo');
    ui.statComboWrap = $('stat-combo-wrap');
    ui.hudStats = document.querySelector('.hud__stats');
    ui.gateLabel = $('gate-label');
    ui.gateLabelIcon = $('gate-label-icon');
    ui.gateLabelText = $('gate-label-text');
    ui.toast = $('toast');
    ui.controls = $('controls');
    ui.zoneLeft = $('zone-left');
    ui.zoneRight = $('zone-right');
    ui.brake = $('btn-brake');
    ui.screenHome = $('screen-home');
    ui.homeBest = $('home-best');
    ui.homeBestSub = $('home-best-sub');
    ui.btnStart = $('btn-start');
    ui.btnSoundHome = $('btn-sound-home');
    ui.screenOver = $('screen-over');
    ui.overTitle = $('over-title');
    ui.overSub = $('over-sub');
    ui.overDeliver = $('over-deliver');
    ui.overScore = $('over-score');
    ui.overBest = $('over-best');
    ui.overNew = $('over-new');
    ui.btnRetry = $('btn-retry');
    ui.btnHome = $('btn-home');
    ui.screenPause = $('screen-pause');
    ui.btnResume = $('btn-resume');
  }

  /* ------------------------------------------------------------ 저장 */
  function loadBest() {
    try {
      var raw = localStorage.getItem(CFG.saveKey);
      if (!raw) return { v: 1, best: 0, deliveries: 0 };
      var o = JSON.parse(raw);
      if (typeof o === 'number') return { v: 1, best: Math.max(0, Math.floor(o)), deliveries: 0 };
      return { v: 1, best: Math.max(0, Math.floor(+o.best || 0)), deliveries: Math.max(0, Math.floor(+o.deliveries || 0)) };
    } catch (e) { return { v: 1, best: 0, deliveries: 0 }; }
  }
  function saveBest() { try { localStorage.setItem(CFG.saveKey, JSON.stringify(best)); } catch (e) { /* 무시 */ } }
  function loadSettings() {
    try { var o = JSON.parse(localStorage.getItem(CFG.setKey) || '{}'); return { muted: !!o.muted }; }
    catch (e) { return { muted: false }; }
  }
  function saveSettings() { try { localStorage.setItem(CFG.setKey, JSON.stringify({ muted: !!muted })); } catch (e) { /* 무시 */ } }

  function setMuted(m) {
    muted = !!m;
    saveSettings();
    if (master) { try { master.gain.value = muted ? 0 : 0.5; } catch (e) { /* 무시 */ } }
    updateSoundButtons();
    return muted;
  }
  function updateSoundButtons() {
    var icon = muted ? '🔇' : '🔊';
    if (ui.btnSound) { ui.btnSound.textContent = icon; ui.btnSound.setAttribute('aria-pressed', muted ? 'true' : 'false'); }
    if (ui.btnSoundHome) { ui.btnSoundHome.textContent = icon; ui.btnSoundHome.setAttribute('aria-pressed', muted ? 'true' : 'false'); }
  }

  /* ------------------------------------------------------------ HUD 갱신 */
  function syncHud() {
    if (!state) return;
    var g = state.gate;
    ui.timeText.textContent = state.time.toFixed(1);
    ui.timeFill.style.width = clamp(state.time / CFG.startTime * 100, 0, 100).toFixed(1) + '%';
    ui.timeCard.classList.toggle('is-warn', state.time <= CFG.warnTime);
    for (var i = 0; i < ui.hearts.length; i++) ui.hearts[i].classList.toggle('is-on', i < state.hearts);
    if (g) {
      var isPickup = g.type === 'pickup';
      ui.orderPhase.textContent = isPickup ? '픽업' : '배달';
      ui.orderPhase.className = 'chip ' + (isPickup ? 'chip--pickup' : 'chip--delivery');
      ui.orderCard.dataset.phase = g.type;
      ui.orderIcon.textContent = g.icon;
      ui.orderName.textContent = g.name;
      ui.orderLane.textContent = (g.lane + 1) + '번 차로';
      for (var j = 0; j < ui.lanePips.length; j++) ui.lanePips[j].classList.toggle('is-on', j === g.lane);
      ui.gateLabel.dataset.type = g.type;
      ui.gateLabelIcon.textContent = g.icon;
      ui.gateLabelText.textContent = g.name;
    }
    ui.statDeliver.textContent = state.deliveries + '건';
    ui.statScore.textContent = state.score.toLocaleString('ko-KR');
    ui.statCombo.textContent = '×' + state.combo;
    ui.statComboWrap.classList.toggle('is-hot', state.combo >= 2);
  }

  function refreshHome() {
    ui.homeBest.textContent = best.best.toLocaleString('ko-KR') + '점';
    ui.homeBestSub.textContent = best.best > 0 ? ('최고 배달 ' + best.deliveries + '건') : '아직 기록이 없어요';
  }

  function hideToast() {
    if (ui.toast) ui.toast.classList.remove('is-on');
    lastToast.visible = false;
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
  }
  function showToast(text, kind) {
    var t = ui.toast;
    t.textContent = text;
    t.className = 'toast toast--' + kind + ' is-on';
    lastToast = { text: text, kind: kind, visible: true };
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      t.classList.remove('is-on');
      lastToast.visible = false;
      toastTimer = null;
    }, 1100);
  }

  /* 게이트 라벨: 3D 좌표를 화면 좌표로 투영 */
  function projectPoint(vp, x, y, z, W, H) {
    var cx = vp[0] * x + vp[4] * y + vp[8] * z + vp[12];
    var cy = vp[1] * x + vp[5] * y + vp[9] * z + vp[13];
    var cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
    if (cw <= 0.05) return null;
    var nx = cx / cw, ny = cy / cw;
    return { x: (nx * 0.5 + 0.5) * W, y: (1 - (ny * 0.5 + 0.5)) * H };
  }
  function hideGateLabel() { if (ui.gateLabel) ui.gateLabel.classList.add('is-off'); }

  function updateGateLabel() {
    if (!state || screen !== 'play' || !renderer || !state.gate) { hideGateLabel(); return; }
    var g = state.gate;
    var dist = state.player.z - g.z;
    if (dist < 4 || dist > 240) { hideGateLabel(); return; }
    var W = renderer.cssW, H = renderer.cssH;
    var pt = projectPoint(renderer.vp, g.x, 5.45, g.z, W, H);
    if (!pt) { hideGateLabel(); return; }
    if (pt.x < 34 || pt.x > W - 34 || pt.y < 0 || pt.y > H - 4) { hideGateLabel(); return; }
    var statsRect = ui.hudStats.getBoundingClientRect();
    var minY = statsRect.bottom + 38;
    var x = clamp(pt.x, 70, W - 70);
    var y = Math.max(pt.y, minY);
    ui.gateLabel.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px) translate(-50%, -100%)';
    ui.gateLabel.classList.remove('is-off');
  }

  /* ------------------------------------------------------------ 화면 전환 */
  function setScreen(name) {
    screen = name;
    ui.screenHome.classList.toggle('is-off', name !== 'home');
    ui.screenOver.classList.toggle('is-off', name !== 'over');
    ui.hud.classList.toggle('is-off', name !== 'play');
    ui.controls.classList.toggle('is-off', name !== 'play');
    if (name !== 'play') { hidePauseOverlay(); hideGateLabel(); }
  }
  function hidePauseOverlay() {
    manualPause = false;
    if (ui.screenPause) ui.screenPause.classList.add('is-off');
  }
  function showPauseOverlay() {
    if (screen !== 'play' || paused) return;
    paused = true;
    manualPause = true;
    clearInputs();
    ui.screenPause.classList.remove('is-off');
  }
  function resumeFromPause() {
    if (screen !== 'play') return;
    hidePauseOverlay();
    paused = false;
    lastTs = 0;
  }

  function goHome() {
    state = null;
    paused = false;
    hidePauseOverlay();
    demo = CORE.createDemo(((Math.random() * 4294967296) >>> 0) || 20261220);
    cam.x = demo.player.x; cam.y = 5.3; cam.z = demo.player.z + 9.4;
    cam.tx = demo.player.x; cam.ty = 1.35; cam.tz = demo.player.z - 16; cam.fov = 60;
    cam.sx = 0; cam.sy = 0;
    hideToast();
    refreshHome();
    setScreen('home');
  }

  function snapCamera() {
    var p = state.player;
    cam.x = p.x * 0.58; cam.y = 4.9; cam.z = p.z + 8.6;
    cam.tx = p.x * 0.72; cam.ty = 1.15; cam.tz = p.z - 14; cam.fov = 63.3;
    cam.sx = 0; cam.sy = 0;
  }

  function startGame(opts) {
    opts = opts || {};
    var seed = opts.seed != null ? (opts.seed >>> 0) : ((Math.random() * 4294967296) >>> 0);
    state = CORE.createState({ seed: seed, time: opts.time, hearts: opts.hearts });
    lastToast = { text: '', kind: '', visible: false };
    hideToast();
    hidePauseOverlay();
    setScreen('play');
    paused = !!opts.paused;
    lastTs = 0;
    snapCamera();
    syncHud();
    renderSync();
    if (!paused) {
      ensureAudio();
      sfx('start');
    }
    return snapshot();
  }

  /* ------------------------------------------------------------ 이벤트 처리 */
  function onGameOver(ev) {
    var isNew = state.score > best.best;
    if (isNew) {
      best = { v: 1, best: state.score, deliveries: state.deliveries };
      saveBest();
    }
    state.isNewBest = isNew;
    ui.overTitle.textContent = ev.reason === 'hearts' ? '배달 중단' : '시간 초과';
    ui.overSub.textContent = ev.reason === 'hearts'
      ? '하트를 모두 잃었어요. 차량을 조심하세요!'
      : '제한 시간이 끝났어요. 더 빠르게, 더 멀리!';
    ui.overDeliver.textContent = state.deliveries + '건';
    ui.overScore.textContent = state.score.toLocaleString('ko-KR');
    ui.overBest.textContent = best.best.toLocaleString('ko-KR');
    ui.overNew.classList.toggle('is-off', !isNew);
    refreshHome();
    hideToast();
    setScreen('over');
    sfx('over');
  }

  function handleEvents(ev) {
    for (var i = 0; i < ev.length; i++) {
      var e = ev[i];
      if (e.type === 'pickup') {
        showToast('픽업 성공! ' + e.name, 'pickup');
        sfx('pickup');
      } else if (e.type === 'deliver') {
        showToast('배달 완료! +' + e.gained + '점 · +' + e.bonusTime + '초', 'deliver');
        sfx('deliver');
      } else if (e.type === 'miss') {
        showToast('놓침! −' + e.penalty + '초', 'bad');
        sfx('miss');
      } else if (e.type === 'crash') {
        showToast('사고! −' + e.penalty + '초', 'bad');
        sfx('crash');
      } else if (e.type === 'tick') {
        sfx('tick');
      } else if (e.type === 'over') {
        onGameOver(e);
      }
    }
  }

  /* ------------------------------------------------------------ 카메라 · 렌더 */
  function updateCamera(st, isDemo, dt) {
    var p = st.player;
    var speedT = clamp((p.speed - 14) / (CFG.baseSpeedMax - 14), 0, 1);
    var fovT = isDemo ? 60 : (57 + 19 * speedT);
    var ex = isDemo ? p.x * 0.45 : p.x * 0.58;
    var ey = isDemo ? 5.3 : 4.9;
    var tx = isDemo ? p.x * 0.5 : p.x * 0.72;
    var ty = isDemo ? 1.35 : 1.15;
    var k = 1 - Math.exp(-dt * (isDemo ? 3 : 10));
    if (k > 1) k = 1;
    cam.x += (ex - cam.x) * k;
    cam.y += (ey - cam.y) * k;
    cam.z = p.z + (isDemo ? 9.4 : 8.6);
    cam.tx += (tx - cam.tx) * k;
    cam.ty += (ty - cam.ty) * k;
    cam.tz = p.z - (isDemo ? 16 : 14);
    cam.fov += (fovT - cam.fov) * (1 - Math.exp(-dt * 5));
    if (st.shake > 0) {
      var sh = st.shake * 0.55;
      cam.sx = (Math.random() - 0.5) * sh;
      cam.sy = (Math.random() - 0.5) * sh;
    } else { cam.sx = 0; cam.sy = 0; }
  }

  function draw(st) {
    if (!renderer) return;
    lastRenderInfo = renderer.render(st, cam);
    renderCount++;
  }
  function renderSync() {
    if (!state) return;
    draw(state);
    updateGateLabel();
  }

  function liveStep(dt, input, noRender) {
    if (!state || state.mode !== 'playing') return [];
    if (!(dt > 0)) dt = 0;
    if (dt > CFG.maxDt) dt = CFG.maxDt;
    var ev = CORE.step(state, dt, input || { steer: 0, brake: false });
    handleEvents(ev);
    if (screen === 'play') {
      syncHud();
      if (!noRender) {
        updateCamera(state, false, dt);
        draw(state);
        updateGateLabel();
      }
    }
    return ev;
  }

  /* ------------------------------------------------------------ 입력 */
  function recomputePointers() {
    ptr.left = 0; ptr.right = 0; ptr.brake = 0;
    pointers.forEach(function (name) { ptr[name]++; });
    ui.zoneLeft.classList.toggle('is-active', ptr.left > 0);
    ui.zoneRight.classList.toggle('is-active', ptr.right > 0);
    ui.brake.classList.toggle('is-active', ptr.brake > 0);
  }
  function clearInputs() {
    keys = {};
    pointers.clear();
    if (ui.zoneLeft) recomputePointers();
  }
  function currentInput() {
    if (screen !== 'play') return { steer: 0, brake: false };
    var left = ptr.left > 0 || !!keys.ArrowLeft || !!keys.KeyA;
    var right = ptr.right > 0 || !!keys.ArrowRight || !!keys.KeyD;
    var brake = ptr.brake > 0 || !!keys.ArrowDown || !!keys.KeyS || !!keys.Space;
    return { steer: (right ? 1 : 0) - (left ? 1 : 0), brake: brake };
  }

  function bindHold(el, name) {
    el.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      ensureAudio();
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
      pointers.set(e.pointerId, name);
      recomputePointers();
    });
    function release(e) {
      if (pointers.get(e.pointerId) === name) {
        pointers.delete(e.pointerId);
        recomputePointers();
      }
    }
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('lostpointercapture', release);
  }

  function bindUI() {
    ui.btnStart.addEventListener('click', function () { ensureAudio(); startGame({}); });
    ui.btnRetry.addEventListener('click', function () { ensureAudio(); startGame({}); });
    ui.btnHome.addEventListener('click', function () { goHome(); });
    ui.btnResume.addEventListener('click', function () { resumeFromPause(); });
    ui.btnSound.addEventListener('click', function () { ensureAudio(); setMuted(!muted); });
    ui.btnSoundHome.addEventListener('click', function () { ensureAudio(); setMuted(!muted); });

    bindHold(ui.zoneLeft, 'left');
    bindHold(ui.zoneRight, 'right');
    bindHold(ui.brake, 'brake');

    window.addEventListener('keydown', function (e) {
      if (screen === 'play') {
        if (HOLD_CODES[e.code]) {
          e.preventDefault();
          keys[e.code] = true;
          ensureAudio();
        } else if (e.code === 'Escape' && !paused) {
          showPauseOverlay();
        }
      }
      if (e.code === 'Enter' && screen === 'over' && !ui.screenOver.classList.contains('is-off')) {
        ensureAudio();
        startGame({});
      }
    });
    window.addEventListener('keyup', function (e) {
      if (HOLD_CODES[e.code]) keys[e.code] = false;
    });
    window.addEventListener('blur', clearInputs);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        if (screen === 'play' && !paused) showPauseOverlay();
        clearInputs();
      }
    });
    document.addEventListener('contextmenu', function (e) {
      if (screen === 'play') e.preventDefault();
    });
    window.addEventListener('resize', function () { if (renderer) renderer.resize(); });
    ui.canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); });
  }

  /* ------------------------------------------------------------ 메인 루프 */
  function frame(ts) {
    requestAnimationFrame(frame);
    if (!lastTs) lastTs = ts;
    var dt = (ts - lastTs) / 1000;
    lastTs = ts;
    if (!(dt > 0)) dt = 0;
    if (dt > CFG.maxDt) dt = CFG.maxDt;

    if (screen === 'home') {
      if (!demo) demo = CORE.createDemo(20261220);
      CORE.stepDemo(demo, dt);
      updateCamera(demo, true, dt);
      draw(demo);
    } else if (screen === 'play') {
      if (!paused && state) {
        liveStep(dt, currentInput());
      } else if (state) {
        updateCamera(state, false, dt);
        draw(state);
        updateGateLabel();
      }
    } else if (screen === 'over') {
      if (state) {
        updateCamera(state, false, dt);
        draw(state);
      }
    }
    frames++;
  }

  /* ------------------------------------------------------------ 테스트 훅 */
  function snapshot() {
    var out = {
      screen: screen,
      paused: paused,
      manualPause: manualPause,
      best: best.best,
      bestDeliveries: best.deliveries,
      muted: muted,
      toast: lastToast.text,
      toastKind: lastToast.kind,
      toastVisible: lastToast.visible,
      gateLabelVisible: ui.gateLabel ? !ui.gateLabel.classList.contains('is-off') : false,
      gateLabelText: ui.gateLabelText ? ui.gateLabelText.textContent : '',
      hud: {
        time: ui.timeText.textContent,
        warn: ui.timeCard.classList.contains('is-warn'),
        orderPhase: ui.orderPhase.textContent,
        orderName: ui.orderName.textContent,
        orderIcon: ui.orderIcon.textContent,
        orderLane: ui.orderLane.textContent,
        deliver: ui.statDeliver.textContent,
        score: ui.statScore.textContent,
        combo: ui.statCombo.textContent,
        heartsOn: ui.hearts.filter(function (h) { return h.classList.contains('is-on'); }).length,
        pipsOn: ui.lanePips.filter(function (p) { return p.classList.contains('is-on'); }).length,
        pipsOnIndex: ui.lanePips.findIndex(function (p) { return p.classList.contains('is-on'); })
      },
      over: {
        shown: !ui.screenOver.classList.contains('is-off'),
        title: ui.overTitle.textContent,
        sub: ui.overSub.textContent,
        deliver: ui.overDeliver.textContent,
        score: ui.overScore.textContent,
        best: ui.overBest.textContent,
        newBest: !ui.overNew.classList.contains('is-off')
      },
      frames: frames,
      renderCount: renderCount,
      render: lastRenderInfo ? { verts: lastRenderInfo.verts, boxes: lastRenderInfo.boxes, drawCalls: lastRenderInfo.drawCalls, dropped: lastRenderInfo.dropped } : null,
      glError: renderer ? renderer.gl.getError() : -1,
      hasRenderer: !!renderer
    };
    if (state) {
      var s = state;
      out.state = {
        mode: s.mode, time: s.time, hearts: s.hearts, deliveries: s.deliveries, score: s.score,
        combo: s.combo, maxCombo: s.maxCombo, phase: s.phase, overReason: s.overReason, isNewBest: s.isNewBest,
        gate: s.gate ? { type: s.gate.type, lane: s.gate.lane, x: s.gate.x, z: s.gate.z, name: s.gate.name, icon: s.gate.icon } : null,
        player: {
          x: s.player.x, z: s.player.z, speed: s.player.speed, steer: s.player.steer,
          lean: s.player.lean, invuln: s.player.invuln, crashSlow: s.player.crashSlow, brake: s.player.brake
        },
        cars: s.cars.length,
        stats: { pickups: s.stats.pickups, deliveries: s.stats.deliveries, misses: s.stats.misses, crashes: s.stats.crashes, missedPickups: s.stats.missedPickups, missedDeliveries: s.stats.missedDeliveries },
        elapsed: s.elapsed, distance: s.distance
      };
    }
    return out;
  }

  function rectOf(sel) {
    var e = document.querySelector(sel);
    if (!e) return null;
    var b = e.getBoundingClientRect();
    return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height };
  }
  function layoutInfo() {
    return {
      vw: window.innerWidth, vh: window.innerHeight,
      scrollW: document.documentElement.scrollWidth, scrollH: document.documentElement.scrollHeight,
      bodyScrollW: document.body.scrollWidth, bodyScrollH: document.body.scrollHeight,
      hudTop: rectOf('.hud__top'), timeCard: rectOf('#time-card'), hearts: rectOf('#hearts'), sound: rectOf('#btn-sound'),
      order: rectOf('#order-card'), stats: rectOf('.hud__stats'), brake: rectOf('#btn-brake'),
      zoneLeft: rectOf('#zone-left'), zoneRight: rectOf('#zone-right'), canvas: rectOf('#gl'),
      controlsTop: ui.controls.getBoundingClientRect().top,
      hudOff: ui.hud.classList.contains('is-off'),
      controlsOff: ui.controls.classList.contains('is-off'),
      brakeText: ui.brake.innerText,
      orderPhaseText: ui.orderPhase.textContent,
      orderLaneText: ui.orderLane.textContent
    };
  }
  function homeLayoutInfo() {
    return {
      vw: window.innerWidth, vh: window.innerHeight,
      scrollW: document.documentElement.scrollWidth, scrollH: document.documentElement.scrollHeight,
      top: rectOf('.home__top'), lead: rectOf('.home__lead'), card: rectOf('.home__card'),
      diff: rectOf('.diff-pill'), best: rectOf('.best'), start: rectOf('#btn-start'),
      howto: rectOf('.howto'), sound: rectOf('#btn-sound-home'),
      homeOff: ui.screenHome.classList.contains('is-off'),
      bestText: ui.homeBest.textContent, bestSub: ui.homeBestSub.textContent,
      startText: ui.btnStart.textContent
    };
  }
  function overLayoutInfo() {
    return {
      vw: window.innerWidth, vh: window.innerHeight,
      scrollW: document.documentElement.scrollWidth, scrollH: document.documentElement.scrollHeight,
      card: rectOf('.over__card'), title: rectOf('#over-title'), stats: rectOf('.over__stats'),
      retry: rectOf('#btn-retry'), home: rectOf('#btn-home'),
      overOff: ui.screenOver.classList.contains('is-off')
    };
  }

  function runSteps(seconds, input, dt, render) {
    var stepDt = dt || 1 / 60;
    var all = [];
    var left = seconds;
    var guard = 0;
    var skip = render !== true;
    while (left > 1e-9 && guard++ < 60000) {
      var d = Math.min(stepDt, left);
      var ev = liveStep(d, typeof input === 'function' ? input() : input, skip);
      if (skip && state) updateCamera(state, false, d);
      for (var i = 0; i < ev.length; i++) all.push(ev[i]);
      left -= d;
      if (!state || state.mode !== 'playing') break;
    }
    if (skip) {
      updateCamera(state, false, 0.016);
      renderSync();
    }
    return all;
  }

  function buildTestHooks() {
    return {
      core: CORE,
      cfg: CFG,
      start: function (opts) { return startGame(opts || {}); },
      snapshot: snapshot,
      step: function (dt, input, render) { return liveStep(dt == null ? 1 / 60 : dt, input || { steer: 0, brake: false }, render !== true); },
      run: function (seconds, input, dt, render) { return runSteps(seconds, input || { steer: 0, brake: false }, dt, render === true); },
      pause: function () { paused = true; },
      resume: function () { paused = false; hidePauseOverlay(); lastTs = 0; },
      goHome: function () { goHome(); return snapshot(); },
      setTime: function (t) { state.time = t; syncHud(); },
      setHearts: function (h) { state.hearts = h; syncHud(); },
      setDeliveries: function (n) { state.deliveries = n; syncHud(); },
      setCombo: function (n) { state.combo = n; syncHud(); },
      setScore: function (n) { state.score = n; syncHud(); },
      setPlayer: function (o) {
        if (o.x != null) state.player.x = o.x;
        if (o.z != null) state.player.z = o.z;
        if (o.speed != null) state.player.speed = o.speed;
        if (o.invuln != null) state.player.invuln = o.invuln;
        if (o.crashSlow != null) state.player.crashSlow = o.crashSlow;
        if (o.steer != null) state.player.steer = o.steer;
        snapCamera();
        syncHud();
        renderSync();
        return snapshot().state.player;
      },
      setGate: function (o) {
        o = o || {};
        var cur = state.gate || { type: 'pickup', lane: 0, x: CFG.lanes[0], z: state.player.z - 60, name: '테스트', icon: '🍗' };
        state.gate = {
          type: o.type || cur.type,
          lane: o.lane != null ? o.lane : cur.lane,
          x: o.x != null ? o.x : CFG.lanes[o.lane != null ? o.lane : cur.lane],
          z: o.z != null ? o.z : cur.z,
          name: o.name != null ? o.name : cur.name,
          icon: o.icon != null ? o.icon : cur.icon
        };
        syncHud();
        renderSync();
        return state.gate;
      },
      clearCars: function () { state.cars = []; state.spawnTimer = 999; renderSync(); return true; },
      spawnCar: function (o) {
        o = o || {};
        var lane = o.lane == null ? 0 : o.lane;
        var kind = o.kind || 'car';
        var len = kind === 'truck' ? CFG.truckLen : CFG.carLen;
        var w = kind === 'truck' ? CFG.truckW : CFG.carW;
        var h = kind === 'truck' ? CFG.truckH : CFG.carH;
        var car = {
          id: state.carSeq++, kind: kind, lane: lane,
          x: o.x != null ? o.x : CFG.lanes[lane],
          z: o.z != null ? o.z : state.player.z - 8,
          speed: o.speed != null ? o.speed : 10,
          w: w, len: len, h: h, color: o.color || '#ff7a5c',
          lc: null, lcTimer: o.lcTimer != null ? o.lcTimer : 999
        };
        state.cars.push(car);
        renderSync();
        return car.id;
      },
      cars: function () {
        if (!state) return [];
        return state.cars.map(function (c) {
          return {
            id: c.id, kind: c.kind, lane: c.lane, x: c.x, z: c.z, speed: c.speed,
            lc: c.lc ? { from: c.lc.from, to: c.lc.to, t: c.lc.t } : null
          };
        });
      },
      startLaneChange: function (id, toLane) {
        var c = null;
        for (var i = 0; i < state.cars.length; i++) if (state.cars[i].id === id) c = state.cars[i];
        if (!c) return false;
        return CORE.tryStartLaneChange(state, c, toLane);
      },
      render: function () { renderSync(); return lastRenderInfo; },
      pixels: function () {
        if (!renderer) return null;
        renderSync();
        var gl = renderer.gl;
        var w = renderer.pxW, h = renderer.pxH;
        function read(fx, fy) {
          var px = new Uint8Array(4);
          gl.readPixels(Math.floor(w * fx), Math.floor(h * fy), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          return [px[0], px[1], px[2]];
        }
        return {
          sky: read(0.5, 0.98), skyR: read(0.85, 0.97),
          road: read(0.5, 0.06), roadL: read(0.22, 0.08), roadR: read(0.78, 0.08),
          mid: read(0.5, 0.55), w: w, h: h, glError: gl.getError()
        };
      },
      layout: layoutInfo,
      homeLayout: homeLayoutInfo,
      overLayout: overLayoutInfo,
      storage: function () { return { best: localStorage.getItem(CFG.saveKey), set: localStorage.getItem(CFG.setKey) }; },
      setBestRaw: function (raw) { try { localStorage.setItem(CFG.saveKey, raw); } catch (e) {} best = loadBest(); refreshHome(); return best; },
      clearStorage: function () { try { localStorage.removeItem(CFG.saveKey); localStorage.removeItem(CFG.setKey); } catch (e) {} best = loadBest(); muted = false; refreshHome(); updateSoundButtons(); return true; },
      setMuted: function (m) { return setMuted(m); },
      hideToast: function () { hideToast(); },
      audioState: function () { return actx ? actx.state : 'none'; },
      camera: function () { return { x: cam.x, y: cam.y, z: cam.z, fov: cam.fov, tx: cam.tx, ty: cam.ty, tz: cam.tz }; },
      rendererInfo: function () { return renderer ? { pxW: renderer.pxW, pxH: renderer.pxH, cssW: renderer.cssW, cssH: renderer.cssH, verts: renderer.info.verts, boxes: renderer.info.boxes, drawCalls: renderer.info.drawCalls } : null; },
      isWebGL2: function () { return !!(renderer && typeof WebGL2RenderingContext !== 'undefined' && renderer.gl instanceof WebGL2RenderingContext); },
      pointerCounts: function () { return { left: ptr.left, right: ptr.right, brake: ptr.brake }; }
    };
  }

  /* ------------------------------------------------------------ 시작 */
  function init() {
    cacheEls();
    best = loadBest();
    muted = loadSettings().muted;
    renderer = createRenderer(ui.canvas);
    if (!renderer) ui.glFallback.classList.remove('is-off');
    bindUI();
    updateSoundButtons();
    refreshHome();
    demo = CORE.createDemo(20261220);
    cam.x = demo.player.x; cam.y = 5.3; cam.z = demo.player.z + 9.4;
    cam.tx = demo.player.x; cam.ty = 1.35; cam.tz = demo.player.z - 16; cam.fov = 60;
    window.DD3D_TEST = buildTestHooks();
    requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
