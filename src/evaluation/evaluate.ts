interface Alternative {
  id: string;
  name: string;
  metrics: {
    cost: number;         // USD/month (min)
    latency: number;      // ms (min)
    availability: number; // % (max)
    opsEffort: number;    // hours/month (min)
  };
}

type MetricKey = keyof Alternative["metrics"];

const DIRECTIONS: Record<MetricKey, "min" | "max"> = {
  cost: "min",
  latency: "min",
  availability: "max",
  opsEffort: "min",
};

const ALTERNATIVES: Alternative[] = [
  {
    id: "A1",
    name: "Single-VM Monolith",
    metrics: { cost: 15, latency: 120, availability: 99.0, opsEffort: 6 },
  },
  {
    id: "A2",
    name: "Managed PaaS + Managed DB",
    metrics: { cost: 45, latency: 140, availability: 99.9, opsEffort: 2 },
  },
  {
    id: "A3",
    name: "Microservices on K8s",
    metrics: { cost: 165, latency: 220, availability: 99.95, opsEffort: 14 },
  },
];

const WEIGHT_SETS: Record<string, Record<MetricKey, number>> = {
  "Set 1: MVP / Budget Priority": {
    cost: 0.6,
    latency: 0.25,
    availability: 0.05,
    opsEffort: 0.1,
  },
  "Set 2: Production / Reliability & Low Ops": {
    cost: 0.2,
    latency: 0.15,
    availability: 0.4,
    opsEffort: 0.25,
  },
};

function computeNormalizedLosses(alternatives: Alternative[]): Record<string, Record<MetricKey, number>> {
  const keys = Object.keys(DIRECTIONS) as MetricKey[];
  const result: Record<string, Record<MetricKey, number>> = {};
  for (const alt of alternatives) {
    result[alt.id] = { cost: 0, latency: 0, availability: 0, opsEffort: 0 };
  }

  for (const key of keys) {
    const values = alternatives.map((a) => a.metrics[key]);
    const min = Math.min(...values);
    const max = Math.max(...values);

    for (const alt of alternatives) {
      if (max === min) {
        result[alt.id][key] = 0;
      } else if (DIRECTIONS[key] === "min") {
        result[alt.id][key] = (alt.metrics[key] - min) / (max - min);
      } else {
        result[alt.id][key] = (max - alt.metrics[key]) / (max - min);
      }
    }
  }
  return result;
}

const losses = computeNormalizedLosses(ALTERNATIVES);

console.log("=== Normalized Losses ===");
console.table(
  ALTERNATIVES.map((a) => ({
    Alternative: `${a.id} (${a.name})`,
    cost: Number(losses[a.id].cost.toFixed(4)),
    latency: Number(losses[a.id].latency.toFixed(4)),
    availability: Number(losses[a.id].availability.toFixed(4)),
    opsEffort: Number(losses[a.id].opsEffort.toFixed(4)),
  }))
);

for (const [setName, weights] of Object.entries(WEIGHT_SETS)) {
  const weightSum = Object.values(weights).reduce((acc, w) => acc + w, 0);
  if (Math.abs(weightSum - 1) > 1e-9) {
    throw new Error(`Сума ваг для "${setName}" має дорівнювати 1, отримано ${weightSum}`);
  }

  const scored = ALTERNATIVES.map((a) => {
    const keys = Object.keys(weights) as MetricKey[];
    const J = keys.reduce((sum, k) => sum + weights[k] * losses[a.id][k], 0);
    return { id: a.id, name: a.name, J: Number(J.toFixed(4)) };
  }).sort((x, y) => x.J - y.J);

  console.log(`\n=== ${setName} ===`);
  console.table(scored);
  console.log(`Winner: ${scored[0].id} (${scored[0].name}) with J = ${scored[0].J}`);
}