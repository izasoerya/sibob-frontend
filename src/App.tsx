import { useEffect, useState, type FormEvent } from "react";
import "./App.css";
import { supabase } from "./lib/supabase";

type DeviceRow = {
  id: number;
  hostname: string;
  created_at: string;
};

type SensorRow = {
  id: number;
  temperature_soil: number;
  humidity_soil: number;
  ph: number;
  weight: number;
  temperature_air: number;
  humidity_air: number;
  status: string | null;
  created_at: string;
  device_id: number | null;
};

type ActuatorRow = {
  id: number;
  exhaust_fan: number;
  mist_maker: number;
  heater: number;
  created_at: string;
  device_id: number | null;
};

type NutrientRow = {
  id: number;
  protein: number;
  carbohydrate: number;
  fat: number;
  category: string | null;
  current_weight: number;
  cycle_reset: boolean;
  created_at: string;
  device_id: number | null;
};

const nutrientCategories = [
  {
    value: "Fruit and Vegetable Waste (FVW)",
    label: "Fruit and Vegetable Waste (FVW)",
    description: "sampah kaya serat sederhana sayur dan buah buahan",
  },
  {
    value: "Food Waste (FW)",
    label: "Food Waste (FW)",
    description: "sampah sisa makanan kaya karbo pretein",
  },
  {
    value: "Household Organic Waste (HOW)",
    label: "Household Organic Waste (HOW)",
    description: "campuran acak antara sayur dan sisa makanan keluarga",
  },
] as const;

type NutritionMessage = {
  type: "success" | "error";
  text: string;
} | null;

