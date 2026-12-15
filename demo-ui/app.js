const PAL = ["#2563eb","#f59e0b","#10b981","#ef4444","#8b5cf6","#06b6d4","#ec4899","#84cc16","#f97316","#64748b"];
const colour = pid => PAL[(pid - 1) % PAL.length];
const $ = id => document.getElementById(id);
const NS = "http://www.w3.org/2000/svg";
const el = (tag, attrs, text) => {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (text != null) e.textContent = text;
  return e;
};
const tip = $("tip");
function hover(node, html) {
  node.addEventListener("mousemove", ev => {
    tip.innerHTML = html; tip.style.display = "block";
    tip.style.left = Math.min(ev.clientX + 14, innerWidth - 250) + "px";
    tip.style.top = ev.clientY + 14 + "px";
  });
  node.addEventListener("mouseleave", () => tip.style.display = "none");
}

fetch("traces/index.json").then(r => r.json()).then(idx => {
  const ok = idx.filter(c => c.ok), bad = idx.filter(c => !c.ok);
  ok.sort((a, b) => b.segments - a.segments);   // richest trace first
  $("cfg").innerHTML = ok.map(c => `<option>${c.config}</option>`).join("");
  $("failed").textContent = bad.length ? "Did not run, not shown: " + bad.map(c => `${c.config} (${c.reason})`).join(", ") : "";
  const load = () => fetch(`traces/${$("cfg").value}.json`).then(r => r.json()).then(show);
  $("cfg").onchange = load;
  if (ok.length) load();
}).catch(() => {
  $("failed").textContent = "No traces yet. Run: python demo-ui/trace.py";
});

function show(t) {
  $("runmeta").textContent = `./os ${t.config}, exit ${t.rc}, ${t.seconds}s, ${t.ran_at}`;
  const peak = peaks(t);
  $("cards").innerHTML = [
    [t.cpus, "CPUs"], [t.processes.length, "Processes"],
    [t.segments.length, "Run segments"], [t.last_slot, "Time slots"],
  ].map(([n, s]) => `<div class="card"><b>${n}</b><span>${s}</span></div>`).join("");
  $("legend").innerHTML = t.processes.map(p => `<span><i style="background:${colour(p.pid)}"></i>PID ${p.pid} ${p.name} (prio ${p.prio})</span>`).join("");
  gantt(t); memory(t, peak);
}

