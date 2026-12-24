import {createWriteStream, mkdirSync, appendFileSync} from "node:fs";
import {Readable} from "node:stream";
import {pipeline} from "node:stream/promises";
import {setTimeout as sleep} from "node:timers/promises";
import {parseArgs} from "node:util";
import {createGzip} from "node:zlib";
import {createSimulator, type Options, type Reading} from "./engine.ts";
import {SENSORS, FAULT_RATES, alwaysOn, type Fault} from "./sensors.ts";

// Émulateurs uniquement.
const API = "http://127.0.0.1:5001/demo-toasterie/europe-west9/api";
const SIGN_IN = "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo";
const OUT = new URL("./out/", import.meta.url);

const {values, positionals} = parseArgs({
  allowPositionals: true,
  options: {
    speed: {type: "string", default: "1"},
    from: {type: "string"},
    days: {type: "string", default: "365"},
    seed: {type: "string", default: "1"},
    fault: {type: "string", multiple: true, default: []},
  },
});

function positive(name: string, raw: string): number {
  const n = Number(raw);
  if (!(n > 0)) throw new Error(`--${name} doit être un nombre positif`);
  return n;
}

const forced: Options["forced"] = values.fault.map((text) => {
  const [fault, sensorId] = text.split(":");
  const sensor = SENSORS.find((s) => s.id === sensorId);
  if (!(fault in FAULT_RATES) || !sensor) {
    throw new Error(`--fault attend type:capteur, types : ${Object.keys(FAULT_RATES).join(", ")}`);
  }
  if (fault === "drift" && !alwaysOn(sensor)) throw new Error("drift : sondes T1 à T4 seulement");
  return {fault: fault as Fault, sensorId};
});

const seed = positive("seed", values.seed);
mkdirSync(OUT, {recursive: true});

async function history() {
  const minutes = Math.round(positive("days", values.days) * 1440);
  const start = values.from ? Date.parse(values.from) : Math.floor(Date.now() / 60_000) * 60_000 - minutes * 60_000;
  if (Number.isNaN(start)) throw new Error("--from : date ISO attendue");
  const tick = createSimulator({seed, forced});
  const truthFile = createGzip();
  const truthDone = pipeline(truthFile, createWriteStream(new URL("history-truth.ndjson.gz", OUT)));
  let count = 0;

  function* lines() {
    for (let i = 0; i < minutes; i++) {
      const {readings, truth} = tick(new Date(start + i * 60_000));
      for (const t of truth) truthFile.write(JSON.stringify(t) + "\n");
      count += readings.length;
      if (readings.length) {
        yield readings.map((r) => JSON.stringify({id: `${r.sensorId}:${r.ts}`, ...r}) + "\n").join("");
      }
    }
    truthFile.end();
  }

  await pipeline(Readable.from(lines()), createGzip(), createWriteStream(new URL("history.ndjson.gz", OUT)));
  await truthDone;
  console.log(`${count} mesures écrites dans ${OUT.pathname}history.ndjson.gz`);
}

async function signIn(): Promise<string> {
  const password = process.env.SENSOR_PASSWORD;
  if (!password) throw new Error("SENSOR_PASSWORD requis (le SEED_PASSWORD utilisé pour le seed)");
  const res = await fetch(SIGN_IN, {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({email: "capteurs@example.com", password, returnSecureToken: true}),
  });
  if (!res.ok) throw new Error(`Connexion refusée (${res.status}) : seed lancé ? bon mot de passe ?`);
  return (await res.json() as {idToken: string}).idToken;
}

async function live() {
  const speed = positive("speed", values.speed);
  // L'API refuse les heures futures.
  let time = values.from ? Date.parse(values.from) : Date.now() - (speed > 1 ? 86_400_000 : 0);
  if (Number.isNaN(time)) throw new Error("--from : date ISO attendue");
  const tick = createSimulator({seed, forced});
  let token = "";
  // File en mémoire : perdue à l'arrêt.
  const queue: Reading[] = [];

  async function flush() {
    let sent = 0;
    while (queue.length) {
      const {sensorId, ts, value, humidity, battery} = queue[0];
      try {
        token ||= await signIn();
        const res = await fetch(`${API}/sensors/${sensorId}/readings`, {
          method: "POST",
          headers: {"Authorization": `Bearer ${token}`, "Content-Type": "application/json"},
          body: JSON.stringify({value, timestamp: ts, humidity, battery}),
          signal: AbortSignal.timeout(10_000),
        });
        if (res.status === 401) token = "";
        if (res.status === 401 || res.status >= 500) throw new Error(`réponse ${res.status}`);
        if (!res.ok) console.error(`Mesure abandonnée (${sensorId} ${ts}) : ${await res.text()}`);
        else sent++;
        queue.shift();
      } catch (error) {
        console.error(`Envoi impossible, ${queue.length} en attente : ${(error as Error).message}`);
        break;
      }
    }
    return sent;
  }

  for (;;) {
    const started = Date.now();
    const {readings, truth} = tick(new Date(time));
    for (const t of truth) appendFileSync(new URL("live-truth.ndjson", OUT), JSON.stringify(t) + "\n");
    queue.push(...readings);
    queue.splice(0, queue.length - 10_000);
    console.log(`${new Date(time).toISOString()} : ${await flush()} envoyées`);
    time += 60_000;
    const period = time > Date.now() ? 60_000 : 60_000 / speed;
    await sleep(Math.max(0, period - (Date.now() - started)));
  }
}

await (positionals[0] === "history" ? history() : live());