function App() {
  const [selectedCategory, setSelectedCategory] = useState<string>(
    nutrientCategories[0].value,
  );
  const [nutritionMessage, setNutritionMessage] =
    useState<NutritionMessage>(null);
  const [device, setDevice] = useState<DeviceRow | null>(null);
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<number | null>(null);
  const [sensor, setSensor] = useState<SensorRow | null>(null);
  const [actuator, setActuator] = useState<ActuatorRow | null>(null);
  const [nutrientCount, setNutrientCount] = useState(0);
  const [latestCycleReset, setLatestCycleReset] = useState<NutrientRow | null>(
    null,
  );
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    const loadDevices = async () => {
      setIsLoading(true);
      setLoadError(null);

      const { data: deviceRows, error: deviceError } = await supabase
        .from("[SIBOB] device")
        .select("id, hostname, created_at")
        .order("created_at", { ascending: false });

      if (!isMounted) return;

      if (deviceError) {
        setLoadError(deviceError.message);
        setDevices([]);
        setDevice(null);
        setIsLoading(false);
        return;
      }

      setDevices(deviceRows ?? []);

      // If user hasn't selected a device yet, default to the latest
      if (deviceRows && deviceRows.length && selectedDeviceId == null) {
        setSelectedDeviceId(deviceRows[0].id);
      }

      setIsLoading(false);
    };

    void loadDevices();

    return () => {
      isMounted = false;
    };
  }, []);

  // When selectedDeviceId changes, load associated sensor and actuator rows
  useEffect(() => {
    if (selectedDeviceId == null) return;
    let isMounted = true;

    const loadForDevice = async () => {
      setIsLoading(true);
      setLoadError(null);

      // set device from cached list when possible
      const cached = devices.find((d) => d.id === selectedDeviceId) ?? null;
      setDevice(cached);

      const [
        sensorResult,
        actuatorResult,
        nutrientCountResult,
        latestCycleResetResult,
      ] = await Promise.all([
        supabase
          .from("[SIBOB] sensor")
          .select(
            "id, temperature_soil, humidity_soil, ph, weight, temperature_air, humidity_air, status, created_at, device_id",
          )
          .eq("device_id", selectedDeviceId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from("[SIBOB] actuator")
          .select("id, exhaust_fan, mist_maker, heater, created_at, device_id")
          .eq("device_id", selectedDeviceId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from("[SIBOB] nutrient")
          .select("id", { count: "exact", head: true })
          .eq("device_id", selectedDeviceId),
        supabase
          .from("[SIBOB] nutrient")
          .select(
            "id, protein, carbohydrate, fat, category, current_weight, cycle_reset, created_at, device_id",
          )
          .eq("device_id", selectedDeviceId)
          .eq("cycle_reset", true)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

      if (!isMounted) return;

      setSensor(sensorResult.data ?? null);
      setActuator(actuatorResult.data ?? null);
      setNutrientCount(nutrientCountResult.count ?? 0);
      setLatestCycleReset(latestCycleResetResult.data ?? null);

      const combinedError = [
        sensorResult.error,
        actuatorResult.error,
        nutrientCountResult.error,
        latestCycleResetResult.error,
      ]
        .filter(Boolean)
        .map((entry) => entry?.message)
        .join(" ");

      setLoadError(combinedError || null);
      setIsLoading(false);
    };

    void loadForDevice();

    return () => {
      isMounted = false;
    };
  }, [selectedDeviceId, devices]);

  const submitNutrition = async (cycleReset: boolean) => {
    const category =
      nutrientCategories.find((item) => item.value === selectedCategory) ??
      nutrientCategories[0];

    if (!device) {
      setNutritionMessage({
        type: "error",
        text: "No device is loaded yet, so the nutrient entry cannot be saved.",
      });
      return;
    }

    if (!sensor) {
      setNutritionMessage({
        type: "error",
        text: "No sensor reading is available yet, so current weight cannot be saved.",
      });
      return;
    }

    const shouldResetCycle = cycleReset || nutrientCount === 0;

    const { error } = await supabase.from("[SIBOB] nutrient").insert({
      protein: 100,
      carbohydrate: 100,
      fat: 100,
      category: category.value,
      current_weight: sensor.weight,
      cycle_reset: shouldResetCycle,
      device_id: device.id,
    });

    if (error) {
      setNutritionMessage({
        type: "error",
        text: error.message,
      });
      return;
    }

    setNutritionMessage({
      type: "success",
      text: shouldResetCycle
        ? "Cycle reset nutrient entry saved to Supabase."
        : `Category ${category.label} saved with fixed macro values and current weight.`,
    });
  };

  const handleNutritionSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitNutrition(false);
  };

  const handleCycleReset = () => {
    void submitNutrition(true);
  };

  const parseSensorStatus = (raw?: string | null) => {
    if (!raw) return "";
    const mapping: Record<string, string> = {
      T: "Soil Temperature Problem",
      H: "Soil Humidity Problem",
      P: "pH Problem",
      W: "Weight Problem",
      A: "Air Temperature Problem",
      U: "Air Humidity Problem",
    };

    const letters = raw
      .toUpperCase()
      .split("")
      .map((c) => c.trim())
      .filter((c) => c && mapping[c]);

    const messages = letters.map((l) => mapping[l]);
    return messages.length ? messages.join("; ") : "";
  };

  const formatTimestamp = (raw?: string | null) => {
    if (!raw) return "";
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return raw;
    return d.toLocaleString().substring(0, 17);
  };

  const sensorCards = [
    {
      label: "Soil temperature",
      value: sensor ? `${sensor.temperature_soil.toFixed(1)} °C` : "—",
      note: sensor
        ? formatTimestamp(sensor.created_at)
        : "Waiting for sensor data",
      accent: "var(--green)",
    },
    {
      label: "Soil humidity",
      value: sensor ? `${sensor.humidity_soil.toFixed(1)} %` : "—",
      note: sensor
        ? formatTimestamp(sensor.created_at)
        : "Waiting for sensor data",
      accent: "var(--blue)",
    },
    {
      label: "pH level",
      value: sensor ? sensor.ph.toFixed(1) : "—",
      note: sensor
        ? formatTimestamp(sensor.created_at)
        : "Waiting for sensor data",
      accent: "var(--amber)",
    },
    {
      label: "Weight",
      value: sensor ? `${sensor.weight.toFixed(1)} g` : "—",
      note: sensor
        ? formatTimestamp(sensor.created_at)
        : "Waiting for sensor data",
      accent: "var(--rose)",
    },
    {
      label: "Air temperature",
      value: sensor ? `${sensor.temperature_air.toFixed(1)} °C` : "—",
      note: sensor
        ? formatTimestamp(sensor.created_at)
        : "Waiting for sensor data",
      accent: "var(--green)",
    },
    {
      label: "Air humidity",
      value: sensor ? `${sensor.humidity_air.toFixed(1)} %` : "—",
      note: sensor
        ? formatTimestamp(sensor.created_at)
        : "Waiting for sensor data",
      accent: "var(--blue)",
    },
  ];

  const sensorStatus = parseSensorStatus(sensor?.status ?? null);
  const actuatorSummary = actuator
    ? `${actuator.exhaust_fan ? "Fan ON" : "Fan OFF"} · ${
        actuator.mist_maker ? "Mist ON" : "Mist OFF"
      } · ${actuator.heater ? "Heat ON" : "Heat OFF"}`
    : isLoading
      ? "Loading actuator data..."
      : "No actuator data available";

  const latestCycleResetSummary = latestCycleReset
    ? {
        header: `Saved ${formatTimestamp(latestCycleReset.created_at)}`,
        body: `${latestCycleReset.category ?? "Uncategorized"} · Start Weight at ${latestCycleReset.current_weight.toFixed(1)} g`,
      }
    : null;

  const gainedWeight = sensor
    ? sensor.weight - (latestCycleReset?.current_weight ?? 0)
    : null;

  return (
    <main className="dashboard-shell">
      <section className="content-grid">
        <div className="panel panel--nutrition">
          <div className="panel-header">
            <div>
              <p className="panel-label">Nutrition target</p>
              <h2>Macro composition</h2>
            </div>
            <div className="device-select-wrap">
              <select
                className="device-select"
                value={selectedDeviceId ?? ""}
                onChange={(e) => {
                  const v = e.target.value ? Number(e.target.value) : null;
                  setSelectedDeviceId(v);
                }}
              >
                {devices.length === 0 ? (
                  <option value="">No devices</option>
                ) : (
                  devices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.hostname}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          <form className="nutrition-form" onSubmit={handleNutritionSubmit}>
            <div className="nutrition-grid">
              <label className="nutrition-field" htmlFor="category-input">
                <span>Food category</span>
                <select
                  id="category-input"
                  value={selectedCategory}
                  onChange={(event) => setSelectedCategory(event.target.value)}
                >
                  {nutrientCategories.map((category) => (
                    <option key={category.value} value={category.value}>
                      {category.label} - {category.description}
                    </option>
                  ))}
                </select>
                <p className="nutrition-field__hint">
                  Stored nutrient percentages are fixed to 100 for protein,
                  carbohydrate, and fat.
                </p>
              </label>

              <div className="nutrition-submit-wrap">
                <button
                  type="submit"
                  className="nutrition-submit"
                  disabled={!device || isLoading}
                >
                  Submit
                </button>
                <button
                  type="button"
                  className="nutrition-submit nutrition-submit--secondary"
                  disabled={!device || isLoading}
                  onClick={handleCycleReset}
                >
                  Reset Cycle
                </button>
              </div>
            </div>

            {nutritionMessage ? (
              <p
                className={`nutrition-message nutrition-message--${nutritionMessage.type}`}
              >
                {nutritionMessage.text}
              </p>
            ) : null}

            <div className="nutrition-cycle-panel">
              <div className="nutrition-cycle-panel__head">
                <span>Latest cycle reset</span>
                <strong>
                  {nutrientCount === 0
                    ? "No nutrient rows yet"
                    : latestCycleResetSummary
                      ? latestCycleResetSummary.header
                      : "No reset row found"}
                </strong>
              </div>
              <p>
                {latestCycleResetSummary
                  ? latestCycleResetSummary.body
                  : nutrientCount === 0
                    ? "The first nutrient entry for this device will automatically start a new cycle."
                    : "No row with cycle_reset=true exists for this device yet."}
              </p>
            </div>
          </form>
        </div>

        <div className="panel panel--sensors">
          <div className="panel-header">
            <div>
              <p className="panel-label">Sensors</p>
              <h2>{isLoading ? "Loading telemetry..." : "Telemetry values"}</h2>
            </div>
            <span className="panel-chip">{isLoading ? "Syncing" : "Live"}</span>
          </div>

          {loadError ? (
            <div className="summary-item summary-item--warn sync-notice">
              <strong>Supabase sync notice</strong>
              <p>{loadError}</p>
            </div>
          ) : null}

          <div className="sensor-grid">
            {sensorCards.map((s) => (
              <article className="sensor-card" key={s.label}>
                <div className="sensor-card__head">
                  <span>{s.label}</span>
                  <span
                    className="sensor-accent"
                    style={{ backgroundColor: s.accent }}
                  />
                </div>
                <strong>{s.value}</strong>
                <p>{s.note}</p>
              </article>
            ))}
          </div>
        </div>

        <aside className="panel panel--summary">
          <div className="panel-header">
            <div>
              <p className="panel-label">Summary</p>
              <h2>System health</h2>
            </div>
            <span className="panel-chip panel-chip--dark">
              {sensorStatus ? "Review" : isLoading ? "Loading" : "Stable"}
            </span>
          </div>

          <div className="summary-list">
            {/* {sensorStatus ? (
              <div className="summary-item summary-item--warn">
                <strong>Sensor status</strong>
                <p>{sensorStatus}</p>
              </div>
            ) : (
              <div className="summary-item summary-item--ok">
                <strong>
                  {isLoading ? "Loading device data" : "No sensor faults"}
                </strong>
                <p>
                  {isLoading
                    ? "Fetching the latest device, sensor, and actuator rows from Supabase."
                    : "The latest sensor row does not report a warning status."}
                </p>
              </div>
            )} */}

            <div className="summary-item">
              <span>Device</span>
              <strong>
                {device?.hostname ?? (isLoading ? "Loading..." : "No device")}
              </strong>
            </div>
            {/* <div className="summary-item">
              <span>Soil pH</span>
              <strong>{sensor ? sensor.ph.toFixed(1) : "—"}</strong>
            </div> */}
            <div className="summary-item">
              <span>Gained weight</span>
              <strong>
                {gainedWeight !== null ? `${gainedWeight.toFixed(1)} g` : "—"}
              </strong>
            </div>
            <div className="summary-item">
              <span>Actuator state</span>
              <strong>{actuatorSummary}</strong>
            </div>
          </div>
        </aside>
      </section>
    </main>
  );
}

export default App;
