import {test} from "node:test";
import assert from "node:assert/strict";
import {createSimulator, openingHours, type Options, type Reading, type Truth} from "./engine.ts";
import {SENSORS, FAULT_RATES, alwaysOn} from "./sensors.ts";

const NO_FAULT = Object.fromEntries(Object.keys(FAULT_RATES).map((k) => [k, 0])) as typeof FAULT_RATES;

function run(days: number, options: Options = {}, from = "2026-03-02T00:00:00Z") {
  const tick = createSimulator(options);
  const readings: Reading[] = [];
  const truth: Truth[] = [];
  for (let i = 0; i < days * 1440; i++) {
    const out = tick(new Date(Date.parse(from) + i * 60_000));
    readings.push(...out.readings);
    truth.push(...out.truth);
  }
  return {readings, truth};
}

test("même graine, même sortie", () => {
  assert.deepEqual(run(2, {seed: 7}), run(2, {seed: 7}));
  assert.notDeepEqual(run(2, {seed: 7}).readings, run(2, {seed: 8}).readings);
});

test("horaires de Paris, heure d'été comprise, fermé le lundi", () => {
  assert.equal(openingHours(new Date("2026-01-06T07:00:00Z")).open, true);
  assert.equal(openingHours(new Date("2026-07-07T06:00:00Z")).open, true);
  assert.equal(openingHours(new Date("2026-07-07T18:00:00Z")).open, false);
  assert.equal(openingHours(new Date("2026-01-05T11:00:00Z")).open, false);
});

test("sans panne : volumes exacts, bornes tenues, rien hors horaires", () => {
  const {readings, truth} = run(70, {rates: NO_FAULT});
  assert.equal(truth.filter((t) => t.type === "fault").length, 0);
  assert.equal(readings.length, 4 * 70 * 1440 + 6 * 60 * 720);
  for (const r of readings) {
    const sensor = SENSORS.find((s) => s.id === r.sensorId)!;
    if (!alwaysOn(sensor)) assert.ok(openingHours(new Date(r.ts)).open, `${r.sensorId} ${r.ts}`);
    if (sensor.kind === "cold") assert.ok(r.value > 0 && r.value < 8, `${r.sensorId} ${r.value}`);
    if (sensor.kind === "cellar") {
      assert.ok(r.value >= 12 && r.value <= 20 && r.humidity! >= 50 && r.humidity! <= 70);
    }
    if (sensor.kind === "scale") assert.ok(r.value >= 0 && r.value <= sensor.capacity);
    if (sensor.kind === "rfid") assert.ok(Number.isInteger(r.value) && r.value >= 0 && r.value <= 200);
  }
});

test("sans panne : pas 15 minutes de suite au-dessus de 4 °C", () => {
  const streak: Record<string, number> = {};
  for (const r of run(365, {rates: NO_FAULT}).readings.filter((r) => /^T[123]$/.test(r.sensorId))) {
    streak[r.sensorId] = r.value > 4 ? (streak[r.sensorId] ?? 0) + 1 : 0;
    assert.ok(streak[r.sensorId] < 15, `${r.sensorId} ${r.ts}`);
  }
});

test("une balance ne remonte que sur une livraison", () => {
  const {readings, truth} = run(70, {rates: NO_FAULT});
  const delivered = new Set(truth.filter((t) => t.kind === "delivery").map((t) => `${t.sensorId} ${t.ts}`));
  assert.ok(delivered.size > 0);
  for (const sensor of SENSORS.filter((s) => s.kind === "scale")) {
    const own = readings.filter((r) => r.sensorId === sensor.id);
    own.slice(1).forEach((r, i) => {
      if (r.value > own[i].value + sensor.step * 1.5) assert.ok(delivered.has(`${r.sensorId} ${r.ts}`), r.ts);
    });
  }
});

test("chaque panne forcée figure au corrigé et se voit dans les mesures", () => {
  const from = "2026-03-03T11:00:00Z";
  const force = (fault: keyof typeof FAULT_RATES) =>
    run(5 / 1440, {rates: NO_FAULT, forced: [{sensorId: "B2", fault}]}, from);
  const b2 = (out: ReturnType<typeof run>) => out.readings.filter((r) => r.sensorId === "B2");

  for (const fault of ["missing", "spike", "duplicate", "reorder", "mute"] as const) {
    assert.ok(force(fault).truth.some((t) => t.sensorId === "B2" && t.kind === fault), fault);
  }
  assert.equal(b2(force("mute")).length, 0);
  assert.equal(b2(force("missing")).length, 4);
  assert.equal(b2(force("duplicate")).length, 6);
  assert.ok(b2(force("spike"))[0].value > 60);
  const late = b2(force("reorder"));
  assert.ok(late[0].ts > late[1].ts);

  const drift = run(1, {rates: NO_FAULT, forced: [{sensorId: "T1", fault: "drift"}]}, from);
  assert.ok(drift.readings.filter((r) => r.sensorId === "T1").at(-1)!.value > 3.4);
  assert.ok(drift.truth.some((t) => t.kind === "drift"));
});
