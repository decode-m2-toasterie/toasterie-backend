import {
  SENSORS, FAULT_RATES, OPENING, MINUTES_PER_DAY_OPEN, alwaysOn, type Sensor, type Fault,
} from "./sensors.ts";

export interface Reading {
  sensorId: string;
  ts: string;
  value: number;
  unit: string;
  battery: number;
  humidity?: number;
}

/** legit : événement normal qui ressemble à une panne. */
export interface Truth {
  sensorId: string;
  ts: string;
  type: "fault" | "legit";
  kind: string;
}

export interface Options {
  seed?: number;
  rates?: Record<Fault, number>;
  forced?: {sensorId: string, fault: Fault}[];
}

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clock = new Intl.DateTimeFormat("en-US", {
  timeZone: OPENING.timeZone, weekday: "short", hour: "2-digit", hourCycle: "h23",
});

export function openingHours(date: Date): {open: boolean, hour: number} {
  const parts = Object.fromEntries(clock.formatToParts(date).map((p) => [p.type, p.value]));
  const hour = Number(parts.hour);
  return {open: parts.weekday !== OPENING.closedDay && hour >= OPENING.from && hour < OPENING.to, hour};
}

const round = (n: number, step: number) => Number((Math.round(n / step) * step).toFixed(3));

function newState(sensor: Sensor, index: number, seed: number) {
  return {
    sensor,
    random: mulberry32(seed * 1000 + index),
    level: "start" in sensor ? sensor.start : 0,
    warmth: 0,
    battery: 100 - index * 3,
    muteLeft: 0,
    driftLeft: 0,
    drift: 0,
    deliveredOn: "",
    held: undefined as Reading | undefined,
  };
}

export function createSimulator({seed = 1, rates = FAULT_RATES, forced = []}: Options = {}) {
  const states = SENSORS.map((sensor, i) => newState(sensor, i, seed));
  const pending = [...forced];

  return function tick(date: Date): {readings: Reading[], truth: Truth[]} {
    const readings: Reading[] = [];
    const truth: Truth[] = [];
    const ts = date.toISOString();
    const minute = Math.floor(date.getTime() / 60_000);
    const {open, hour} = openingHours(date);

    for (const s of states) {
      const {sensor, random} = s;
      const note = (type: Truth["type"], kind: string) => truth.push({sensorId: sensor.id, ts, type, kind});
      const noise = (amplitude: number) => (random() * 2 - 1) * amplitude;

      if (!alwaysOn(sensor) && !open) {
        if (s.held) readings.push(s.held);
        s.held = undefined;
        continue;
      }

      let value: number;
      let humidity: number | undefined;
      let unit = "°C";

      if (sensor.kind === "cold") {
        s.warmth *= 0.8;
        if (open && random() < sensor.doorChance) {
          s.warmth = Math.min(s.warmth + 0.2 + random() * 0.3, 0.6);
          note("legit", "door");
        }
        const compressor = (minute % 30) / 30 * 0.4 - 0.2;
        const defrost = minute % 360 < 6 ? 2.5 : 0;
        if (defrost) note("legit", "defrost");
        value = sensor.setpoint + compressor + defrost + s.warmth + noise(0.1);
      } else if (sensor.kind === "cellar") {
        const season = Math.cos((date.getTime() / 86_400_000 - 200) / 365.25 * 2 * Math.PI);
        value = 16 + 3 * season + Math.sin(minute / 1440 * 2 * Math.PI) * 0.4 + noise(0.1);
        humidity = round(60 + 6 * season + noise(1.5), 0.1);
      } else {
        unit = sensor.kind === "scale" ? "kg" : "tags";
        const day = ts.slice(0, 10);
        if (hour === OPENING.from && s.deliveredOn !== day) {
          s.deliveredOn = day;
          if (s.level < sensor.restockBelow) {
            s.level += sensor.restockBy;
            note("legit", "delivery");
          }
        }
        if (sensor.kind === "scale") {
          const rush = hour >= 12 && hour < 14 ? 2.2 : 0.76;
          if (random() < 0.1) {
            const take = sensor.daily / (MINUTES_PER_DAY_OPEN * 0.1) * rush * (0.5 + random());
            s.level = Math.max(0, s.level - take);
          }
          value = Math.min(sensor.capacity, Math.max(0, s.level + noise(sensor.step / 2)));
        } else {
          if (random() < sensor.daily / MINUTES_PER_DAY_OPEN) s.level = Math.max(0, s.level - 1);
          value = s.level;
          if (value > 0 && random() < 0.015) {
            value -= 1;
            note("legit", "missed_read");
          }
        }
      }

      // Tirage systématique, pour garder la même suite aléatoire.
      const happens = (fault: Fault) => {
        const drawn = random() < rates[fault];
        const i = pending.findIndex((f) => f.sensorId === sensor.id && f.fault === fault);
        if (i >= 0) pending.splice(i, 1);
        return drawn || i >= 0;
      };

      s.battery -= 100 / (200 * 1440);
      if (s.battery <= 0) s.battery = 100;

      if (alwaysOn(sensor) && happens("drift") && s.driftLeft === 0) s.driftLeft = 2 * 1440;
      if (s.driftLeft > 0) {
        s.driftLeft--;
        s.drift += 1 / 1440;
        value += s.drift;
        note("fault", "drift");
        if (s.driftLeft === 0) s.drift = 0;
      }
      if (happens("mute") && s.muteLeft === 0) s.muteLeft = 30 + Math.floor(random() * 151);
      const missing = happens("missing");
      const spike = happens("spike");
      const duplicate = happens("duplicate");
      const reorder = happens("reorder");

      if (s.muteLeft > 0) {
        s.muteLeft--;
        note("fault", "mute");
        continue;
      }
      if (missing) {
        note("fault", "missing");
        continue;
      }
      if (spike) {
        value += sensor.kind === "scale" ? sensor.capacity : sensor.kind === "rfid" ? 200 : 25;
        note("fault", "spike");
      }

      const reading: Reading = {
        sensorId: sensor.id, ts, unit,
        value: round(value, sensor.kind === "scale" ? sensor.step : sensor.kind === "rfid" ? 1 : 0.1),
        battery: Math.round(s.battery),
        ...(humidity === undefined ? {} : {humidity}),
      };
      if (reorder && !s.held) {
        s.held = reading;
        note("fault", "reorder");
        continue;
      }
      readings.push(reading);
      if (duplicate) {
        readings.push(reading);
        note("fault", "duplicate");
      }
      if (s.held) {
        readings.push(s.held);
        s.held = undefined;
      }
    }
    return {readings, truth};
  };
}
