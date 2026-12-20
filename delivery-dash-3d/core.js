/* ==========================================================================
   질주 배달 3D · DELIVERY DASH 3D — core.js
   순수 게임 로직 (DOM · WebGL · Audio 없음). 브라우저와 자동 검증이 함께 쓴다.
   좌표: 도로는 -z 방향 일방통행(전방 = -z, 화면 오른쪽 = +x).
   차선 중심 x = [-4.8, -1.6, +1.6, +4.8] (왼쪽부터 1~4번 차로)
   ========================================================================== */
(function (global) {
  'use strict';

  var CFG = {
    saveKey: 'deliverydash3d.best.v1',
    setKey: 'deliverydash3d.set.v1',

    /* 도로 */
    lanes: [-4.8, -1.6, 1.6, 4.8],
    laneWidth: 3.2,
    roadHalfWidth: 6.4,
    clampX: 5.8,

    /* 판 */
    startTime: 40,
    startHearts: 3,
    warnTime: 10,

    /* 플레이어 */
    startX: -1.6,             // 2번 차로에서 출발
    baseSpeedStart: 20,       // m/s
    baseSpeedMax: 32,
    speedPerDelivery: 1.0,    // 배달 1건마다 +1 m/s (12건에 32)
    lowSpeed: 7.5,            // 브레이크·사고 감속 목표 속도
    accelUp: 7.0,             // m/s^2
    decelBrake: 30.0,
    decelCrash: 22.0,
    steerSpeed: 10.5,         // 좌우 최대 횡속도 m/s
    playerHalfW: 0.42,
    playerHalfL: 1.0,

    /* 게이트 */
    gateHalfWidth: 1.55,      // |x - gate.x| <= 1.55 이면 통과
    gateGapMin: 150,
    gateGapMax: 190,
    firstGateGap: 120,
    firstGateJitter: 15,

    /* 시간·점수 */
    timeBonusBase: 12,        // 첫 배달 +12초
    timeBonusStep: 0.5,       // 배달마다 -0.5초
    timeBonusMin: 4,          // 최소 +4초
    missTimePenalty: 4,
    crashTimePenalty: 3,
    crashSlowTime: 0.9,
    invulnTime: 1.2,
    comboBonusStep: 20,       // 콤보 보너스 = min(100, (콤보-1)*20)
    comboBonusCap: 100,
    timeBonusMul: 2,          // 남은 시간 보너스 = floor(남은 초) * 2
    pickupScore: 100,

    /* 교통 */
    carBaseCount: 12,
    carPerDelivery: 1.25,
    carMaxCount: 28,
    spawnAheadMin: 225,
    spawnAheadMax: 260,
    despawnBehind: 30,
    spawnGap: 20,
    fillGap: 16,
    fillStartGap: 40,
    carLen: 4.2, carW: 1.85, carH: 1.55,
    truckLen: 6.6, truckW: 2.3, truckH: 2.9,
    carSpeedMin: 9, carSpeedMax: 14,
    truckSpeedMin: 7, truckSpeedMax: 9.5,
    truckChance: 0.28,
    laneChangeBaseChance: 0.5,
    laneChangePerDelivery: 0.03,
    laneChangeChanceMax: 0.85,
    laneChangeTimerMin: 3.2,
    laneChangeTimerMax: 7.5,
    laneChangeDur: 1.3,
    laneChangeMinGap: 11,
    laneChangePlayerGap: 6,

    /* 스폰 간격 */
    spawnIntervalBase: 0.8,
    spawnIntervalPerDelivery: 0.035,
    spawnIntervalMin: 0.34,

    maxDt: 0.05
  };

  var PICKUPS = [
    { icon: '🍗', name: '치킨집' },
    { icon: '🍕', name: '피자집' },
    { icon: '🍜', name: '분식집' },
    { icon: '🧋', name: '카페' },
    { icon: '🍔', name: '햄버거집' },
    { icon: '🍣', name: '초밥집' },
    { icon: '🥟', name: '만두집' },
    { icon: '🍰', name: '케이크집' },
    { icon: '🌮', name: '타코집' },
    { icon: '🍱', name: '도시락집' }
  ];

  var DROPS = [
    { icon: '🏠', name: '행복빌라 302호' },
    { icon: '🏢', name: '한빛오피스텔 1204호' },
    { icon: '🏡', name: '초록마을 7단지' },
    { icon: '🏢', name: '미래타워 8층' },
    { icon: '🏠', name: '햇살빌라 201호' },
    { icon: '🏢', name: '별빛아파트 1103호' },
    { icon: '🏠', name: '민들레하우스 1동' },
    { icon: '🏢', name: '푸른마을 505호' },
    { icon: '🏠', name: '노을빌라 402호' },
    { icon: '🏢', name: '하늘채 907호' }
  ];

  var CAR_COLORS = [
    '#ff7a5c', '#ffc94d', '#5cb8f2', '#a584f5', '#4fd39a',
    '#ff9a4d', '#f4f7fa', '#8fa1b5', '#f06d8a', '#3fcf9f'
  ];
  var TRUCK_COLORS = ['#ffffff', '#e8f0f8', '#fff3d6', '#ffe1cc', '#e3f5ea'];

  /* ------------------------------------------------------------------ RNG */
  function rand(s) {
    s.rng = (s.rng + 0x6D2B79F5) | 0;
    var t = s.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function randRange(s, a, b) { return a + (b - a) * rand(s); }

  /* ------------------------------------------------------------- 난이도 곡선 */
  function baseSpeed(s) {
    return Math.min(CFG.baseSpeedMax, CFG.baseSpeedStart + s.deliveries * CFG.speedPerDelivery);
  }
  function targetCars(s) {
    return Math.min(CFG.carMaxCount, Math.round(CFG.carBaseCount + s.deliveries * CFG.carPerDelivery));
  }
  function spawnInterval(s) {
    return Math.max(CFG.spawnIntervalMin, CFG.spawnIntervalBase - s.deliveries * CFG.spawnIntervalPerDelivery);
  }
  function laneChangeChance(s) {
    return Math.min(CFG.laneChangeChanceMax, CFG.laneChangeBaseChance + s.deliveries * CFG.laneChangePerDelivery);
  }
  function laneChangeDelay(s) {
    var speedUp = 1 - 0.35 * Math.min(1, s.deliveries / 10);
    return randRange(s, CFG.laneChangeTimerMin, CFG.laneChangeTimerMax) * speedUp;
  }
  function timeBonusFor(deliveries) {
    return Math.max(CFG.timeBonusMin, CFG.timeBonusBase - CFG.timeBonusStep * (deliveries - 1));
  }
  function comboBonusFor(combo) {
    return Math.min(CFG.comboBonusCap, Math.max(0, (combo - 1) * CFG.comboBonusStep));
  }
  function laneNumber(x) {
    var n = Math.round((x - CFG.lanes[0]) / CFG.laneWidth) + 1;
    return Math.max(1, Math.min(4, n));
  }

  /* ------------------------------------------------------------- 게이트 생성 */
  function spawnGate(s, type, forbiddenLane, gapMin, gapMax) {
    var lane = Math.floor(rand(s) * 4);
    if (lane === forbiddenLane) lane = (lane + 1 + Math.floor(rand(s) * 3)) % 4;
    if (lane > 3) lane = 0;
    var z = s.player.z - randRange(s, gapMin == null ? CFG.gateGapMin : gapMin,
                                       gapMax == null ? CFG.gateGapMax : gapMax);
    var list, idx, lastKey = type === 'pickup' ? 'lastPickup' : 'lastDrop';
    if (type === 'pickup') {
      list = PICKUPS;
      idx = Math.floor(rand(s) * list.length);
      if (idx === s[lastKey]) idx = (idx + 1) % list.length;
    } else {
      list = DROPS;
      idx = Math.floor(rand(s) * list.length);
      if (idx === s[lastKey]) idx = (idx + 1) % list.length;
    }
    s[lastKey] = idx;
    var item = list[idx];
    s.gate = {
      type: type,
      lane: lane,
      x: CFG.lanes[lane],
      z: z,
      icon: item.icon,
      name: item.name
    };
    return s.gate;
  }

  /* ------------------------------------------------------------- 교통 */
  function laneBlocked(s, lane, z, gap, ignore) {
    for (var i = 0; i < s.cars.length; i++) {
      var c = s.cars[i];
      if (c === ignore) continue;
      var inLane = c.lane === lane || (c.lc && c.lc.to === lane);
      if (inLane && Math.abs(c.z - z) < gap) return true;
    }
    return false;
  }

  function spawnCarAt(s, lane, z, isFill) {
    var p = s.player;
    var gap = isFill ? CFG.fillGap : CFG.spawnGap;
    if (laneBlocked(s, lane, z, gap, null)) return null;
    // 플레이어 바로 앞·뒤 차선에 끼워 넣지 않는다
    if (Math.abs(z - p.z) < (isFill ? 26 : 15) && Math.abs(CFG.lanes[lane] - p.x) < 2.2) return null;
    var kind = rand(s) < CFG.truckChance ? 'truck' : 'car';
    var len = kind === 'truck' ? CFG.truckLen : CFG.carLen;
    var w = kind === 'truck' ? CFG.truckW : CFG.carW;
    var h = kind === 'truck' ? CFG.truckH : CFG.carH;
    var speed = kind === 'truck'
      ? randRange(s, CFG.truckSpeedMin, CFG.truckSpeedMax)
      : randRange(s, CFG.carSpeedMin, CFG.carSpeedMax);
    var colors = kind === 'truck' ? TRUCK_COLORS : CAR_COLORS;
    var color = colors[Math.floor(rand(s) * colors.length)];
    var car = {
      id: s.carSeq++,
      kind: kind,
      lane: lane,
      x: CFG.lanes[lane],
      z: z,
      speed: speed,
      w: w,
      len: len,
      h: h,
      color: color,
      lc: null,                                  // 차선 변경 중 { from, to, t, dur }
      lcTimer: laneChangeDelay(s)
    };
    s.cars.push(car);
    return car;
  }

  function tryStartLaneChange(s, car, targetLane) {
    if (targetLane < 0 || targetLane > 3 || targetLane === car.lane) return false;
    if (laneBlocked(s, targetLane, car.z, CFG.laneChangeMinGap, car)) return false;
    var p = s.player;
    if (Math.abs(p.z - car.z) < CFG.laneChangePlayerGap &&
        Math.abs(CFG.lanes[targetLane] - p.x) < 2.0) return false;
    car.lc = { from: car.lane, to: targetLane, t: 0, dur: CFG.laneChangeDur };
    return true;
  }

  function updateTraffic(s, dt, ev) {
    var p = s.player;
    var demo = s.mode === 'demo';

    // 스폰
    s.spawnTimer -= dt;
    if (s.spawnTimer <= 0) {
      s.spawnTimer = spawnInterval(s) * (0.7 + 0.6 * rand(s));
      var need = targetCars(s) - s.cars.length;
      if (demo) need = Math.max(need, 14 - s.cars.length);
      if (need > 0) {
        var tries = Math.min(4, need);
        var startLane = Math.floor(rand(s) * 4);
        for (var t = 0; t < tries; t++) {
          var lane = (startLane + t) % 4;
          var z = p.z - randRange(s, CFG.spawnAheadMin, CFG.spawnAheadMax);
          if (spawnCarAt(s, lane, z, false)) break;
        }
      }
    }

    // 주행 · 차선 변경
    for (var i = 0; i < s.cars.length; i++) {
      var c = s.cars[i];
      c.z -= c.speed * dt;
      if (c.lc) {
        c.lc.t += dt;
        var k = Math.min(1, c.lc.t / c.lc.dur);
        k = k * k * (3 - 2 * k);
        c.x = CFG.lanes[c.lc.from] + (CFG.lanes[c.lc.to] - CFG.lanes[c.lc.from]) * k;
        if (c.lc.t >= c.lc.dur) {
          c.lane = c.lc.to;
          c.x = CFG.lanes[c.lane];
          c.lc = null;
          c.lcTimer = laneChangeDelay(s);
        }
      } else {
        c.lcTimer -= dt;
        if (c.lcTimer <= 0) {
          c.lcTimer = laneChangeDelay(s);
          if (rand(s) < laneChangeChance(s)) {
            var dir = rand(s) < 0.5 ? -1 : 1;
            if (!tryStartLaneChange(s, c, c.lane + dir)) tryStartLaneChange(s, c, c.lane - dir);
          }
        }
      }
    }

    // 뒤로 멀어진 차 제거
    var alive = [];
    for (var j = 0; j < s.cars.length; j++) {
      if (s.cars[j].z < p.z + CFG.despawnBehind) alive.push(s.cars[j]);
    }
    s.cars = alive;
    if (ev) ev.carCount = s.cars.length;
  }

  function fillTraffic(s) {
    var guard = 0;
    var want = targetCars(s);
    while (s.cars.length < want && guard++ < 500) {
      var z = s.player.z - CFG.fillStartGap - rand(s) * (CFG.spawnAheadMax - CFG.fillStartGap);
      var lane = Math.floor(rand(s) * 4);
      spawnCarAt(s, lane, z, true);
    }
    s.spawnTimer = 0.5;
  }

  /* ------------------------------------------------------------- 상태 생성 */
  function createState(opts) {
    opts = opts || {};
    var seed = (opts.seed == null ? 20261220 : opts.seed) >>> 0;
    var s = {
      seed: seed,
      rng: seed | 0,
      mode: 'playing',                 // 'playing' | 'over' | 'demo'
      time: opts.time == null ? CFG.startTime : opts.time,
      hearts: opts.hearts == null ? CFG.startHearts : opts.hearts,
      deliveries: 0,
      score: 0,
      combo: 0,
      maxCombo: 0,
      phase: 'pickup',                 // 'pickup' | 'delivery'
      gate: null,
      player: {
        x: CFG.startX, z: 0, speed: CFG.baseSpeedStart,
        steer: 0, lean: 0, brake: false, invuln: 0, crashSlow: 0
      },
      cars: [],
      carSeq: 1,
      spawnTimer: 0.5,
      elapsed: 0,
      distance: 0,
      overReason: null,
      isNewBest: false,
      events: [],
      lastPickup: -1,
      lastDrop: -1,
      lastTickSec: 0,
      shake: 0,
      stats: { pickups: 0, deliveries: 0, misses: 0, crashes: 0, missedPickups: 0, missedDeliveries: 0 }
    };
    // 첫 픽업 게이트 (약 120~135m 앞)
    spawnGate(s, 'pickup', -1, CFG.firstGateGap, CFG.firstGateGap + CFG.firstGateJitter);
    fillTraffic(s);
    return s;
  }

  function createDemo(seed) {
    var s = createState({ seed: seed == null ? 20261220 : seed });
    s.mode = 'demo';
    s.gate = null;
    s.time = CFG.startTime;
    s.cars.length = 0;
    s.carSeq = 1;
    s.player.x = CFG.lanes[1];
    s.player.z = 0;
    s.player.speed = 15;
    var guard = 0;
    while (s.cars.length < 15 && guard++ < 500) {
      var z = s.player.z - 26 - rand(s) * 225;
      spawnCarAt(s, Math.floor(rand(s) * 4), z, true);
    }
    s.spawnTimer = 0.5;
    return s;
  }

  /* ------------------------------------------------------------- 게이트 통과 */
  function finish(s, reason, ev) {
    if (s.mode === 'over') return;
    s.mode = 'over';
    s.overReason = reason;
    ev.push({ type: 'over', reason: reason, deliveries: s.deliveries, score: s.score, maxCombo: s.maxCombo });
  }

  function passGate(s, ev) {
    var g = s.gate;
    if (g.type === 'pickup') {
      s.stats.pickups += 1;
      s.phase = 'delivery';
      spawnGate(s, 'delivery', g.lane);
      ev.push({
        type: 'pickup', icon: g.icon, name: g.name, lane: g.lane,
        nextLane: s.gate.lane, nextZ: s.gate.z
      });
    } else {
      s.deliveries += 1;
      s.stats.deliveries += 1;
      s.combo += 1;
      if (s.combo > s.maxCombo) s.maxCombo = s.combo;
      var timeLeft = s.time;
      var timeBonus = Math.floor(Math.max(0, timeLeft)) * CFG.timeBonusMul;
      var comboBonus = comboBonusFor(s.combo);
      var gained = CFG.pickupScore + comboBonus + timeBonus;
      s.score += gained;
      var bonusTime = timeBonusFor(s.deliveries);
      s.time += bonusTime;
      s.phase = 'pickup';
      var doneName = g.name, doneIcon = g.icon, doneLane = g.lane;
      spawnGate(s, 'pickup', doneLane);
      ev.push({
        type: 'deliver', icon: doneIcon, name: doneName, lane: doneLane,
        base: CFG.pickupScore, comboBonus: comboBonus, timeBonus: timeBonus, timeLeft: timeLeft,
        gained: gained, bonusTime: bonusTime, combo: s.combo,
        deliveries: s.deliveries, score: s.score, time: s.time,
        nextLane: s.gate.lane, nextZ: s.gate.z
      });
    }
  }

  function missGate(s, ev) {
    var g = s.gate;
    s.combo = 0;
    s.time -= CFG.missTimePenalty;
    s.stats.misses += 1;
    if (g.type === 'pickup') s.stats.missedPickups += 1; else s.stats.missedDeliveries += 1;
    s.phase = 'pickup';
    spawnGate(s, 'pickup', g.lane);
    ev.push({
      type: 'miss', missed: g.type, icon: g.icon, name: g.name,
      penalty: CFG.missTimePenalty, time: s.time,
      nextLane: s.gate.lane, nextZ: s.gate.z
    });
    if (s.time <= 0) {
      s.time = 0;
      finish(s, 'time', ev);
    }
  }

  function crash(s, car, ev) {
    var p = s.player;
    s.hearts -= 1;
    if (s.hearts < 0) s.hearts = 0;
    s.time -= CFG.crashTimePenalty;
    s.combo = 0;
    p.invuln = CFG.invulnTime;
    p.crashSlow = CFG.crashSlowTime;
    p.speed = Math.min(p.speed, CFG.lowSpeed + 1.5);
    s.shake = 0.45;
    s.stats.crashes += 1;
    if (s.time < 0) s.time = 0;
    ev.push({ type: 'crash', carId: car ? car.id : 0, hearts: s.hearts, time: s.time, penalty: CFG.crashTimePenalty });
    if (s.hearts <= 0) finish(s, 'hearts', ev);
    else if (s.time <= 0) { s.time = 0; finish(s, 'time', ev); }
  }

  /* ------------------------------------------------------------- 메인 스텝 */
  function step(s, dt, input) {
    var ev = [];
    s.events = ev;
    if (s.mode !== 'playing') return ev;
    if (!(dt > 0)) return ev;
    if (dt > CFG.maxDt) dt = CFG.maxDt;
    if (!input) input = {};
    var steerIn = Math.max(-1, Math.min(1, +input.steer || 0));
    var brake = !!input.brake;
    var p = s.player;

    /* 1. 제한시간 */
    var prevTime = s.time;
    s.time -= dt;
    if (s.time <= CFG.warnTime) {
      var a = Math.ceil(prevTime), b = Math.ceil(s.time);
      if (b < a && s.time > 0 && b <= CFG.warnTime) ev.push({ type: 'tick', sec: b });
    }
    if (s.time <= 0) {
      s.time = 0;
      finish(s, 'time', ev);
      return ev;
    }

    /* 2. 속도 (난이도 상승분 반영) */
    var base = baseSpeed(s);
    var target = brake ? CFG.lowSpeed : base;
    if (p.crashSlow > 0) {
      p.crashSlow = Math.max(0, p.crashSlow - dt);
      target = Math.min(target, CFG.lowSpeed);
    }
    if (p.speed < target) p.speed = Math.min(target, p.speed + CFG.accelUp * dt);
    else p.speed = Math.max(target, p.speed - (brake ? CFG.decelBrake : CFG.decelCrash) * dt);
    p.brake = brake;

    /* 3. 조향 · 전진 */
    p.steer += (steerIn - p.steer) * Math.min(1, dt * 14);
    p.lean += (p.steer - p.lean) * Math.min(1, dt * 10);
    var prevX = p.x, prevZ = p.z;
    p.x += p.steer * CFG.steerSpeed * dt;
    if (p.x < -CFG.clampX) p.x = -CFG.clampX;
    if (p.x > CFG.clampX) p.x = CFG.clampX;
    p.z -= p.speed * dt;
    s.distance += p.speed * dt;
    s.elapsed += dt;
    if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
    if (s.shake > 0) s.shake = Math.max(0, s.shake - dt);

    /* 4. 교통 */
    updateTraffic(s, dt, ev);

    /* 5. 차량 충돌 */
    if (p.invuln <= 0) {
      for (var i = 0; i < s.cars.length; i++) {
        var c = s.cars[i];
        if (Math.abs(c.x - p.x) < c.w * 0.5 + CFG.playerHalfW &&
            Math.abs(c.z - p.z) < c.len * 0.5 + CFG.playerHalfL) {
          crash(s, c, ev);
          break;
        }
      }
      if (s.mode !== 'playing') return ev;
    }

    /* 6. 게이트 통과 판정 */
    var g = s.gate;
    if (g && prevZ > g.z && p.z <= g.z) {
      var k = (prevZ - g.z) / (prevZ - p.z);
      var xc = prevX + (p.x - prevX) * k;
      if (Math.abs(xc - g.x) <= CFG.gateHalfWidth) passGate(s, ev);
      else missGate(s, ev);
    }
    return ev;
  }

  function stepDemo(s, dt) {
    if (!(dt > 0)) return;
    if (dt > CFG.maxDt) dt = CFG.maxDt;
    var p = s.player;
    s.elapsed += dt;
    p.z -= p.speed * dt;
    p.steer = Math.sin(s.elapsed * 0.42) * 0.55;
    p.x = CFG.lanes[1] + Math.sin(s.elapsed * 0.42) * 1.45;
    if (p.x < -5.4) p.x = -5.4;
    if (p.x > 5.4) p.x = 5.4;
    p.lean += (p.steer * 1.1 - p.lean) * Math.min(1, dt * 5);
    updateTraffic(s, dt, null);
  }

  global.DD3D_CORE = {
    CFG: CFG,
    PICKUPS: PICKUPS,
    DROPS: DROPS,
    CAR_COLORS: CAR_COLORS,
    TRUCK_COLORS: TRUCK_COLORS,
    createState: createState,
    createDemo: createDemo,
    step: step,
    stepDemo: stepDemo,
    baseSpeed: baseSpeed,
    targetCars: targetCars,
    spawnInterval: spawnInterval,
    laneChangeChance: laneChangeChance,
    timeBonusFor: timeBonusFor,
    comboBonusFor: comboBonusFor,
    laneNumber: laneNumber,
    tryStartLaneChange: tryStartLaneChange,
    spawnCarAt: spawnCarAt,
    laneBlocked: laneBlocked,
    rand: rand
  };
})(typeof window !== 'undefined' ? window : this);
