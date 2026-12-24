// Valeurs supposées. Identifiants à garder alignés avec le seed.

export type Sensor = {id: string} & (
  | {kind: "cold", setpoint: number, doorChance: number}
  | {kind: "cellar"}
  | {
    kind: "scale", capacity: number, step: number, start: number, daily: number,
    restockBelow: number, restockBy: number,
  }
  | {kind: "rfid", start: number, daily: number, restockBelow: number, restockBy: number}
);

export const SENSORS: Sensor[] = [
  // chambre froide laitiers
  {id: "T1", kind: "cold", setpoint: 3, doorChance: 0.02},
  // légumes et charcuterie
  {id: "T2", kind: "cold", setpoint: 3, doorChance: 0.02},
  // vitrine du comptoir
  {id: "T3", kind: "cold", setpoint: 3.5, doorChance: 0.08},
  // cave
  {id: "T4", kind: "cellar"},
  // farine T65
  {id: "B1", kind: "scale", capacity: 60, step: 0.02,
    start: 12, daily: 10, restockBelow: 11, restockBy: 25},
  // beurre
  {id: "B2", kind: "scale", capacity: 60, step: 0.02,
    start: 40, daily: 1.5, restockBelow: 15, restockBy: 30},
  // fromages
  {id: "B3", kind: "scale", capacity: 30, step: 0.01,
    start: 10, daily: 5, restockBelow: 6, restockBy: 15},
  // œufs, environ 60 g pièce
  {id: "B4", kind: "scale", capacity: 15, step: 0.005,
    start: 10, daily: 4.8, restockBelow: 5, restockBy: 8},
  // bacs de garnitures
  {id: "R1", kind: "rfid",
    start: 20, daily: 6, restockBelow: 8, restockBy: 14},
  // cartons d'emballages
  {id: "R2", kind: "rfid",
    start: 4, daily: 1 / 3, restockBelow: 2, restockBy: 4},
];

export const alwaysOn = (sensor: Sensor) => sensor.kind === "cold" || sensor.kind === "cellar";

export const OPENING = {from: 8, to: 20, closedDay: "Mon", timeZone: "Europe/Paris"};
export const MINUTES_PER_DAY_OPEN = (OPENING.to - OPENING.from) * 60;

// Probabilités par capteur et par minute.
export const FAULT_RATES = {
  missing: 0.01,
  spike: 0.001,
  duplicate: 0.005,
  reorder: 0.002,
  mute: 1 / (14 * 1440),
  drift: 1 / (60 * 1440),
};
export type Fault = keyof typeof FAULT_RATES;
