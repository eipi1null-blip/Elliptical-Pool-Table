(function () {
  "use strict";

  const canvas = document.getElementById("scene");
  const ctx = canvas.getContext("2d");
  const controls = {
    adjustTable: document.getElementById("adjustTable"),
    adjustTarget: document.getElementById("adjustTarget"),
    moveBall: document.getElementById("moveBall"),
    adjustDirection: document.getElementById("adjustDirection"),
    showFocus: document.getElementById("showFocus"),
    showPath: document.getElementById("showPath"),
    showTangent: document.getElementById("showTangent"),
    showNormal: document.getElementById("showNormal")
  };
  const shootButton = document.getElementById("shootButton");
  const resetButton = document.getElementById("resetButton");

  const defaults = {
    ellipse: { cx: 0, cy: 0, a: 3.55, b: 2.18, angle: -0.2 },
    ball: { x: 0.38, y: -0.58 },
    target: { x: 2.22, y: 0.62 },
    direction: -0.15
  };
  const targetRadius = 0.22;

  let ellipse = { ...defaults.ellipse };
  let ball = { ...defaults.ball };
  let target = { ...defaults.target };
  let direction = defaults.direction;
  let activeDrag = null;
  let pixelRatio = 1;
  let view = null;
  let animation = null;

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    pixelRatio = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(rect.width * pixelRatio));
    canvas.height = Math.max(1, Math.round(rect.height * pixelRatio));
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    draw();
  }

  function updateView() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    view = {
      width,
      height,
      cx: width * 0.51,
      cy: height * 0.52,
      scale: Math.min(width / 8.7, height / 6.5)
    };
  }

  function toScreen(point) {
    return {
      x: view.cx + point.x * view.scale,
      y: view.cy - point.y * view.scale
    };
  }

  function fromScreen(point) {
    return {
      x: (point.x - view.cx) / view.scale,
      y: (view.cy - point.y) / view.scale
    };
  }

  function rotate(point, angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return { x: point.x * c - point.y * s, y: point.x * s + point.y * c };
  }

  function toLocal(point) {
    return rotate({ x: point.x - ellipse.cx, y: point.y - ellipse.cy }, -ellipse.angle);
  }

  function toWorld(local) {
    const rotated = rotate(local, ellipse.angle);
    return { x: ellipse.cx + rotated.x, y: ellipse.cy + rotated.y };
  }

  function isInsideEllipse(point, margin = 0) {
    const local = toLocal(point);
    const a = Math.max(0.2, ellipse.a - margin);
    const b = Math.max(0.2, ellipse.b - margin);
    return local.x * local.x / (a * a) + local.y * local.y / (b * b) <= 1;
  }

  function clampToEllipse(point, margin = 0.16) {
    const local = toLocal(point);
    const a = Math.max(0.35, ellipse.a - margin);
    const b = Math.max(0.35, ellipse.b - margin);
    const value = local.x * local.x / (a * a) + local.y * local.y / (b * b);
    if (value <= 1) {
      return point;
    }
    const factor = 1 / Math.sqrt(value);
    return toWorld({ x: local.x * factor, y: local.y * factor });
  }

  function ellipsePoint(theta) {
    return toWorld({ x: ellipse.a * Math.cos(theta), y: ellipse.b * Math.sin(theta) });
  }

  function directionVector() {
    return { x: Math.cos(direction), y: Math.sin(direction) };
  }

  function cueHandle() {
    const unit = directionVector();
    return { x: ball.x - unit.x * 0.72, y: ball.y - unit.y * 0.72 };
  }

  function tableHandles() {
    return [
      { type: "major", point: ellipsePoint(0) },
      { type: "minor", point: ellipsePoint(Math.PI / 2) },
      { type: "rotate", point: ellipsePoint(Math.PI / 5) }
    ];
  }

  function foci() {
    const c = Math.sqrt(Math.max(0, ellipse.a * ellipse.a - ellipse.b * ellipse.b));
    return [toWorld({ x: -c, y: 0 }), toWorld({ x: c, y: 0 })];
  }

  function firstImpact(origin, unit) {
    const localOrigin = toLocal(origin);
    const localUnit = rotate(unit, -ellipse.angle);
    const qa = (localUnit.x * localUnit.x) / (ellipse.a * ellipse.a) + (localUnit.y * localUnit.y) / (ellipse.b * ellipse.b);
    const qb = 2 * ((localOrigin.x * localUnit.x) / (ellipse.a * ellipse.a) + (localOrigin.y * localUnit.y) / (ellipse.b * ellipse.b));
    const qc = (localOrigin.x * localOrigin.x) / (ellipse.a * ellipse.a) + (localOrigin.y * localOrigin.y) / (ellipse.b * ellipse.b) - 1;
    const disc = qb * qb - 4 * qa * qc;
    if (disc < 0 || qa === 0) {
      return null;
    }
    const sqrtDisc = Math.sqrt(disc);
    const candidates = [(-qb - sqrtDisc) / (2 * qa), (-qb + sqrtDisc) / (2 * qa)].filter((t) => t > 0.0001);
    if (candidates.length === 0) {
      return null;
    }
    const t = Math.min(...candidates);
    const point = { x: origin.x + unit.x * t, y: origin.y + unit.y * t };
    return { point, distance: t };
  }

  function normalAt(point) {
    const local = toLocal(point);
    return normalize(rotate({ x: local.x / (ellipse.a * ellipse.a), y: local.y / (ellipse.b * ellipse.b) }, ellipse.angle));
  }

  function pathGeometry() {
    const unit = directionVector();
    const impact = firstImpact(ball, unit);
    if (!impact) {
      return null;
    }
    const firstPocket = targetHitOnSegment(ball, impact.point);
    if (firstPocket) {
      return { unit, impact: impact.point, normal: null, reflected: null, second: null, pocket: firstPocket };
    }
    const normal = normalAt(impact.point);
    const dot = unit.x * normal.x + unit.y * normal.y;
    const reflected = normalize({ x: unit.x - 2 * dot * normal.x, y: unit.y - 2 * dot * normal.y });
    const second = firstImpact({ x: impact.point.x + reflected.x * 0.01, y: impact.point.y + reflected.y * 0.01 }, reflected);
    const secondEnd = second ? second.point : { x: impact.point.x + reflected.x * 5, y: impact.point.y + reflected.y * 5 };
    const secondPocket = targetHitOnSegment(impact.point, secondEnd);
    return { unit, impact: impact.point, normal, reflected, second: second ? second.point : null, pocket: secondPocket };
  }

  function targetHitOnSegment(start, end) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared < 0.0001) return null;
    const t = clamp(((target.x - start.x) * dx + (target.y - start.y) * dy) / lengthSquared, 0, 1);
    const closest = { x: start.x + dx * t, y: start.y + dy * t };
    const distance = Math.hypot(target.x - closest.x, target.y - closest.y);
    if (distance > targetRadius) return null;
    return {
      point: { ...target },
      segmentStart: start,
      distanceFromStart: Math.hypot(target.x - start.x, target.y - start.y)
    };
  }

  function normalize(vector) {
    const length = Math.hypot(vector.x, vector.y) || 1;
    return { x: vector.x / length, y: vector.y / length };
  }

  function draw() {
    updateView();
    ctx.clearRect(0, 0, view.width, view.height);
    drawTable();
    if (controls.showFocus.checked) drawFoci();
    const geometry = pathGeometry();
    if (controls.showPath.checked && geometry) drawPath(geometry);
    if (controls.showTangent.checked && geometry && geometry.normal) drawTangent(geometry.impact);
    if (controls.showNormal.checked && geometry && geometry.normal) drawNormal(geometry.impact);
    drawBalls(geometry);
    drawHandles();
  }

  function drawTable() {
    ctx.save();
    ctx.translate(toScreen({ x: ellipse.cx, y: ellipse.cy }).x, toScreen({ x: ellipse.cx, y: ellipse.cy }).y);
    ctx.rotate(-ellipse.angle);
    ctx.scale(ellipse.a * view.scale, ellipse.b * view.scale);
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fillStyle = "#39a668";
    ctx.fill();
    ctx.lineWidth = 7 / Math.max(ellipse.a * view.scale, ellipse.b * view.scale);
    ctx.strokeStyle = "#f08b1a";
    ctx.stroke();
    ctx.restore();
  }

  function drawFoci() {
    foci().forEach((point) => drawBall(point, "#34363b", 15));
  }

  function drawPath(geometry) {
    ctx.save();
    ctx.strokeStyle = "rgba(44, 52, 56, 0.7)";
    ctx.lineWidth = 4;
    ctx.setLineDash([10, 10]);
    if (geometry.pocket && geometry.pocket.segmentStart === ball) {
      drawSegment(ball, geometry.pocket.point);
      ctx.restore();
      return;
    }
    drawSegment(ball, geometry.impact);
    if (geometry.pocket) {
      drawSegment(geometry.impact, geometry.pocket.point);
      ctx.restore();
      return;
    }
    if (geometry.second) {
      drawSegment(geometry.impact, geometry.second);
    } else {
      drawSegment(geometry.impact, {
        x: geometry.impact.x + geometry.reflected.x * 5,
        y: geometry.impact.y + geometry.reflected.y * 5
      });
    }
    ctx.restore();
    drawBall(geometry.impact, "#6d3aa0", 12);
  }

  function drawTangent(point) {
    const n = normalAt(point);
    const tangent = { x: -n.y, y: n.x };
    drawInfiniteLine(point, tangent, "rgba(44, 52, 56, 0.6)", [9, 8]);
  }

  function drawNormal(point) {
    drawInfiniteLine(point, normalAt(point), "rgba(20, 20, 20, 0.8)", [6, 8]);
  }

  function drawInfiniteLine(point, unit, color, dash) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.setLineDash(dash);
    drawSegment({ x: point.x - unit.x * 7, y: point.y - unit.y * 7 }, { x: point.x + unit.x * 7, y: point.y + unit.y * 7 });
    ctx.restore();
  }

  function drawBalls(geometry) {
    const animated = animation ? animationPoint(geometry) : null;
    drawTargetHole();
    if (!animation || !animation.sunk) {
      drawBall(animated || ball, "#ffffff", animation && animation.sinkingRadius ? animation.sinkingRadius : 16, "#111111");
    }
    const handle = cueHandle();
    ctx.save();
    ctx.strokeStyle = "#b72760";
    ctx.lineWidth = 5;
    drawSegment(ball, handle);
    ctx.restore();
    drawBall(handle, "#f23d46", 16, "#7d1e27");
  }

  function drawTargetHole() {
    const screen = toScreen(target);
    ctx.save();
    ctx.beginPath();
    ctx.arc(screen.x, screen.y, 18, 0, Math.PI * 2);
    ctx.fillStyle = "#22172c";
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = "#6d3aa0";
    ctx.stroke();
    ctx.restore();
  }

  function drawHandles() {
    if (controls.adjustTable.checked) {
      tableHandles().forEach((handle) => drawBall(handle.point, "#f23d46", handle.type === "rotate" ? 11 : 15, "#7d1e27"));
    }
  }

  function drawBall(point, fill, radius, stroke = "#111111") {
    const screen = toScreen(point);
    const gradient = ctx.createRadialGradient(screen.x - radius * 0.35, screen.y - radius * 0.35, radius * 0.1, screen.x, screen.y, radius);
    gradient.addColorStop(0, highlight(fill));
    gradient.addColorStop(1, fill);
    ctx.save();
    ctx.beginPath();
    ctx.arc(screen.x, screen.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = stroke;
    ctx.stroke();
    ctx.restore();
  }

  function highlight(color) {
    if (color === "#ffffff") return "#ffffff";
    if (color === "#34363b") return "#7c7f86";
    if (color === "#f23d46") return "#ff9197";
    return "#a77bd0";
  }

  function drawSegment(a, b) {
    const start = toScreen(a);
    const end = toScreen(b);
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
  }

  function animationPoint(geometry) {
    if (!geometry) return ball;
    const now = performance.now();
    const elapsed = now - animation.start;
    const firstLength = Math.hypot(geometry.impact.x - ball.x, geometry.impact.y - ball.y);
    if (geometry.pocket) {
      const firstPocket = geometry.pocket.segmentStart === ball;
      const prePocketLength = firstPocket ? 0 : firstLength;
      const pocketLength = geometry.pocket.distanceFromStart;
      const total = prePocketLength + pocketLength;
      const distance = Math.min(total, elapsed * 0.0032);
      if (distance >= total) {
        const sinkElapsed = elapsed - total / 0.0032;
        animation.sinkingRadius = Math.max(0, 16 * (1 - sinkElapsed / 360));
        if (animation.sinkingRadius <= 0) {
          animation.sunk = true;
          return target;
        }
        requestAnimationFrame(draw);
        return target;
      }
      requestAnimationFrame(draw);
      if (firstPocket) {
        return { x: ball.x + geometry.unit.x * distance, y: ball.y + geometry.unit.y * distance };
      }
      const remaining = distance - firstLength;
      if (remaining <= 0) {
        return { x: ball.x + geometry.unit.x * distance, y: ball.y + geometry.unit.y * distance };
      }
      return { x: geometry.impact.x + geometry.reflected.x * remaining, y: geometry.impact.y + geometry.reflected.y * remaining };
    }
    const secondEnd = geometry.second || { x: geometry.impact.x + geometry.reflected.x * 2.8, y: geometry.impact.y + geometry.reflected.y * 2.8 };
    const secondLength = Math.hypot(secondEnd.x - geometry.impact.x, secondEnd.y - geometry.impact.y);
    const total = firstLength + secondLength;
    const distance = Math.min(total, elapsed * 0.0032);
    if (distance >= total) {
      animation = null;
      return secondEnd;
    }
    requestAnimationFrame(draw);
    if (distance <= firstLength) {
      return { x: ball.x + geometry.unit.x * distance, y: ball.y + geometry.unit.y * distance };
    }
    const remaining = distance - firstLength;
    return { x: geometry.impact.x + geometry.reflected.x * remaining, y: geometry.impact.y + geometry.reflected.y * remaining };
  }

  function pointerPosition(event) {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function nearestDraggable(screen) {
    const candidates = [];
    if (controls.adjustTable.checked) {
      tableHandles().forEach((handle) => candidates.push({ kind: handle.type, point: handle.point }));
    }
    if (controls.adjustTarget.checked) {
      candidates.push({ kind: "target", point: target });
    }
    if (controls.moveBall.checked) {
      candidates.push({ kind: "ball", point: ball });
    }
    if (controls.adjustDirection.checked) {
      candidates.push({ kind: "direction", point: cueHandle() });
    }

    let best = null;
    let bestDistance = 30;
    candidates.forEach((candidate) => {
      const point = toScreen(candidate.point);
      const distance = Math.hypot(point.x - screen.x, point.y - screen.y);
      if (distance < bestDistance) {
        best = candidate.kind;
        bestDistance = distance;
      }
    });
    return best;
  }

  function startDrag(event) {
    const screen = pointerPosition(event);
    activeDrag = nearestDraggable(screen);
    if (!activeDrag) return;
    animation = null;
    canvas.setPointerCapture(event.pointerId);
    canvas.classList.add("dragging");
  }

  function moveDrag(event) {
    if (!activeDrag) return;
    const point = fromScreen(pointerPosition(event));
    if (activeDrag === "target") {
      target = clampToEllipse(point, 0.18);
    } else if (activeDrag === "ball") {
      ball = clampToEllipse(point, 0.18);
    } else if (activeDrag === "direction") {
      direction = Math.atan2(ball.y - point.y, ball.x - point.x);
    } else {
      adjustEllipse(activeDrag, point);
    }
    ball = clampToEllipse(ball, 0.18);
    target = clampToEllipse(target, 0.18);
    draw();
  }

  function adjustEllipse(kind, point) {
    const local = toLocal(point);
    if (kind === "major") {
      ellipse.a = clamp(Math.abs(local.x), 2.2, 4.3);
    } else if (kind === "minor") {
      ellipse.b = clamp(Math.abs(local.y), 1.25, Math.min(ellipse.a - 0.25, 3.1));
    } else if (kind === "rotate") {
      ellipse.angle = Math.atan2(point.y - ellipse.cy, point.x - ellipse.cx) - Math.PI / 5;
    }
  }

  function stopDrag(event) {
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
    activeDrag = null;
    canvas.classList.remove("dragging");
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function setMode(activeControl) {
    ["adjustTable", "adjustTarget", "moveBall", "adjustDirection"].forEach((key) => {
      if (key !== activeControl) controls[key].checked = false;
    });
  }

  ["adjustTable", "adjustTarget", "moveBall", "adjustDirection"].forEach((key) => {
    controls[key].addEventListener("change", () => {
      if (controls[key].checked) setMode(key);
      draw();
    });
  });

  ["showFocus", "showPath", "showTangent", "showNormal"].forEach((key) => {
    controls[key].addEventListener("change", draw);
  });

  shootButton.addEventListener("click", () => {
    animation = { start: performance.now() };
    draw();
  });

  resetButton.addEventListener("click", () => {
    ellipse = { ...defaults.ellipse };
    ball = { ...defaults.ball };
    target = { ...defaults.target };
    direction = defaults.direction;
    animation = null;
    controls.adjustTable.checked = false;
    controls.adjustTarget.checked = false;
    controls.moveBall.checked = false;
    controls.adjustDirection.checked = false;
    controls.showFocus.checked = false;
    controls.showPath.checked = false;
    controls.showTangent.checked = false;
    controls.showNormal.checked = false;
    draw();
  });

  canvas.addEventListener("pointerdown", startDrag);
  canvas.addEventListener("pointermove", moveDrag);
  canvas.addEventListener("pointerup", stopDrag);
  canvas.addEventListener("pointercancel", stopDrag);
  window.addEventListener("resize", resizeCanvas);
  if ("ResizeObserver" in window) {
    new ResizeObserver(resizeCanvas).observe(canvas);
  }

  resizeCanvas();
}());