function gantt(t) {
  const W = 1000, L = 56, T = 8, B = 34, row = 44, n = t.cpus, H = T + n * row + B, max = Math.max(t.last_slot, 1);
  const x = s => L + (W - L - 10) * s / max;
  const svg = el("svg", {viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Scheduler Gantt chart"});
  for (let c = 0; c < n; c++) {
    svg.append(el("text", {x: L - 8, y: T + c * row + row / 2 + 4, "text-anchor": "end", "font-size": 14, fill: "#16202e"}, "CPU " + c));
    svg.append(el("line", {x1: L, x2: W - 10, y1: T + (c + 1) * row, y2: T + (c + 1) * row, stroke: "#e4e8ee"}));
  }
  const step = max > 40 ? 5 : max > 20 ? 2 : 1;
  for (let s = 0; s <= max; s += step) {
    svg.append(el("line", {x1: x(s), x2: x(s), y1: T, y2: T + n * row, stroke: "#f0f2f6"}));
    svg.append(el("text", {x: x(s), y: H - 12, "text-anchor": "middle", "font-size": 12, fill: "#6b7686"}, s));
  }
  const byPid = Object.fromEntries(t.processes.map(p => [p.pid, p]));
  for (const g of t.segments) {
    const p = byPid[g.pid] || {name: "?", prio: "?"}, w = Math.max(x(g.end) - x(g.start), x(0.9) - x(0));
    const r = el("rect", {class: "seg", x: x(g.start), y: T + g.cpu * row + 6, width: w - 1, height: row - 12, rx: 4, fill: colour(g.pid)});
    svg.append(r);
    if (w > 22) svg.append(el("text", {x: x(g.start) + w / 2, y: T + g.cpu * row + row / 2 + 5, "text-anchor": "middle", "font-size": 13, "font-weight": 700, fill: "#fff", "pointer-events": "none"}, g.pid));
    hover(r, `<b>PID ${g.pid} ${p.name}</b><br>Priority ${p.prio}<br>CPU ${g.cpu}, slots ${g.start} to ${g.end} (${g.end - g.start} slot${g.end - g.start === 1 ? "" : "s"})`);
  }
  $("gantt").replaceChildren(svg);
}

function peaks(t) {
  const held = {}, cur = {}, res = {};
  for (const e of t.memory_events) {
    const k = e.pid + ":" + e.region, r = res[e.pid] ||= {allocs: 0, frees: 0, peak: 0, now: 0};
    cur[e.pid] = (cur[e.pid] || 0) - (held[k] || 0) + e.bytes;
    if (e.bytes) { held[k] = e.bytes; r.allocs++; } else { delete held[k]; r.frees++; }
    r.now = cur[e.pid]; r.peak = Math.max(r.peak, r.now);
  }
  return res;
}

function memory(t, peak) {
  const pids = Object.keys(peak).map(Number).sort((a, b) => a - b), byPid = Object.fromEntries(t.processes.map(p => [p.pid, p]));
  if (!pids.length) {
    $("mem").innerHTML = '<p class="meta">This trace has no allocation or free lines, so there is no memory data to show.</p>';
    $("memtab").innerHTML = ""; return;
  }
  // bytes held per process after each event, sampled once per slot (last event of the slot wins)
  const held = {}, per = Object.fromEntries(pids.map(p => [p, Array(t.last_slot + 1).fill(0)]));
  const evBySlot = {};
  for (const e of t.memory_events) (evBySlot[e.slot] ||= []).push(e);
  let state = Object.fromEntries(pids.map(p => [p, 0]));
  for (let s = 0; s <= t.last_slot; s++) {
    for (const e of evBySlot[s] || []) {
      const k = e.pid + ":" + e.region;
      state[e.pid] += e.bytes - (held[k] || 0);
      if (e.bytes) held[k] = e.bytes; else delete held[k];
    }
    for (const p of pids) per[p][s] = state[p];
  }
  const W = 1000, H = 300, L = 60, T = 10, B = 34, max = Math.max(1, ...Array.from({length: t.last_slot + 1}, (_, s) => pids.reduce((a, p) => a + per[p][s], 0)));
  const x = s => L + (W - L - 10) * s / Math.max(t.last_slot, 1), y = v => T + (H - T - B) * (1 - v / max);
  const svg = el("svg", {viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Memory allocated per process"});
  for (let i = 0; i <= 4; i++) {
    const v = max * i / 4;
    svg.append(el("line", {x1: L, x2: W - 10, y1: y(v), y2: y(v), stroke: "#e4e8ee"}));
    svg.append(el("text", {x: L - 8, y: y(v) + 4, "text-anchor": "end", "font-size": 12, fill: "#6b7686"}, Math.round(v) + " B"));
  }
  const step = t.last_slot > 40 ? 5 : t.last_slot > 20 ? 2 : 1;
  for (let s = 0; s <= t.last_slot; s += step) svg.append(el("text", {x: x(s), y: H - 12, "text-anchor": "middle", "font-size": 12, fill: "#6b7686"}, s));
  const base = Array(t.last_slot + 1).fill(0);
  for (const p of pids) {
    const top = per[p].map((v, s) => base[s] + v);
    let d = "";
    for (let s = 0; s <= t.last_slot; s++) d += (s ? `H${x(s)}V${y(top[s])}` : `M${x(0)} ${y(top[0])}`);   // step-after path
    d += `V${y(base[t.last_slot])}`;
    for (let s = t.last_slot; s >= 1; s--) d += `V${y(base[s - 1])}H${x(s - 1)}`;
    const path = el("path", {d: d + "Z", fill: colour(p), opacity: 0.85});
    const info = byPid[p] ? `${byPid[p].name}, prio ${byPid[p].prio}` : "";
    hover(path, `<b>PID ${p}</b> ${info}<br>peak ${peak[p].peak} B, ends at ${peak[p].now} B`);
    svg.append(path);
    top.forEach((v, s) => base[s] = v);
  }
  $("mem").replaceChildren(svg);
  $("memtab").innerHTML = "<tr><th>Process</th><th>Allocs</th><th>Frees</th><th>Peak bytes</th><th>Bytes at end</th></tr>" +
    pids.map(p => `<tr><td><i style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${colour(p)};margin-right:8px"></i>PID ${p} ${byPid[p] ? byPid[p].name : ""}</td><td>${peak[p].allocs}</td><td>${peak[p].frees}</td><td>${peak[p].peak}</td><td>${peak[p].now}</td></tr>`).join("");
}
